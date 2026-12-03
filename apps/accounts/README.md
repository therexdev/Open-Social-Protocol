# OpenSocial optional hosted account access

This service provides email/password and Google sign-in for the **same OpenSocial identity seed** across devices. Existing recovery-file users can prove wallet ownership, link a login, retain their recovery export, and later remove every hosted login. It uses OpenSocial's `IdentityExport` format and `Signer.fromSeed(hex(seed))`, matching `@osp/sdk/src/vault.ts`; it never substitutes an Aurvania or Use Koinos WIF wallet.

The existing static website remains the frontend. This is a separate Node service, deployed behind HTTPS at `accounts.opensocial.online`. No smart contract deployment or change to on-chain address/nickname transfers is needed. The frontend registers newly created identities through the existing OpenSocial flow and imports returned seeds into its locally encrypted vault.

## Trust and recovery

**This is a custodial recovery service while a login is linked.** The running server can decrypt a complete identity seed and releases it to a browser after successful authentication. Database encryption protects storage; it does not make the operator, master-key holder, compromised service, or malicious frontend unable to sign as a user. Email reset and Google recovery consequently grant access to the wallet. Do not describe this as noncustodial Google recovery or a passkey/MPC wallet.

Users can download the existing independent OpenSocial recovery export, restore without this service or email, and remove all hosted logins using a fresh wallet signature. Removing the final login erases the live account key envelope and all pending email-link envelopes, deletes account/login/session records, and writes durable revocation tombstones. Removing only one login preserves the seed for remaining logins but revokes every existing hosted session and pending account email token. The browser checks a downloaded recovery file against the active identity before requesting final unlink; `backupConfirmed` records that user confirmation, not independent proof that the user retained a file.

A backup seed preserves wallet signing access and the identity's key derivation. It does not reconstruct private-messaging ratchet state or lost local message history. Unlink cannot revoke copies of a seed already exported, downloaded, stolen, or retained outside this service. An operator retaining old database **and** envelope-key backups plus the master key can decrypt them outside the service; journal checks cannot cryptographically prevent that. Restoring only a database whose envelope keys were erased cannot recover those seeds.

## Run and test

Use Node **22.13 or newer**. `node:sqlite` is a built-in Node dependency and may print an experimental warning on Node 22. Run one service process per data directory; this implementation uses process-local rate limits and an in-memory view of the revocation journal, and does not support multiple replicas sharing the database.

```sh
npm ci --prefix apps/accounts --workspaces=false
npm test --prefix apps/accounts --workspaces=false
node apps/accounts/src/main.mjs
```

The package has its own lockfile for standalone/container installation. The repository also includes it as a workspace. No transpilation is required. See the repository account-service deployment guide and `ops/accounts` configuration for TLS, DNS, SMTP, frontend build variables, and deployment steps.

| Environment variable            | Default / requirement                                                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `OSP_ACCOUNTS_HOST`             | `127.0.0.1`; set `0.0.0.0` inside a container with a loopback-only published host port                            |
| `OSP_ACCOUNTS_PORT`             | `8791`                                                                                                            |
| `OSP_ACCOUNTS_WEB_ORIGIN`       | `https://opensocial.online`; one exact allowed browser origin                                                     |
| `OSP_ACCOUNTS_PUBLIC_ORIGIN`    | `https://accounts.opensocial.online`; binds wallet approval messages                                              |
| `OSP_ACCOUNTS_DATA_DIR`         | `./data/accounts`; persistent private directory                                                                   |
| `OSP_ACCOUNTS_MASTER_KEY`       | Required 32 random bytes encoded as 64 hex characters; store outside source control                               |
| `OSP_ACCOUNTS_GOOGLE_CLIENT_ID` | Optional Google Web OAuth client ID; no client secret is used by GSI ID-token login                               |
| `OSP_ACCOUNTS_SMTP_URL`         | Optional `smtps://user:password@host:465`, or `smtp://...:587` requiring STARTTLS; percent-encode URL credentials |
| `OSP_ACCOUNTS_MAIL_FROM`        | Required with SMTP for email functionality; use a verified sending domain                                         |
| `OSP_ACCOUNTS_TRUST_PROXY`      | `1` only behind a controlled reverse proxy that supplies the actual client address                                |
| `OSP_ACCOUNTS_INSECURE_LOCAL`   | `true` enables development HTTP cookies **only when both configured origins are loopback HTTP**                   |

The SMTP connection requires TLS with valid certificates; URL query parameters cannot weaken TLS settings. Missing SMTP/from disables email signup, link, login and reset rather than pretending a confirmation was sent. Google login remains available if configured. `/healthz` reports process readiness; it is not an end-to-end Google/SMTP health check. Live provider credentials were not exercised by the automated suite.

## API contract

All account routes start with `/api/accounts`. Every POST requires `Content-Type: application/json`, the configured exact `Origin`, and a JSON object no larger than 32 KiB. Frontend fetches use `credentials: 'include'`. CORS allows only the configured origin. Production cookies are host-only `__Host-osp_session` / `__Host-osp_google`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`. Frontend and account service must use same-site HTTPS origins for these cookies; unrelated domains need a different deployment arrangement.

Errors are `{error: string, code: string}` with appropriate HTTP status. Responses containing recovery material use `Cache-Control: no-store`; do not put request/response bodies, cookies, credentials, mail tokens, seed data, or email URLs in proxy/access analytics. Google nonce cookies expire after five minutes, email tokens after thirty minutes, wallet challenges after five minutes, and hosted sessions after seven days.

`identity` is `{version:1, seed:<64 hex characters>, keyVersion:<positive integer>, account:<Koinos address>}`. A successful login/verification returns `{identity, account, links}` and creates a session. `links` contains `{id,provider:'email'|'google',email}`. Fresh identities start at key version 1. Linking a newer recovery export increases the stored key version; older exports never downgrade it. The signed `/sync` endpoint supports saving later key-version changes.

| Method and route     | Request                                       | Result                                                                                                                               |
| -------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| GET `/config`        | —                                             | `{enabled:true,googleClientId,emailEnabled,custody:'hosted-encrypted'}`                                                              |
| GET `/session`       | Session cookie                                | Login result, or 401                                                                                                                 |
| POST `/email/signup` | `{email,password}`                            | Generic confirmation response; creates no wallet before email verification                                                           |
| POST `/email/verify` | `{token,password}`                            | Login result; **password must match the one chosen when requesting this confirmation**                                               |
| POST `/email/login`  | `{email,password}`                            | Login result                                                                                                                         |
| POST `/email/forgot` | `{email}`                                     | Same generic response whether an eligible account exists or not                                                                      |
| POST `/email/reset`  | `{token,password}`                            | Login result with new password; invalidates all prior sessions and pending account tokens                                            |
| POST `/google/nonce` | `{}`                                          | `{nonce}` plus five-minute flow cookie; pass nonce to Google Identity Services                                                       |
| POST `/google`       | `{credential,create?:boolean}`                | Verifies GSI ID token and nonce, then login result; `create:false` refuses unlinked Google accounts                                  |
| POST `/challenge`    | `{account,action,payload}`                    | `{id,message,expiresAt}`                                                                                                             |
| POST `/email/link`   | `{email,password,identity,proof}`             | Generic confirmation response; link activated only after email/password confirmation                                                 |
| POST `/google/link`  | `{credential,identity,proof}`                 | Login result after Google verification and wallet proof                                                                              |
| POST `/links`        | `{account,proof}`                             | `{account,links,discoverable}`                                                                                                       |
| POST `/unlink`       | `{account,identityId,backupConfirmed?,proof}` | `{ok:true,links,hostedAccessRemoved}`; `identityId:'all'` removes all links atomically; final unlink requires `backupConfirmed:true` |
| POST `/discovery`    | `{account,enabled,proof}`                     | `{ok:true,discoverable}`                                                                                                             |
| POST `/lookup`       | `{account,email,proof}`                       | `{address:<address or null>}`                                                                                                        |
| POST `/sync`         | `{identity,proof}`                            | `{ok:true}`                                                                                                                          |
| POST `/logout`       | `{}` and session cookie                       | Revokes all hosted sessions for the signed-in account and clears this cookie                                                         |

Email confirmation links are `${WEB_ORIGIN}/account-access?action=verify-email&token=...`. Reset links use `action=reset-password`. The confirmation page requires the initiating password to prevent a recipient accidentally activating an attacker-created account whose password the attacker knows. The frontend removes tokens from the URL immediately; email links must not load third-party analytics that receive URL parameters.

For signed operations, request a challenge with `payload` equal to the **entire target body except `proof`**. Action names are `link-email`, `link-google`, `links`, `unlink`, `discovery`, `lookup`, or `sync`. Sign the exact returned UTF-8 `message` using the SDK session signer's `signMessage(message)`. Encode the resulting compact signature as base64url, and add `proof:{id,signature}` to the target request. The server binds the fresh one-use challenge to its public origin, account, action, sorted-key canonical JSON payload hash, nonce and expiry. The caller cannot substitute a seed, email, or unlink target after signing. Challenges expire on server restart, including database restoration.

Google subject IDs identify Google logins. Existing email and Google accounts are **never silently merged** by an email match; users must unlock their existing recovery identity and use the explicit linking action. Duplicate links to a different wallet are rejected. A saved local wallet should use `create:false` on Google unlock so it cannot accidentally create a second wallet. Linking or removing a Google login requires wallet ownership, so Google access is not needed to unlink a lost Google account.

Recipient lookup requires a fresh wallet signature, exact normalized email, and the recipient's opt-in; it offers no public listing, fuzzy search, unclaimed-email holding account, or automatic token sending. Normalization trims and lowercases; Gmail dots/plus aliases are not rewritten. Only independently confirmed email links, Gmail addresses, or authoritative Google Workspace email claims are eligible. Google's `email_verified` claim alone is insufficient to make a third-party address a discoverable recipient. Confirm the returned address in the existing transfer UI before signing the on-chain transfer.

## Persistence and restore

The data directory contains SQLite (`accounts.sqlite` plus WAL/SHM), `master-check`, `keys/<random UUID>.key`, and `revocations.jsonl`. Account identity ciphertext has a random per-account AES-256-GCM data key; pending email links containing a seed have independent per-token data keys. Those envelope keys are AES-GCM-wrapped with the master key and use distinct authenticated domains. Consumed, expired, failed-delivery or unlinked pending-seed keys are erased. Creation, erasure and revocation journal appends are fsynced. SQLite uses WAL, full synchronous writes, foreign keys and secure deletion. Passwords use salted scrypt (`N=32768,r=8,p=1`, 32-byte output).

**Never restore `revocations.jsonl` backwards alongside a database backup.** Keep its latest durable copy independently of database snapshots, preserve it through redeploys, and fail closed if it is missing or damaged during a restore. On startup the service enforces the latest revoked login IDs, vault IDs, used token IDs and session epochs, and physically removes restored revoked records/key files. A stale DB plus stale envelope backup therefore cannot re-enable an erased account through the service when the latest journal is preserved. Password resets replace and tombstone the old login ID so a database rollback cannot restore the superseded password. Database restoration can lose newer links; affected users can restore their independent recovery file and link again.

Back up a consistent SQLite snapshot and the matching envelope keys/master key only under an explicit retention/erasure policy. Retaining wrapped-key backups preserves outside-service recovery capability for their holder. Deleting the master key loses access to every hosted identity; rotating it requires an explicit audited rewrap procedure and is not implemented by replacing the environment value. `master-check` refuses startup with a mismatched key. Do not prune the journal casually, run two service processes against this directory, or copy a live `.sqlite` file without its committed WAL state. Restore drill tests should verify that previously unlinked identities and consumed tokens still fail.

Rate limits include 120 requests/minute/IP, 30 auth requests/minute/IP, three mail attempts/15 minutes/address, ten password-login attempts/15 minutes/address, and twenty recipient lookups/minute/signing wallet. At most four expensive password operations run concurrently; the in-memory rate-key table has a fixed size ceiling. Use reverse-proxy limits as additional protection, especially across process restarts, and keep the published service port inaccessible except through that proxy. The SQLite store and journal require disk-capacity monitoring and a single-service restore runbook.

## Validation

`npm test --prefix apps/accounts --workspaces=false` exercises local HTTP requests, SQLite and real signing, seed encryption, scrypt and cookie handling. Only Google verification and SMTP delivery are injected. Tests cover same-seed cross-device restore, verified signup, pre-hijack prevention, duplicate Google linking, invalid/expired/tampered/replayed proofs, nonce races, concurrent confirmation, unlink during password hashing, login during reset, last/partial unlink, pending-seed key destruction, email privacy, opt-in lookup, rate limits and stale database/key restoration. Production Google certificate fetches, real GSI browser behavior and real SMTP delivery require a staging smoke test with deployed credentials before enabling sign-in for users.
