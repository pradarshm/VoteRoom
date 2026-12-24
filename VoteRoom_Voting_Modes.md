# Antigravity task — add shared Wi-Fi voting to VoteRoom

Implement this feature in the existing VoteRoom codebase. Inspect the working tree, schema, gateway, vote handler, eligibility checks, admin editor and tests before editing. Keep the existing stack, styling and unrelated changes. If only the original VoteRoom brief exists, incorporate this change into that build. Give a short plan and proceed through implementation and local verification.

## What must work

I want two friends on the same hostel Wi-Fi to be able to vote from separate phones. I also want a stricter option for contests where clearing cookies must never let someone reuse the same voting credential. Let the admin choose the rule independently for each room. Keep the original Strict IP default.

## 1. Add a Voting Mode section to Create Room and Edit Draft

Use three accessible radio cards. Show the exact rule, a short limitation and a shared-Wi-Fi example. Support English and Hindi. Display the active rule above the public ballot and in the admin overview.

| Admin option | How a vote is counted | Two phones using one public IP |
| --- | --- | --- |
| Strict IP | One vote per observed public IP per room | One accepted vote total |
| Device / Browser (best effort) | One vote per persistent browser credential per room | Two accepted votes with separate credentials |
| Verified (single-use invite) | One vote per valid, room-specific code | Two accepted votes with different codes |

Keep the selected mode editable only in a draft. Lock it at publication, even for scheduled or paused polls. Enforce this in every server write path. Offer “Duplicate as new room” to change the mode after publication. The new room gets a new ID, fresh eligibility and zero votes. Do not copy invitations, receipts, opinions or ballots. Audit mode selection and changes.

## 2. Implement the three policies

### Strict IP

Preserve existing trusted-proxy handling, IP normalization, secret versions, stored key format and duplicate checks. The same observed IP cannot vote twice in one room, even in a fresh browser. A new room allows a fresh vote. Keep the warning about shared networks and changing addresses.

### Device / Browser

- Allow different browsers on the same Wi-Fi. In this mode IP is a signal for abuse monitoring and shared-network-friendly rate limits only. Remove any unconditional one-IP check from the frontend, middleware, endpoints, database indexes and result eligibility logic for this mode only.
- During ballot initialization, issue a high-entropy, server-generated, signed opaque credential in a persistent first-party cookie scoped to this poll. Use a maintained library, HttpOnly, Secure in production, SameSite protections and a suitable expiration through poll close. Ensure the cookie path covers the vote endpoint. Share it across tabs in the browser profile. Avoid issuing a new credential on each page load, vote or network change.
- Require a valid credential before accepting a vote. For blocked cookies or invalid credentials, show an actionable message before submission. Never silently switch to Strict IP. Never trust a client-supplied device ID, raw fingerprint or IP field as an eligibility key.
- Use a dedicated server secret and a standard keyed digest over the poll, mode and credential to derive the database key. Keep it independent of the current IP, browser version and session ID. The same credential must remain ineligible after switching from Wi-Fi to mobile data.
- If using fingerprint-like signals, restrict them to disclosed, coarse, temporary risk signals within this room. Similar devices must never be merged or denied solely because signals match. Minimize collection, obtain consent where required, and avoid canvas, audio, font enumeration, persistent cross-room tracking or recreating deleted identifiers. Challenge unusual bursts with existing server-validated bot protection. Passing a challenge does not establish a unique person.
- Explicitly tell the admin and voter that clearing site data, switching profiles, changing browsers or private browsing can yield a new credential. Never present this as guaranteed one vote per physical phone. If that limitation is unacceptable, recommend Verified before publishing.

### Verified

Reuse the existing single-use invitation implementation, including binding to the poll, secure storage, expiry, revocation and atomic redemption. Let two different valid codes work on one network. Reusing a spent code must fail after clearing cookies, switching browsers or changing IP. The organizer must issue one code per eligible person. If a working OTP provider already exists, allow it as a separately locked verification method with one verified number per room. Never permit switching methods to get a second vote. Do not add paid SMS dependencies or fake OTP success.

## 3. Keep the vote path safe and consistent

- Resolve the mode from the stored poll on the server. Keep eligibility policy separate from vote counting. Use one shared vote transaction, with poll state and deadline checks, candidate membership, idempotency, an atomic unique claim or code redemption, exactly one ballot, and an optional separate opinion. Keep eligibility records separate from choices.
- Preserve the non-null database uniqueness rule on (poll_id, eligibility_key) or the existing equivalent. Scope it to the appropriate credential. A preliminary lookup alone is insufficient. Concurrent submissions from an established credential must commit at most one vote. Retrying an already committed request must recover its prior outcome.
- Update all eligibility prechecks, duplicate messages, response caches and after-vote results permissions. Do not cache a person's eligibility by IP in shared modes. A receipt from one browser must never unlock another voter's private results.
- Only committed ballots affect live totals, percentages, ranking, exports and the latest 20 votes. Keep feed visibility rules intact. Never expose IPs, tokens, codes, fingerprints or the previous candidate in a duplicate response, public feed or log.
- Use an additive migration. Preserve every existing mode, key, vote, result and receipt. Map existing invitation polls to the Verified UI without changing how old codes work. Check migration behaviour against local fixtures. No database reset, bulk rekeying, destructive reseed or live deployment.

## 4. Acceptance checks

Run local integration tests with real database constraints and browser tests with isolated profiles. Scope earlier IP-only assertions to Strict IP. Do not add a public IP override or production test bypass.

| Test | Expected result |
| --- | --- |
| Two fresh browser contexts, same trusted IP, same room | Strict IP counts 1. Browser counts 2. Verified counts 2 with two different codes. |
| Two similar phones with matching browser features | Browser mode accepts both independent credentials. |
| One established browser credential, refresh, new tab, then network change | Still one accepted vote in that room. |
| Clear site data or use a fresh private context | Strict IP still blocks the same IP. Verified still rejects a spent code. Document the Browser limitation honestly. |
| One valid browser credential or one code, 20 concurrent local submissions | Exactly one committed vote and one feed entry, with no duplicate opinion. |
| Same visitor opens a newly created room | A fresh vote is possible under that room's rule. Verified requires a fresh valid code. |
| Attempt to change mode after publication or send a different mode with a vote | Stored rule remains in force. Existing votes are unchanged. |
| Browser blocks cookies or verification is unavailable | Clear error, no silent fallback, no partial vote. |
| Migrate representative existing polls and restart | Historical counts, old duplicate checks, valid invitations and privacy restrictions still work. |

Run the existing suite, new tests, type checks and production build. Resolve failures and report actual results. Update the README with setup, migration, rollback and a two-phone test. End in simple Hinglish with changed files, exact local commands, where to select the mode, verified behaviour, remaining limitations and any checks you could not run. Distinguish simulated browser contexts from physical phones.
