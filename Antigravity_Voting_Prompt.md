# Build VoteRoom — a live voting app with a private admin panel

Act as the senior full-stack engineer, product designer and QA engineer for this project. Read the entire brief before editing. Build the working application in this workspace. I want to open the site, create a poll as an admin, upload real candidate photos, vote on a phone and see another screen update immediately.

## 1. How to work

- Inspect the existing project, repository instructions, package manager, environment and current changes. Preserve unrelated work. For an empty project, scaffold in this folder without creating an extra nested repository.
- Give a short implementation plan, then implement it in the same run. Continue through database migrations, UI, integration, tests, browser checks, fixes and documentation. A plan or a frontend mockup alone is incomplete.
- Make routine decisions independently using the defaults below. If an external credential is unavailable, keep working locally with the documented development setup. Say exactly which production integration remains unverified. Never invent a secret, sign up for paid services, publish the app, send messages to real voters or modify production data.
- Build the essential voting flow first. Keep a concise checklist in the repository so work can resume if interrupted. Keep the app running locally when possible and give me the actual URL. Use clear English for the code and simple Hinglish for the handoff.

## 2. What I want to ship

Create a reusable platform for informal public opinion polls and community contests. Each poll allows one choice from 2 to 30 candidates. The public experience is a single responsive page. The admin area is private. Multiple polls must remain independent.

| Decision | Default |
| --- | --- |
| Public entry | The featured poll at / and each poll at /p/[slug] |
| Admin entry | /admin/login and protected /admin routes |
| Voting rule | One accepted vote per observed public IP per poll, no voter login |
| Stronger alternative | A single-use personal invitation per eligible voter, selectable before opening |
| Results | Live counts, percentages and total, visible to everyone by default |
| Activity | Last 20 accepted votes showing the chosen candidate, newest first |
| Opinion | Optional, up to 500 characters, visible only to the admin by default |
| Time | Store UTC, show Asia/Kolkata by default, label the timezone |
| Languages | English and Hindi switch, including errors, instructions and confirmation |
| Product name | VoteRoom, configurable in one place |

The core promise is precise. In strict IP mode, clearing cookies, using private browsing or switching browsers must not create another vote when the observed public IP is unchanged. Different people can share an IP, and the same device can change IP. Explain both limitations before voting. Never claim to identify a device permanently, guarantee one human per vote, promise 100% security or advertise this as a certified election system.

## 3. Design the public page

Make it feel like a finished voting product. The first screen should show the actual question and candidates. Avoid a marketing hero, oversized headings, decorative dashboards, stock testimonials and fake social proof.

### Visual direction

- Use a compact checkmark-in-ballot symbol, the VoteRoom wordmark, a restrained dark navy background (#0B1020), slate surfaces (#141D31), near-white type, periwinkle accents (#9CAFFF) and a mint live indicator. Check contrast for all text and button states. Provide a light theme.
- Use a legible sans-serif with Devanagari support, tabular digits for counts, comfortable spacing, 14–18 px corner radii, subtle borders and short transitions. Give each candidate equal photo area and button emphasis.
- Target a centered layout up to 1180 px. Show 3 or 4 cards across on wide screens, 2 on tablets and compact full-width candidate rows on narrow phones. Avoid clipped Hindi text and horizontal scrolling at 320 px. The mobile confirmation sheet must stay usable above the keyboard.
- Use accessible radio selection, labelled controls, keyboard navigation, visible focus, descriptive errors, focus restoration, 44 px touch targets and reduced-motion support. Every chart needs readable numbers. Live updates must never move a Vote button under a user's finger.

### Page from top to bottom

1. **Navigation.** Show brand, language, theme and Share. Share the canonical poll URL with the native share sheet, copy-link fallback and a locally generated QR code. Never include an invitation, session or receipt in the URL.
2. **Poll header.** Show optional banner, title, concise rules, status, closing date, countdown and total votes when visible. Derive time from the server. Show a clear state when there is no featured poll, the poll is scheduled, paused, closed, archived or unavailable.
3. **Candidate choices.** Show photo, name, short description and a Vote button labelled with the candidate's name. If results are visible, include vote count, percentage and an animated bar. Keep ballot order stable during updates. Put the sorted leaderboard in a separate section. Support a fair initial shuffle per visitor that stays stable for the session.
4. **Confirmation.** Clicking Vote selects a candidate and opens a centred dialog or mobile bottom sheet. Show the selected photo and name, a Change choice action, an optional plain-text opinion with live counter, visibility notice, any required verification, and “Your vote is final.” Provide Cancel and Confirm vote. Never submit on the first selection.
5. **Submission.** Disable repeated taps while sending. Show success only after the server commits. Keep the final selection visible in the success confirmation, disable further voting in that session and refresh the authoritative totals. If the connection drops, show “Checking whether your vote was saved…” and resolve the prior request safely before another submission.
6. **Results.** Show total accepted ballots, each candidate's votes, percentage, progress bar, rank and lead margin. Use raw counts for ranking. Share ranks for ties. At zero votes show 0% for every candidate and no leader. Calculate 100 × candidate votes / total, display one decimal place and explain any rounding difference. After closing, show the winner or all joint winners. Never declare a winner with zero votes.
7. **Latest 20 votes.** At the bottom show the chosen candidate's thumbnail and name for each accepted vote. Use a coarse relative time such as “Just now” or “A few minutes ago”. Show fewer rows when fewer votes exist. On a new accepted vote, add it to the top and remove only the oldest visible row. Count distinct ballots even when consecutive votes choose the same candidate. Show a calm empty state until the first vote.
8. **Footer.** Include accessible links to poll rules, data use and contact details when configured. Fit privacy notices and rules into the single-page experience.

Use friendly, specific messages. For an IP duplicate say “A vote has already been recorded from this network for this poll. Shared Wi-Fi can affect this limit.” In Hindi use “इस नेटवर्क से इस पोल में वोट दर्ज हो चुका है। साझा वाई-फ़ाई पर यह सीमा लागू हो सकती है।” Do not disclose who voted or which candidate they selected. Provide separate messages for expired invitations, paused voting, a missed deadline, an unavailable verification service and temporary request limits.

## 4. Give the admin real control

- Protect every admin page, server action, API, upload and export with server-side authentication and authorization. Disable open admin registration. Provide a local interactive command to create the first owner. Use a maintained auth library, strong password hashing, MFA enrolment and recovery codes. Require MFA for production admins. Never put default credentials in the source, seed or README.
- Build an overview with a poll selector, actual accepted vote count, candidates, trends by hour, pending opinions, duplicate attempts and rate-limited attempts. Label attempts separately from votes. Show empty states for unmeasured metrics. Never simulate viewers or fraud counts.
- Create a poll editor with title, description, unique share slug, banner, rules, start and end times, timezone, security mode, visibility settings, opinion policy and featured-poll switch. Validate dates, candidate count and required fields. Include draft preview for desktop and mobile.
- Add, edit, reorder and remove draft candidates. Support name, short bio, photo upload, crop or reposition preview, replacement and a graceful fallback. Use a new storage key for each image version so a later edit cannot change a live candidate's picture.
- Provide draft, schedule, start, pause, resume, close, archive and duplicate-as-new actions. Require explicit confirmation for irreversible close. Automatically enforce start and end times even if a scheduled job is late. Pausing does not extend the end time. Resume is forbidden after expiry. An archived poll remains read-only.
- At publication, freeze candidate identities, ballot rules, privacy settings, voting mode and deadlines. If a correction becomes necessary, offer duplication into a fresh draft with a new poll ID and zero votes. No production reset, manual count adjustment, ballot editing, deleting individual valid votes or reopening a closed poll.
- Add an audit history with admin, action, poll, time, reason and safe changes. Include start, pause, resume, close, settings, moderation and exports. Restrict edits and deletion of audit entries. Explain the limits of protection against a database owner.
- Give the admin aggregate CSV export and a print-friendly final report that can be saved as PDF. Include poll details, timezone, close date, valid count, candidate totals, percentages, tie outcome and voting rule. Prevent spreadsheet formula injection. Exclude voter identifiers, opinions and secrets.

## 5. Implement the voting rules on the server

### Strict IP mode, required and selected by default

1. Determine the client address from the server connection or a documented trusted reverse proxy. In the supplied container setup, expose only the gateway and have it overwrite incoming client-IP headers with the verified peer address. Keep the application origin private. If using another CDN, document how that specific trust chain is established. Never trust an arbitrary incoming X-Forwarded-For value, a browser-supplied IP field or a public IP lookup in the frontend.
2. Use a maintained IP parser to canonicalize IPv4, IPv6 and IPv4-mapped IPv6. Use the exact normalized address as the default policy. Document IPv6 address rotation and shared mobile carrier networks. If the trusted address cannot be obtained in production, pause acceptance with a clear configuration error. Never substitute a shared constant such as “unknown”.
3. Derive a poll-specific pseudonymous key on the server using a standard HMAC-SHA-256 library with a dedicated secret and unambiguous encoding of the purpose, poll ID and canonical address. Store only that key for duplicate prevention. Keep the secret outside the database and persist its version for the poll lifetime. Losing or rotating it mid-poll must never silently re-enable duplicate voting.
4. Enforce a non-null database uniqueness constraint on (poll_id, eligibility_key). This is the final duplicate check. Cookies may remember UI state. Clearing them must have zero effect on eligibility. Never rely on localStorage, client JavaScript or a device fingerprint for enforcement.
5. Explain before publication that a hostel, office or family may share one address, and that a different IP may allow another vote. Present invitation mode as an alternative. Do not silently add a second IP restriction to invitation mode.

### Invitation mode, also implement locally

- Let an authenticated admin issue one high-entropy single-use code per eligible person before publication. Generate with a secure random source. Provide a one-time private download for distribution. Store only protected digests. Never log raw codes, expose them in query strings, or show a code alongside any ballot.
- Users enter their code inside the confirmation flow. Verify its poll binding, validity, expiry, revocation and unused state. Redeem it atomically with the ballot. An unsuccessful transaction must leave the code usable. Different valid invitations on one shared IP must work. A reused invitation from another device must fail.
- Explain that the organizer is responsible for distributing one code to each eligible person. A transferable code cannot by itself prove a person's identity.
- Optional extension after both modes work and pass tests: a provider-backed mobile OTP mode with expiry, attempt limits and resend cooldown. One verified number gets one vote per poll. Do not show this option as usable without a real configured provider. Keep paid SMS off by default. Never simulate a verified production user.

### Anti-abuse and secure operations

- Add distributed rate limits for admin login, code checks, vote attempts and uploads. Use Redis with expiring keys. Tune thresholds separately for shared networks and return a retry time. Rate limits do not replace ballot uniqueness.
- Integrate Cloudflare Turnstile for the production vote flow. Validate tokens through Siteverify on the server, enforce expected hostname and action, handle expiry and reuse, and provide an accessible retry. Use verified test keys or an isolated test adapter for development. A production build must reject test bypasses and missing required verification configuration.
- Do not collect invasive fingerprints. Treat optional IP reputation signals as reasons for additional verification, never as proof of fraud. Do not label every duplicate or network error as a bot.
- Enforce HTTPS in production, secure HttpOnly session cookies, appropriate SameSite settings, session expiry and revocation, origin and CSRF checks, strict request schemas, bounded bodies and output escaping. Provide a tested content security policy compatible with the chosen verification widget. Keep secrets server-only.
- Restrict image uploads to authenticated admins. Accept JPEG, PNG and WebP up to 5 MB, validate actual decoded format, cap pixel dimensions, re-encode, strip metadata and save under generated names. Reject SVG and executable content. Persist images across app restarts. Use a persistent local volume in development and document S3-compatible storage for deployments.
- Review logs from the app, gateway, database, analytics and error tracking. Redact request bodies, secrets, tokens, raw IPs and opinions. Treat pseudonymous keys as sensitive. Document retention and automatic cleanup after a poll becomes permanently closed. Preserve aggregate counts.

## 6. Protect voter privacy while showing live results

- Keep eligibility records, ballots and opinions in separate tables. A ballot contains the poll, candidate and ordering information. It must not contain an IP, eligibility key, user ID, invitation, phone, browser information, comment or shared request identifier. Do not create an admin screen that joins a voter to a choice.
- Save optional remarks independently with poll ID, plain text, consent, moderation state and a coarse time bucket. Do not include the selected candidate automatically. Reject oversize input. Render plain text safely. Inform voters that free text may reveal their identity.
- Support disabled, admin-only and moderated-public opinions. Public display requires explicit opt-in by the voter and admin approval. Keep comments separate from the last-20 feed. Hiding, rejecting or deleting a remark must leave all vote counts unchanged.
- Implement result visibility policies for everyone live, after voting, or after close. For “after voting”, require a server-validated poll-scoped receipt. An IP match alone cannot prove participation to another person on shared Wi-Fi. Explain what happens if the receipt is lost.
- Enforce the same visibility on the server for HTML, serialized page data, route handlers, charts, counts, events, feeds and caches. Avoid shared caching of personalized responses. A hidden leaderboard with a public live feed is a data leak. Disable candidate-level activity whenever results are hidden from that viewer. Suppress running result signals for after-close polls.
- Allow the admin to choose live last-20, delayed grouped counts or activity off. Make clear before opening a poll that live totals and activity can reveal a choice by timing in a small group. For a privacy-focused poll, offer after-close totals with activity fully disabled. Do not promise ballot secrecy.
- Public activity may contain candidate details and coarse time only. No exact timestamps, public sequential ballot IDs, receipt data, comments or identifying network data. Use a poll-specific opaque display key if the renderer needs one.

## 7. Engineering blueprint

For a new project use one TypeScript application with Next.js App Router on a long-running Node.js runtime, Tailwind CSS, PostgreSQL, Prisma, Redis, Zod, a maintained auth solution, a chart library only where helpful, Vitest and Playwright. Prefer compatible stable releases and commit the lockfile. Reuse an equivalent working stack if the repository already has one. Avoid unnecessary microservices.

Provide Docker Compose for the gateway, app, PostgreSQL and Redis, with health checks and named volumes. Make it run on macOS with Apple Silicon, including an M3 MacBook. Include an alternative native development setup with just the dependencies containerized. Keep production and local test configurations separate.

### Data and routes

- Model admin accounts, auth sessions, polls, candidates, eligibility claims, invitation digests, ballots, opinion moderation, submission receipts and admin audit events. Add migrations and indices. Enforce ballot membership using a composite foreign key from (poll_id, candidate_id) to the matching candidate in that poll. Prevent cascading deletion of live elections or their ballots.
- Provide a public poll snapshot, a vote submission endpoint, a scoped receipt/status check and a live update stream. Provide private routes for admin lifecycle operations, candidate management, photo uploads, moderation and exports. Document input fields, allowed states and useful response codes.
- The browser may send the poll reference, chosen candidate ID, optional opinion, consent flag, verification data and a random idempotency key. It cannot set vote weight, vote count, timestamp, IP, eligibility key, admin role or publication status.

### One safe vote transaction

1. Give the visitor a secure session and generate a fresh high-entropy submission key for each deliberate confirmation. Keep the same key for retries of that confirmation. Scope replay handling to that poll and session. Return the saved outcome for an already committed matching request before asking for another single-use challenge. Reject conflicting reuse without revealing the original selection.
2. Validate input and rate limits. Complete network verification outside the transaction. If a verification token was consumed during a failed attempt, supply a safe fresh challenge while retaining the intended submission key.
3. Start a short PostgreSQL transaction. Coordinate vote and lifecycle operations using compatible row locks or equivalent transactional controls. For a modest poll it is acceptable to serialize writes per poll. Recheck prior submission, poll state, database time and candidate membership after acquiring the lock. Accept only when the poll is live and start <= current database wall-clock time < end.
4. Atomically claim the unique eligibility key or redeem the invitation, insert exactly one ballot, save any valid opinion separately and record the minimal retry outcome. No public or admin receipt should encode the candidate. On failure roll back all writes. Correctly distinguish a replay, a new duplicate, a closed poll and a temporary service failure.
5. Commit before acknowledging success or notifying anyone. Derive counts from accepted ballots. Use an authoritative, consistently read poll snapshot. If counters are added later, update them inside the same transaction and reconcile them with ballots. Blocked requests and rejected submissions never enter totals or the feed.
6. Use Server-Sent Events for one-way live updates and Redis pub/sub for multiple app instances if needed. Broadcast only safe invalidation signals to authorized viewers. Refetch each viewer's authorized snapshot. Ensure a hidden-results stream does not reveal individual submissions through event timing. Coalesce repeated events, prevent stale responses from replacing newer ones, reconnect with backoff and fall back to periodic refresh. Refresh after returning to a backgrounded tab. Disable proxy buffering for streams.
7. Aim for visible updates within two seconds on a healthy local connection. Show “Reconnecting” or “Last updated” on network failure. Keep the database authoritative if an event is lost. A failed broadcast after commit must never turn a valid vote into a second submission.

## 8. Prove it works

Create repeatable automated tests with isolated local fixtures. Test the actual PostgreSQL constraints and transaction path, plus browser behaviour. Limit concurrency tests to this project's local test database and local test server. Do not send test traffic to external services or a deployed poll.

| ID | Test | Required result |
| --- | --- | --- |
| T01 | Owner signs in, creates a draft, uploads two photos, previews, publishes, pauses, resumes and closes | Each action works, persists and is audited. Unauthorized visitors cannot manage the poll. |
| T02 | Submit once, clear cookies and storage, then use a fresh browser context with the same trusted IP | Only one accepted ballot. The second attempt sees the shared-network message without the earlier choice. |
| T03 | Send two tabs and 20 concurrent local submissions with the same eligibility key, different request keys and mixed candidate choices | Exactly one ballot, one eligibility claim, one increment and at most one remark. Verify in the database. |
| T04 | Model a lost response after commit and retry the same request | A stable success outcome with no duplicate vote, opinion or feed entry. A conflicting payload cannot replace the choice. |
| T05 | Test equivalent IPv6 representations, IPv4-mapped addresses and gateway handling of untrusted client headers | Equivalent addresses resolve consistently. Browser claims cannot override the server's configured source. |
| T06 | Submit to two independent polls using one IP. Then use a candidate belonging to a different poll | One vote per poll works. Cross-poll voting fails with no data changes. |
| T07 | Try an expired or revoked invitation, two valid codes from shared Wi-Fi and reuse of a spent code | Exactly the two valid codes succeed. A rollback does not burn a code. |
| T08 | Test before start, at start, paused, at end, after close, and a close racing a submission | The server enforces the time boundary and the final tally remains stable after close. |
| T09 | Open two browser windows. Cast a valid vote in one. Then disconnect the other, vote again with an eligible test voter and reconnect | Counts, percentages, rankings and feed converge without a manual refresh. |
| T10 | Count zero votes, a 5–3–2 split, a tie and 25 distinct accepted ballots | Zero has no leader. The split is 50%, 30%, 20%. Ties are correct. Only the newest 20 are shown, including consecutive identical choices. |
| T11 | Exercise all result visibility modes as an unverified viewer, a receipt holder and another shared-IP browser | No hidden data in page source, API, events or caches. Another viewer cannot use an IP match to unlock results. |
| T12 | Submit no opinion, Hindi text, 500 characters and 501 characters. Approve, hide and remove a public opinion | Boundaries and consent are respected. No moderation action changes a vote or exposes a voter. |
| T13 | Check admin access, session expiry, invalid image uploads, disabled production test settings and a verification outage | Protected actions stay protected. Invalid requests leave no partial records. Errors are actionable. |
| T14 | Restart the app and data services without deleting volumes | Polls, counts, photos, eligibility and closed status persist. Every final export matches the database totals. |
| T15 | Review mobile, tablet and desktop layouts, keyboard-only voting, long names, Hindi, light and dark themes | No clipped buttons, accidental submissions, overlap or horizontal scroll. The dialog traps and restores focus correctly. |

Use a labelled local demo that does not need paid services. Seed one fictional live poll, one empty draft and one closed tie. Use bundled original avatars or clear illustrative placeholders for demo candidates. Keep production empty. Do not pre-consume the local user's vote. To verify strict IP handling on localhost, use isolated test fixtures at the server boundary. Never add a public “change my IP” field, reset link or production bypass.

## 9. Finish and hand off

Work in these milestones and keep going until the essentials are complete.

1. Set up the data model, configuration checks, migrations, admin bootstrap and a local seed.
2. Build one complete vertical flow from draft creation and photo upload to an accepted vote and live result in another window.
3. Add invitation mode, full lifecycle, privacy settings, opinions, latest 20, exports, Hindi and responsive polish.
4. Run the automated tests and inspect the app in a real browser if available. Review screenshots at 390 × 844 and 1440 × 900 for the ballot, mobile confirmation, submitted state, live feed and admin editor. Fix issues and repeat checks.
5. Run formatting, lint, type checking, unit, integration and end-to-end tests plus a production build. Report the actual commands and outcomes. If a browser, Docker or credentials are unavailable, identify the exact check that could not run. Never call an unrun check a pass.

Deliver the source, dependency lockfile, migrations, example environment file with safe placeholders, local startup scripts, tests, Docker Compose, README and a concise launch checklist. Include the exact macOS commands for initial setup, admin creation, running the app, starting the demo, opening the public and admin pages, running tests and safely stopping services. Document proxy configuration, Turnstile setup, secret management, image persistence, backups, restore checks, retention, known limitations and rollback. Keep production deployment a separate explicit action.

In the final response, give me the local URLs, the shortest working setup sequence, the first-admin command, the demo poll, the test results, screenshots if available and any remaining production setup. Explain in simple Hinglish how I can create a poll, verify duplicate protection and confirm live updates using two browsers. Highlight the difference between sharing a network and sharing a device.

## 10. Implementation references

Check current official documentation for the versions actually installed. Use these references for the specific design decisions above.

- [Shared public IP limitations, RFC 6269](https://www.rfc-editor.org/info/rfc6269/)
- [MDN on trusted forwarding headers](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For)
- [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) and [transaction locks](https://www.postgresql.org/docs/current/explicit-locking.html)
- [Cloudflare Turnstile server validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- [OWASP bot management](https://cheatsheetseries.owasp.org/cheatsheets/Bot_Management_and_Anti-Automation_Cheat_Sheet.html), [MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html), [uploads](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and [logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)

Start by inspecting the workspace and then build the project. The acceptance tests above define completion.
