# VoteRoom Production Launch Checklist

Use this checklist before opening a public poll or deploying VoteRoom to production.

## Environment & Secrets
- [ ] `NODE_ENV=production`
- [ ] `APP_URL=https://vote.yourdomain.com` (HTTPS only)
- [ ] Fresh `ELIGIBILITY_HMAC_SECRET_V1` generated via `openssl rand -hex 32` and stored strictly outside the database
- [ ] Fresh `SESSION_HMAC_SECRET` and `MFA_ENCRYPTION_KEY` generated independently
- [ ] `ELIGIBILITY_HMAC_SECRET_CURRENT_VERSION` recorded and backed up (NEVER rotate mid-poll)
- [ ] `ENABLE_LOCAL_TEST_IP_ADAPTER=false`
- [ ] `REQUIRE_ADMIN_MFA=true`
- [ ] Demo seed NOT executed in production (`voteroom` starts empty)

## Network & Proxy Trust Chain
- [ ] App container port `3000` is private (NOT exposed to the public internet)
- [ ] Reverse proxy (Caddy/Nginx/Cloudflare) overwrites incoming `X-VoteRoom-Verified-IP` with verified peer IP and passes matching `TRUSTED_PROXY_SECRET`
- [ ] `TRUSTED_PROXY_MODE=gateway` (or `cloudflare`) configured and tested against spoofed `X-Forwarded-For` headers
- [ ] SSE stream path `/api/polls/*/stream` has proxy buffering disabled (`flush_interval -1` in Caddy / `proxy_buffering off` in Nginx)
- [ ] HTTPS certificate active and HTTP redirects to HTTPS

## Bot Protection & Rate Limiting
- [ ] Real Cloudflare Turnstile site key and secret key configured (`TURNSTILE_MODE=live`)
- [ ] `TURNSTILE_EXPECTED_HOSTNAME` matches exact production hostname
- [ ] No Cloudflare test keys (`1x00000000...`) anywhere in production config
- [ ] Redis 7 running with AOF persistence and healthy connectivity

## Admin Accounts & Security
- [ ] First owner created via `npm run admin:create` (no default credentials)
- [ ] Owner MFA authenticator enrolled and recovery codes stored offline
- [ ] Admin audit trail verified and restricted database role used (optional hardening)
- [ ] Content Security Policy tested with Turnstile widget loaded

## Storage, Backups & Retention
- [ ] PostgreSQL named volume / managed instance automated daily backups configured
- [ ] Test restore performed into a separate database to verify `pg_restore` succeeds
- [ ] Uploaded images persisted on durable volume or S3-compatible bucket (survives restarts)
- [ ] Scheduled cron configured for `npm run retention:cleanup` (purges closed-poll eligibility keys after retention window while preserving vote totals)
- [ ] Log aggregation verified to redact IPs, tokens, secrets, cookies, and opinions

## Pre-Poll Organizer Checks
- [ ] Confirm voting mode (`STRICT_IP` vs `INVITATION`) with organizer — document shared Wi-Fi trade-offs
- [ ] Confirm result visibility (`LIVE`, `AFTER_VOTING`, `AFTER_CLOSE`) and activity mode (`LIVE_20`, `DELAYED_GROUPED`, `OFF`)
- [ ] Review draft preview on desktop and mobile (English & Hindi)
- [ ] Keep demo/test polls out of production database
