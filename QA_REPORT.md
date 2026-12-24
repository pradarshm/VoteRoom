# VoteRoom — Pre-Release Quality Assurance Report

**Date:** 2026-12-24  
**Scope:** Complete pre-release audit against `Antigravity_Voting_Prompt.md` (Sections 1–10) and Acceptance Tests `T01`–`T15`.  
**Environment:** macOS arm64 (Apple Silicon), Node `v20.18.3`, PostgreSQL `17.12`, Redis `8.12.2`, Google Chrome (via Playwright).

---

## Executive Summary

All **15 acceptance criteria** achievable in the local environment were audited, fixed where gaps existed, and verified against live PostgreSQL 17, Redis 8, Next.js `15.5.31`, and Google Chrome.

- **Unit Tests (Vitest):** `18 / 18` passed (`tests/unit/core.test.ts`)
- **Integration Tests (Vitest, isolated `voteroom_test` DB + Redis DB 1):** `15 / 15` passed (`tests/integration/voting.test.ts`)
- **End-to-End Browser Tests (Playwright + Chrome):** `6 / 6` passed (`tests/e2e/voteroom.spec.ts`, `tests/e2e/live-and-admin.spec.ts`, `tests/e2e/qa-full.spec.ts`)
- **TypeScript (`npm run typecheck`):** `0` errors
- **ESLint (`npm run lint`):** `0` errors (`1` expected warning for `<link>` Google Font stylesheet avoiding a Next.js 15.5 Devanagari `next/font/google` parser crash)
- **Production Build (`npm run build`):** `PASS` (`33` dynamic routes compiled cleanly)

No test results were fabricated. Items requiring external services or tools absent on this machine (Docker daemon, real Cloudflare Turnstile production keys, real HTTPS domain, S3 bucket, paid SMS OTP provider) are explicitly listed under **Remaining Production Requirements** below.

---

## Defects & Gaps Found During QA Audit — Fixes Applied

| # | Area | Finding | Fix Applied | Verified |
| --- | --- | --- | --- | --- |
| 1 | Unused Dependencies | `clsx` and `tailwind-merge` were installed in `package.json` with zero imports in `src/`. | Removed via `npm uninstall clsx tailwind-merge`. | `package.json` + build clean |
| 2 | Admin Candidate Editor | Backend `PATCH /api/admin/polls/[id]/candidates/[candidateId]` supported editing draft candidate name, Hindi name, bio, Hindi bio, and crop focal point, but the UI lacked an inline edit form. | Added inline **Edit / Save candidate** form on every draft candidate card in `PollEditorClient.tsx`, including crop X/Y sliders. | Playwright `qa-full.spec.ts` |
| 3 | Draft Banner Control | Admin could upload a draft poll banner but had no button to remove it. | Added **Remove banner** button in `PollEditorClient.tsx`. Also reset file input values (`e.target.value = ""`) so re-selecting the same filename triggers `onChange`. | Build + code review |
| 4 | App-Origin Security Headers | `server.mjs` emitted baseline headers but relied solely on `docker/Caddyfile` for CSP and HSTS. | Added Turnstile-compatible `Content-Security-Policy` (excluding `'unsafe-eval'` in production) and HTTPS-only `Strict-Transport-Security` directly inside `server.mjs`. | Playwright `qa-full.spec.ts` header assertion + `curl -I` |
| 5 | Invitation CSV Export Safety | Client-side one-time invitation CSV download did not neutralize formula-injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`). | Added formula-injection escaping (`safeCsv`) in `PollEditorClient.tsx#downloadOneTimeCodes`. | Code review + build |
| 6 | Print Report Contrast | Printing `/admin/polls/[id]/report` while in dark mode could inherit faint slate variables inside `.print-card`. | Added `@media print` CSS variable overrides forcing high-contrast light ink/background tokens. | `globals.css` + build |
| 7 | i18n Hardcoded Strings | `ConfirmationDialog.tsx` had an inline locale ternary and `VotingRoom.tsx` displayed untranslated `"Sum:"` in Hindi rounding notice. | Added `confirm.confirmedOnServer` and `results.roundingSumLabel` to `types.ts`, `en.ts`, and `hi.ts`. | Typecheck + E2E |
| 8 | Keyboard Accessibility & Modals | Public `radiogroup` lacked Arrow key navigation between candidates; Admin Create Poll and Close Confirmation modals lacked `Escape` dismissal. | Added ArrowLeft/ArrowRight/ArrowUp/ArrowDown focus cycling in `VotingRoom.tsx` and `Escape` handlers in `AdminDashboard.tsx` and `PollEditorClient.tsx`. | Playwright `qa-full.spec.ts` (Arrow/Enter/Escape/focus restore) |
| 9 | SSE Stale Closure & Local Boundary | `refreshSnapshot` closed over initial `snapshot` inside the SSE effect, and countdown expiry relied solely on SSE boundary signal. | Switched `refreshSnapshot` to `slugRef` and triggered a one-shot authoritative refresh when the server-anchored countdown hits zero. | Build + E2E `T09` |
| 10 | Admin Grammar Polish | Overview poll cards rendered `"1 votes"` and `"1 pending notes"`. | Fixed singular/plural rendering (`1 vote`, `1 pending note`). | Inspected `admin-overview.png` |
| 11 | Earlier Build/QA Fixes Preserved | Light-mode instant theme swap (`.theme-switching`), hourly trend chart `h-full` explicit pixel bar heights, `2-candidate` image `max-h-[260px]` cap, `canonicalizeIp` bracket+zone order, `voteroom_test` `current_database()` guard, and coarse bucket `"Just now"` threshold (`< 6 min`). | All preserved and re-verified. | Inspected screenshots + full suite |

---

## Acceptance Test Matrix (T01–T15)

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| **T01** | Owner signs in, creates draft, uploads 2 photos, previews, publishes, pauses, resumes, closes, unauthorized blocked | **PASS** | `live-and-admin.spec.ts` + `qa-full.spec.ts` (401 on `/api/admin/polls`, `/audit`, `/export`, `/opinions`, `/uploads`; lifecycle audited) |
| **T02** | Submit once, clear cookies/storage, fresh browser context with same trusted IP → blocked without revealing prior choice | **PASS** | `voting.test.ts` (`T02`) + `live-and-admin.spec.ts` |
| **T03** | Concurrent submissions (20 parallel, same eligibility key, mixed choices) → 1 ballot, 1 claim, ≤1 opinion | **PASS** | `voting.test.ts` (`T03`: 1 accepted, 19 `DUPLICATE_IP`, DB count = 1/1/1) |
| **T04** | Lost response after commit + retry same request + conflicting payload rejected without revealing choice | **PASS** | `voting.test.ts` (`T04`) + `qa-full.spec.ts` (browser aborts committed vote response, shows `"Checking whether your vote was saved…"`, retry resolves cleanly, DB count = 1) |
| **T05** | IPv6 equivalence, IPv4-mapped IPv6, untrusted forwarding header handling | **PASS** | `core.test.ts` + `voting.test.ts` (`T05`) + `qa-full.spec.ts` (live spoofed `X-Forwarded-For`, `X-VoteRoom-Verified-IP`, `X-VoteRoom-Socket-IP` stripped by `server.mjs`) |
| **T06** | Independent polls with same IP; cross-poll candidate rejected | **PASS** | `voting.test.ts` (`T06`) + composite FK `Ballot([pollId, candidateId]) -> Candidate([pollId, id])` |
| **T07** | Expired/revoked invitations rejected; 2 valid codes on same shared IP succeed; spent reuse rejected; rollback preserves code | **PASS** | `voting.test.ts` (`T07`, `T07b` cross-poll candidate rollback) + `qa-full.spec.ts` (admin batch UI + 2 voters on shared IP) |
| **T08** | Before start, at start, paused, at end, after close, and close racing submission | **PASS** | `core.test.ts` + `voting.test.ts` (`T08`, `T08b` close racing 5 concurrent votes) |
| **T09** | Two browser windows live SSE updates; disconnect, vote, reconnect → converge without manual reload | **PASS** | `live-and-admin.spec.ts` + `qa-full.spec.ts` (`setOffline(true)` → vote → `setOffline(false)` → auto-converged to tie) |
| **T10** | Zero votes (no leader), 5–3–2 split (50/30/20), tie (joint winners, shared ranks), rounding note, 25 ballots → newest 20 | **PASS** | `core.test.ts` + `voting.test.ts` (`T10` 25 identical choices → 20 unique opaque keys) |
| **T11** | `AFTER_VOTING` receipt-only (no IP unlock) & `AFTER_CLOSE` zero leakage in SSR HTML, API, SSE | **PASS** | `voting.test.ts` (`T11`) + `qa-full.spec.ts` (SSR HTML, snapshot JSON, SSE `"liveSignals":false`) |
| **T12** | Empty/Hindi/500/501 opinions, consent required for public display, moderation leaves vote counts unchanged | **PASS** | `voting.test.ts` (`T12`, `T12b` non-consented opinion excluded even if approved) |
| **T13** | Admin auth, session expiry, invalid uploads (SVG/HTML/spoofed JPG), prod test-setting rejection, verification outage, DB triggers | **PASS** | `core.test.ts` (`validateEnv` prod rejection + SVG reject) + `voting.test.ts` (PG triggers + outage) + `qa-full.spec.ts` (HTTP 400 invalid uploads + expired `AdminSession` → 401/redirect) |
| **T14** | Restart app without losing data; polls, counts, photos, eligibility, closed status persist; CSV matches DB totals | **PASS** | Server stopped & restarted cleanly; `campus-fest-headliner-2026` (7 votes `LIVE`), `neighborhood-movie-night-2026` (10 votes tie); CSV export verified in `live-and-admin.spec.ts` |
| **T15** | Mobile (`390×844`), tablet (`768×1024`), desktop (`1440×900`), narrow Hindi (`320×640`), keyboard-only voting, long names, dark & light themes, focus trap/restore | **PASS** | `voteroom.spec.ts` + `qa-full.spec.ts` + visual screenshot inspection (`desktop-1440-dark-ballot.png`, `desktop-1440-light-ballot.png`, `desktop-1440-hindi.png`, `desktop-1440-closed-tie.png`, `mobile-390-ballot.png`, `mobile-390-confirm-sheet.png`, `tablet-768-ballot.png`, `admin-overview.png`, `admin-editor-candidates.png`, `qa-admin-invitations.png`) |

---

## Visual Inspection Summary

- **Above-the-fold layout (`1440×900`):** Brand bar, banner, question, status/countdown, and all 4 candidate cards + Vote buttons fit above the fold without vertical clutter.
- **Light & dark themes:** Instant `.theme-switching` transition eliminates mid-fade contrast drop; high contrast verified on both themes.
- **Devanagari / Hindi:** Clean typography via `Noto Sans Devanagari` with zero clipping or horizontal overflow at `320px`.
- **Admin overview & invitations:** Hourly trend bars render proportionally with tabular numbers; singular/plural grammar (`1 pending note`) verified; one-time invitation code banner and CSV button clearly warn codes cannot be viewed again.
- **Dev-only indicator note:** The floating bottom-left `"N"` badge visible in dev screenshots comes from Next.js development mode only and is **not included** in `NODE_ENV=production` builds.

---

## Code Hygiene & Production Readiness Audit

- No `TODO` / `FIXME` / `HACK` comments or fake/mock live stats in `src/` or `server.mjs`.
- Only structured JSON logging via `src/lib/logger.ts` (redacts passwords, tokens, cookies, raw IPs, eligibility keys, opinions, and secrets) and two server startup/shutdown lifecycle lines in `server.mjs`.
- `clsx` and `tailwind-merge` removed.
- Production `.env` validation (`src/lib/env.ts`) verified to throw on `NODE_ENV=production` if `ENABLE_LOCAL_TEST_IP_ADAPTER=true`, `TURNSTILE_MODE !== "live"`, test Turnstile keys are supplied, `REQUIRE_ADMIN_MFA !== "true"`, or `APP_URL` is non-HTTPS.
- No default admin credentials exist in source, seed, or docs. Local `.env` is gitignored (`0600`).

---

## Remaining Limitations & Production Requirements (Not Verified Locally)

1. **Docker Compose & Caddy TLS Runtime:** `docker` is not installed on this macOS machine; `Dockerfile`, `docker-compose.yml`, `docker-compose.dev.yml`, and `docker/Caddyfile` are prepared but have not been built/executed locally.
2. **Live Cloudflare Turnstile Integration:** Local tests run with `TURNSTILE_MODE=disabled` (app server) and `TURNSTILE_MODE=test` (Vitest). Production requires real Cloudflare site/secret keys and live Siteverify testing on the target hostname.
3. **Production Infrastructure:** Provision HTTPS domain, generate fresh 64-hex secrets outside PostgreSQL (never rotate `ELIGIBILITY_HMAC_SECRET_V1` mid-poll), keep production DB empty (do not run `prisma/seed.ts`), keep app port `3000` private behind Caddy/Nginx, configure daily `pg_dump` backups + test restore, and schedule `npm run retention:cleanup`.
4. **Shared Object Storage (multi-instance):** Local development persists images under `./data/uploads`; Docker uses a named volume (`uploads`). Multi-replica deployments should wire an S3-compatible bucket (R2/S3/B2).
5. **Known Fundamental Limits:** Strict IP mode cannot distinguish multiple humans sharing one public IP (use Invitation mode for shared Wi-Fi/hostels/offices) and can permit another vote if a voter changes networks/carrier IPs. PostgreSQL triggers protect against application-role tampering, not a malicious database superuser. Optional mobile OTP mode is intentionally omitted until a real SMS provider is configured.
