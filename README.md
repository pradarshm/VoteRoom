# VoteRoom — Live Public Voting Platform

VoteRoom is a full-stack, reusable platform for informal public opinion polls and community contests (2 to 30 candidates per poll). It features a fast, single-page public voting room, real-time Server-Sent Events (SSE) updates, English/Hindi localization, dark & light themes, a protected admin panel with TOTP MFA, strict server-side duplicate voting prevention, single-use invitation codes, and privacy-by-design PostgreSQL table separation.

> **Scope & honesty note:** VoteRoom supports three room-level voting security modes: **Strict IP** (one accepted vote per observed canonical public IP), **Device / Browser (best effort)** (allows multiple separate phones/browsers on shared Wi-Fi via a persistent poll-scoped `HttpOnly` credential), and **Verified (single-use invite)** (one vote per valid room-specific code). In Device / Browser mode, clearing site data, private browsing, or switching browsers/profiles can yield a new credential — it is **not** guaranteed one vote per physical phone. VoteRoom is for informal opinion polls and community contests, not certified statutory elections.

---

## Tech Stack

- **App:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS (long-running Node.js runtime via `server.mjs`)
- **Database:** PostgreSQL 17 + Prisma ORM + SQL immutability triggers (`Ballot`, `AdminAuditLog`, published `Candidate`)
- **Rate Limiting & Pub/Sub:** Redis (`ioredis`) with atomic Lua fixed-window counters & SSE invalidation pub/sub
- **Security & Crypto:** Argon2id (`@node-rs/argon2`), AES-256-GCM MFA secret encryption, TOTP MFA (`otpauth`), HMAC-SHA-256 eligibility keys, `ipaddr.js`, Cloudflare Turnstile Siteverify
- **Media:** `sharp` (real decode validation for JPEG/PNG/WebP <= 5 MB, pixel caps, metadata stripping, WebP re-encoding, immutable UUID storage keys)
- **QR Codes:** Local generation via `qrcode` (zero external QR services)
- **Testing:** Vitest (unit + real PostgreSQL/Redis integration) + Playwright (E2E & responsive screenshots)

---

## macOS (Apple Silicon / M3) Local Setup

### 1. Prerequisites
- Node.js 20.18+ (`node -v`)
- Homebrew PostgreSQL 17 and Redis (`brew install postgresql@17 redis`)

### 2. Shortest Working Setup Sequence

```bash
# Install dependencies
npm install

# Start PostgreSQL 17 & Redis services
brew services start postgresql@17
brew services start redis

# Create databases, generate safe local .env, push schema & apply DB triggers
bash scripts/init-local-db.sh

# (Optional) Seed labelled local demo polls (1 live, 1 draft, 1 closed tie)
npm run db:seed

# Create your first OWNER admin account (interactive, no default credentials!)
npm run admin:create

# Start the VoteRoom app locally
npm run dev
```

Or use the convenience scripts:
```bash
bash scripts/start-demo.sh     # Starts DB/Redis, seeds demo, launches app
bash scripts/start-local.sh    # Starts DB/Redis and launches app
bash scripts/stop-local.sh     # Stops app server on port 3000 (keeps DB data)
bash scripts/stop-local.sh --with-services  # Also stops Postgres & Redis
```

### 3. Local URLs
- **Featured public poll:** `http://localhost:3000`
- **Live demo poll:** `http://localhost:3000/p/campus-fest-headliner-2026`
- **Closed tie demo poll:** `http://localhost:3000/p/neighborhood-movie-night-2026`
- **Admin sign in:** `http://localhost:3000/admin/login`
- **Admin overview:** `http://localhost:3000/admin`
- **Health check:** `http://localhost:3000/api/health`

### 4. Alternative Native Dev with Containerized Dependencies
If you use Docker Desktop or OrbStack on Apple Silicon:
```bash
docker compose -f docker-compose.dev.yml up -d
bash scripts/init-local-db.sh
npm run dev
```

---

## Creating the First Admin Account

Open admin registration is disabled. No default password exists anywhere in the source, seed, or documentation.

```bash
npm run admin:create
```
Follow the interactive prompts (name, email, password >= 12 characters). The first created account automatically receives the `OWNER` role. After signing in at `/admin/login`, visit **Security & MFA** to enroll Google Authenticator / 1Password / Authy and store your 8 single-use recovery codes offline. In production (`NODE_ENV=production`), `REQUIRE_ADMIN_MFA=true` is mandatory and enforced on first sign-in.

---

## Privacy Architecture & Table Separation

- **`Ballot`**: Contains only `id` (internal UUID), `displayKey` (opaque random key), `pollId`, `candidateId` (composite FK -> `Candidate([pollId, id])`), and UTC timestamps/buckets. Contains **zero** IP addresses, eligibility keys, user IDs, invitation codes, opinions, or sequential public IDs. Protected by a PostgreSQL trigger blocking `UPDATE` and `DELETE`.
- **`EligibilityClaim`**: Stores only `HMAC-SHA-256` digests with `UNIQUE (pollId, eligibilityKey)` — keyed over the canonical IP (`STRICT_IP`) or the server-signed persistent browser credential (`DEVICE_BROWSER`) with distinct purpose prefixes so keys never collide. Completely unlinked to `Ballot`.
- **Device / Browser credential (`vr_dev_<pollId>`)**: High-entropy (192-bit), server-generated, HMAC-signed opaque `HttpOnly` cookie scoped to a single poll (`SameSite=Lax`, `Secure` in HTTPS prod, expires after poll close + grace). Never overwritten on reload/tab switch/network change, and never derived from client-supplied IDs, fingerprints, or IP addresses.
- **Coarse burst monitoring (`src/lib/device-risk.ts`)**: Expiring Redis counter (5-minute window) flags `SUSPICIOUS_BURST` for admin review only — never blocks or merges genuine devices on shared Wi-Fi, and uses zero canvas/audio/font fingerprinting.
- **`InvitationCode`**: Stores only HMAC digests of 128-bit single-use codes. Raw codes are returned once on creation for private download and never stored or logged.
- **`SubmissionReceipt`**: Stores `payloadHash` (never raw `candidateId`) so idempotent retries after dropped connections succeed without exposing the selected choice.
- **`Opinion`**: Stored independently with plain text (<= 500 chars), explicit `publicConsent`, moderation state, and coarse hour bucket. No `candidateId` exists.
- **`AdminAuditLog`**: Append-only trail protected by PostgreSQL trigger blocking `UPDATE` and `DELETE`. (Note: a PostgreSQL superuser/DB owner technically retains schema privileges to alter triggers.)

---

## Voting Security Modes & Shared Wi-Fi Setup

Admins select the mode independently for every poll room in **Admin → New Poll** (or **Edit Draft → Settings & Rules**). Once published (`SCHEDULED`, `LIVE`, `PAUSED`, `CLOSED`, or `ARCHIVED`), `votingMode` is locked by both the server API and the PostgreSQL trigger `trg_poll_lock_voting_mode`. To change modes afterward, use **Duplicate as new room** (creates a fresh draft with zero ballots, codes, receipts, or opinions).

| Mode | Eligibility Rule | Two phones on one hostel/home Wi-Fi | Best for |
| --- | --- | --- | --- |
| **Strict IP** (default) | One vote per observed public IP per room | 1 accepted vote total | Open polls where strict network deduplication is preferred |
| **Device / Browser (best effort)** | One vote per server-issued persistent `HttpOnly` browser credential per room | 2 accepted votes (separate devices/browsers) | Campus, hostel, office, or family Wi-Fi polls without distributing codes |
| **Verified (single-use invite)** | One vote per valid, room-specific single-use invitation code | 2 accepted votes (two different valid codes) | Contests where clearing cookies/incognito must never allow reuse |

### Additive Database Migration (Preserves Existing Data)

Do **not** run `prisma migrate reset` or `db push --force-reset` on a live database containing polls, ballots, or admin accounts. Apply the additive migration instead:

```bash
# Option A: Prisma migrate deploy (recommended for tracked deployments)
npm run db:deploy

# Option B: Direct additive SQL against an existing local PostgreSQL DB
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/migrations/20261224010000_add_device_browser_voting/migration.sql

# Regenerate Prisma Client and restart the app
npx prisma generate
```

Optional dedicated secret in `.env` (falls back safely to `SESSION_HMAC_SECRET` / `ELIGIBILITY_HMAC_SECRET_V1` in local dev if omitted):
```bash
DEVICE_CREDENTIAL_HMAC_SECRET="<64-hex random string from: openssl rand -hex 32>"
```

### Safe Rollback (Voting Modes)

Because the migration is strictly additive (`ALTER TYPE ... ADD VALUE IF NOT EXISTS` plus `trg_poll_lock_voting_mode`), rollback does **not** drop enum values or delete ballots:
1. Roll back the app image/commit to the previous release.
2. Keep existing `Poll`, `Ballot`, `EligibilityClaim`, `InvitationCode`, and `SubmissionReceipt` rows intact.
3. If you temporarily need to pause a `DEVICE_BROWSER` poll while running an older binary, set its status to `PAUSED` or `ARCHIVED` first (do not rewrite historical `votingMode` values or keys).

### Manual Two-Phone Shared Wi-Fi Test

1. Start VoteRoom on your laptop (`npm run dev`, reachable on your LAN IP e.g. `http://192.168.1.25:3000` with `APP_URL` updated to that origin, or behind a local HTTPS tunnel).
2. Open `/admin`, click **New Poll**, choose **Device / Browser Based Voting**, add 2 candidates, and click **Publish Live**.
3. Connect **Phone A** and **Phone B** to the **same Wi-Fi network**.
4. Open the poll link on Phone A → vote for Candidate 1 → confirm live total becomes `1`.
5. Refresh Phone A or open a **new tab** on Phone A (and even switch Phone A to mobile data) → try voting again → verify it shows *"A vote has already been recorded from this browser for this poll."*
6. Open the same poll link on Phone B (still on the **same Wi-Fi**) → vote for Candidate 2 → confirm it succeeds and both phones update live to `1–1 (50.0% / 50.0%)`.
7. *(Optional contrast)* Open the same room in a fresh **Private / Incognito** window on Phone A to confirm the documented best-effort limitation (a fresh browser profile gets a new credential). For strict 1-per-person contests, use **Verified (single-use invite)**.

---

## Running Automated Tests

```bash
npm run typecheck          # TypeScript check
npm run lint               # ESLint check
npm run test:unit          # Vitest unit tests (T05, T08, T10, T13, crypto, uploads, CSV)
npm run test:integration   # Vitest real PostgreSQL + Redis tests (T02–T13 + 20 concurrent votes)
npm run test:e2e           # Playwright E2E + responsive screenshots (requires server running)
npm run build              # Production Next.js build
```

---

## Production Deployment Guide (Docker Compose + Caddy Gateway)

> **Never deploy publicly or buy external services without explicit approval.**

1. **Provision server & domain** (Linux VPS or managed container host) and point DNS `A`/`AAAA` record (e.g. `vote.yourdomain.com`) to the server.
2. **Create production `.env`** from `.env.example` with:
   - `NODE_ENV=production`
   - `APP_URL=https://vote.yourdomain.com`
   - `GATEWAY_ADDRESS=vote.yourdomain.com`
   - Independently generated 64-hex secrets (`openssl rand -hex 32`) for:
     - `ELIGIBILITY_HMAC_SECRET_V1` (keep outside DB; **never rotate mid-poll**)
     - `DEVICE_CREDENTIAL_HMAC_SECRET` (dedicated secret for `DEVICE_BROWSER` cookie signing & eligibility digests)
     - `SESSION_HMAC_SECRET`
     - `MFA_ENCRYPTION_KEY`
     - `TRUSTED_PROXY_SECRET`
   - `POSTGRES_PASSWORD` (strong random password)
   - `TRUSTED_PROXY_MODE=gateway`
   - `TURNSTILE_MODE=live`
   - Real Cloudflare Turnstile keys (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_EXPECTED_HOSTNAME=vote.yourdomain.com`)
   - `REQUIRE_ADMIN_MFA=true`
   - `ENABLE_LOCAL_TEST_IP_ADAPTER=false`
3. **Start the production stack:**
   ```bash
   docker compose up -d --build
   docker compose exec app npx prisma migrate deploy
   docker compose exec app npm run admin:create
   ```
4. **Proxy Trust Chain:**
   - Only Caddy (`gateway`) binds ports `80`/`443`. The `app` container stays strictly on the private `internal` Docker network.
   - Caddy strips incoming `X-Forwarded-For`, sets `X-VoteRoom-Verified-IP` to `{remote_host}`, and attaches `X-VoteRoom-Proxy-Secret`. `server.mjs` deletes untrusted copies and accepts the gateway header only when the secret matches in constant time.
   - Caddy disables buffering on `/api/polls/*/stream` (`flush_interval -1`) for real-time SSE.
   - If sitting behind **Cloudflare CDN**, switch `TRUSTED_PROXY_MODE=cloudflare`, restrict firewall ingress to Cloudflare IP ranges only, and ensure Caddy verifies Cloudflare origin access before trusting `CF-Connecting-IP`.
5. **Cloudflare Turnstile Setup:**
   - Create a widget in Cloudflare Dashboard -> Turnstile matching your exact hostname.
   - Copy Site Key & Secret Key to production `.env`. Startup validation rejects test keys (`1x00000000...`) or disabled mode in production.
6. **Image Persistence & S3-Compatible Storage:**
   - Default Docker setup persists `/app/data/uploads` in the named volume `uploads`.
   - For multi-instance horizontal scaling, mount shared object storage or configure an S3-compatible bucket (Cloudflare R2, AWS S3, Backblaze B2) with immutable UUID keys and CDN caching.
7. **Backups & Restore Verification:**
   ```bash
   # Backup Postgres
   docker compose exec postgres pg_dump -U voteroom voteroom | gzip > voteroom-$(date +%F).sql.gz
   # Backup uploaded images volume
   docker run --rm -v voteroom_uploads:/data -v $(pwd):/backup alpine tar czf /backup/uploads-$(date +%F).tar.gz -C /data .
   # Test restore into a scratch DB periodically!
   ```
8. **Eligibility Key Retention Cleanup:**
   - Schedule a daily cron job: `npm run retention:cleanup` (or `docker compose exec app npm run retention:cleanup`).
   - Deletes `EligibilityClaim` rows strictly for permanently closed polls past `retentionDeleteAfter`, leaving aggregate `Ballot` counts untouched.
9. **Logging & Redaction:**
   - `src/lib/logger.ts` automatically redacts passwords, secrets, tokens, cookies, raw IPs, eligibility keys, and opinion bodies. Review gateway/proxy access logs to avoid logging query strings or request bodies.
10. **Rollback:**
    - Tag Docker images per release (`voteroom:release-YYYYMMDD`). To roll back, redeploy the previous image tag against the current compatible schema. Never run destructive `DROP` migrations while a poll is live.
11. **Known Limitations:**
    - Shared public IP (NAT/carrier NAT/Wi-Fi) can limit multiple people to one vote in `STRICT_IP` mode; use `DEVICE_BROWSER` for frictionless hostel/family Wi-Fi polls or `INVITATION` (Verified) when strict single-use identity limits are required.
    - In `DEVICE_BROWSER` mode, clearing site data, using private browsing, switching browsers/profiles, or blocking cookies prevents durable single-browser enforcement — it is **not** permanent device identification or guaranteed one vote per physical phone.
    - IPv6 privacy extensions rotate client addresses; changing Wi-Fi/mobile networks allows a different IP in `STRICT_IP` mode (but does **not** bypass `DEVICE_BROWSER` on the same browser or `INVITATION` with a spent code).
    - Transferable invitation codes cannot by themselves prove a human's identity; organizers are responsible for distribution.
    - PostgreSQL triggers guard against app-role tampering, not a malicious database superuser/owner.
    - Mobile OTP mode is intentionally omitted from active UI unless a real paid SMS provider is configured.

See [`LAUNCH_CHECKLIST.md`](./LAUNCH_CHECKLIST.md) before going live.

---

## Deploying on Vercel (via GitHub)

Vercel runs Next.js as serverless functions without `server.mjs`, so configure these required items in **Vercel → Project Settings → Environment Variables**:

1. **Managed PostgreSQL (`DATABASE_URL`)** — e.g. Neon, Supabase, or Prisma Postgres. Apply migrations and immutability triggers once against your production database:
   ```bash
   DATABASE_URL="<prod-postgres-url>" npm run db:deploy
   psql "<prod-postgres-url>" -v ON_ERROR_STOP=1 -f prisma/sql/triggers.sql
   DATABASE_URL="<prod-postgres-url>" npm run admin:create
   ```
2. **Managed Redis (`REDIS_URL`)** — e.g. Upstash Redis (`rediss://...` TLS URL for rate limits & pub/sub).
3. **Production secrets** (each generated via `openssl rand -hex 32`):
   - `ELIGIBILITY_HMAC_SECRET_V1`
   - `DEVICE_CREDENTIAL_HMAC_SECRET`
   - `SESSION_HMAC_SECRET`
   - `MFA_ENCRYPTION_KEY`
4. **Runtime & Security:**
   - `APP_URL=https://<your-project>.vercel.app` (or custom domain)
   - `TRUSTED_PROXY_MODE=vercel` (enabled strictly when `VERCEL=1` runtime flag is present)
   - `REQUIRE_ADMIN_MFA=true`
   - `ENABLE_LOCAL_TEST_IP_ADAPTER=false`
   - `TURNSTILE_MODE=live`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_EXPECTED_HOSTNAME=<your-domain>`

> **Vercel Limitations:** Local disk uploads (`./data/uploads`) are ephemeral on Vercel serverless functions — text-only polls and candidate initials work out of the box, while persistent photo uploads require external object storage (S3 / Cloudflare R2 / Vercel Blob). Long-lived SSE streams reconnect gracefully via client fallback polling when serverless execution limits recycle a connection.
