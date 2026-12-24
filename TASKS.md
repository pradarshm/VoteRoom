# VoteRoom — Implementation Plan & Task Checklist

## Overview
Full-stack live voting platform with private admin panel, strict server-side duplicate voting prevention (HMAC-SHA-256 IP mode + single-use invitation code mode), PostgreSQL persistence, Redis rate limiting & pub/sub, SSE live updates, English/Hindi i18n, dark/light themes, and privacy-by-design table separation.

## Architecture Decisions
- **Framework**: Next.js 15 App Router (TypeScript, long-running Node.js runtime with custom `server.mjs` capturing verified socket peer IP and stripping untrusted client headers)
- **Database**: PostgreSQL 17 + Prisma ORM (separate tables: `Ballot`, `EligibilityClaim`, `InvitationCode`, `SubmissionReceipt`, `Opinion`, `PollMetricEvent`, `AdminAuditLog`)
- **Cache / Rate Limit / PubSub**: Redis 8 via `ioredis`
- **Auth**: DB-backed opaque sessions (`AdminSession` storing SHA-256 token hash), Argon2id password hashing (`@node-rs/argon2`), TOTP MFA (`otpauth`) + recovery codes (`AdminRecoveryCode`), explicit Origin/CSRF validation
- **IP Canonicalization**: `ipaddr.js` + `HMAC-SHA-256` with versioned dedicated secret outside DB
- **Image Processing**: `sharp` (decode validation, JPEG/PNG/WebP <= 5 MB, pixel caps, metadata strip, WebP re-encode, immutable UUID storage keys)
- **Verification**: Cloudflare Turnstile server-side Siteverify (with dev-only local test mode hard-blocked in production)
- **Testing**: Vitest (unit + real PostgreSQL/Redis integration) + Playwright (E2E + multi-viewport screenshots)
- **Deployment**: Docker Compose (Caddy gateway, app, PostgreSQL 17, Redis 7) + native macOS startup scripts

## Checklist

### Milestone 1: Foundation, Database, Configuration & Auth
- [x] Install/start PostgreSQL 17 and Redis via Homebrew
- [x] Scaffold Next.js App Router + TypeScript + Tailwind CSS + Prisma + ESLint/Prettier
- [x] Create `.env.example`, safe local `.env` (gitignored, mode `0600`), and strict `src/lib/env.ts` validation
- [x] Implement `src/lib/config.ts` (configurable product name `VoteRoom`, timezone defaults, limits)
- [x] Define Prisma schema with composite FK `(pollId, candidateId)` and separated privacy tables
- [x] Create SQL migration (`prisma/migrations/20261224000000_init/migration.sql`) + DB immutability triggers (`Ballot`, `AdminAuditLog`, published `Candidate`)
- [x] Implement IP canonicalization + trusted proxy resolver + HMAC-SHA-256 eligibility key builder
- [x] Implement `server.mjs` wrapper stripping untrusted forwarding headers & recording socket IP
- [x] Implement Redis rate limiter, pub/sub event bus, and `/api/health` endpoint
- [x] Implement Turnstile verification adapter (live + dev test + strict production checks)
- [x] Implement interactive CLI admin bootstrap (`scripts/create-admin.ts`) — no default creds
- [x] Implement `prisma/seed.ts` for labelled local demo (1 live poll, 1 empty draft, 1 closed tie, original WebP avatars, zero pre-consumed user votes)

### Milestone 2: Core Vertical Flow (Public Voting + Admin Draft-to-Live)
- [x] Implement full i18n dictionary (English & Hindi) + theme switcher (dark navy `#0B1020` / light)
- [x] Build admin auth APIs (login, MFA setup/verify, recovery codes, logout, session check)
- [x] Build poll lifecycle & CRUD APIs (create draft, edit, freeze on publish, schedule, start, pause, resume, close, archive, duplicate)
- [x] Build candidate APIs + `sharp` image upload API + `/api/media/[key]` immutable route
- [x] Build atomic PostgreSQL vote transaction API (`/api/polls/[slug]/vote`) with poll row locking, idempotency replay check, IP HMAC / invitation claim, ballot insert, separate opinion save, receipt cookie
- [x] Build authoritative snapshot API (`/api/polls/[slug]/snapshot`) enforcing server-side result visibility (`LIVE`, `AFTER_VOTING`, `AFTER_CLOSE`) and activity modes (`LIVE_20`, `DELAYED_GROUPED`, `OFF`)
- [x] Build SSE live update stream (`/api/polls/[slug]/stream`) with Redis pub/sub, safe invalidation-only events, coalescing, hidden-results timing protection
- [x] Build public voting page (`/` featured poll & `/p/[slug]`): nav with brand/lang/theme/Share+QR, poll header & countdown, stable ballot grid (3-4/2/1-row responsive), confirmation modal/mobile bottom sheet, pending/recovery states, results leaderboard, latest 20 activity, moderated public opinions, footer

### Milestone 3: Invitation Mode, Privacy, Moderation, Exports & Polish
- [x] Implement single-use invitation code batch generator, digest storage, one-time private download, and revocation
- [x] Implement opinion moderation APIs and admin UI (approve, hide, remove — zero effect on counts)
- [x] Implement admin overview dashboard (real accepted votes, hourly trends chart, pending opinions, duplicate/rate-limit attempts, poll selector)
- [x] Implement admin poll editor with desktop/mobile draft preview, button candidate reordering, focal point crop preview
- [x] Implement admin audit history viewer (append-only, safe redacted diffs)
- [x] Implement aggregate CSV export (formula-injection safe, excludes voter IDs/opinions/secrets) and print-friendly final PDF report view
- [x] Implement retention cleanup CLI script (`scripts/cleanup-retention.ts`)
- [x] Polish accessibility (radio selection, keyboard navigation, focus trap/restore, 44px touch targets, reduced motion, 320px Hindi no-clip)

### Milestone 4: Tests & Browser Verification (T01–T15)
- [x] Write Vitest unit & integration test suite covering T02–T08, T10–T13 backend/DB/concurrency invariants
- [x] Run Vitest unit (18/18 passed) and integration tests against isolated `voteroom_test` + Redis DB 1 (12/12 passed)
- [x] Write Playwright E2E tests covering T01, T02, T09, T15 + real-time 2-window SSE convergence
- [x] Capture & inspect screenshots at `390x844`, `768x1024`, and `1440x900` (ballot dark/light, Hindi, closed tie, mobile confirm sheet, submitted, live SSE update, admin overview, admin editor)
- [x] Fix visual polish bugs found in screenshot inspection (instant theme swap, hourly trend bar height, 2-candidate image cap) and verify fresh server run

### Milestone 5: Production Readiness, Docker & Handoff
- [x] Create `Dockerfile`, `docker-compose.yml`, `docker-compose.dev.yml`, `docker/Caddyfile`, `.dockerignore`
- [x] Create local macOS helper scripts (`scripts/init-local-db.sh`, `scripts/start-local.sh`, `scripts/stop-local.sh`, `scripts/start-demo.sh`)
- [x] Run typecheck, lint, unit tests, integration tests, E2E tests, and production build
- [x] Write comprehensive `README.md` and `LAUNCH_CHECKLIST.md`
- [x] Start clean local server after final demo DB reset and verify persistence + endpoints

### Milestone 6: Voting Security Modes (`VoteRoom_Voting_Modes.md`)
- [x] Additive PostgreSQL migration (`20261224010000_add_device_browser_voting`) adding `DEVICE_BROWSER`, risk metrics, and `trg_poll_lock_voting_mode` trigger (existing `voteroom` DB preserved intact)
- [x] Implement server-signed poll-scoped `HttpOnly` browser credential (`src/lib/device-credential.ts`), cookie initialization/echo check (`/api/polls/[slug]/device-credential`), and privacy-aware burst risk monitor (`src/lib/device-risk.ts`)
- [x] Update vote pipeline (`src/lib/vote.ts`), snapshot initialization, admin overview metrics, CSV export, report view, and EN/HI i18n copy (preserving user's trimmed `duplicateIp` message)
- [x] Build accessible 3-card `VotingModeSelector` in Create Draft modal and Edit Draft Settings tab with locked state + `Duplicate as new room`
- [x] Fix `device-risk.ts` config reference, `VotingRoom.tsx` `useEffect` deps warning, and frozen-poll banner wording
- [x] Pass typecheck, lint (only expected Google Fonts warning), unit tests (20/20), integration tests against `voteroom_test` (25/25 including M01–M11), and production build
- [x] Pass isolated Playwright E2E suite (`tests/e2e/voting-modes.spec.ts` including blocked-cookies scenario) and restart clean port `3000` server
- [x] Update `README.md` with 3 voting modes, additive migration, rollback guidance, and two-phone shared Wi-Fi test
