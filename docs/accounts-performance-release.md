# Open Social 0.8.1 — accounts and loading improvements

This release adds optional Google/email access to the existing Open Social wallet and reduces feed/startup work. It is built from the exact supplied 0.8.0 media-layout source, preserving full-width natural images/video, KAI card toggling, slide actions and the other recent UI changes.

## Included

- Google signup/login and verified email/password signup/login/reset.
- The same Open Social identity seed and wallet on each device; this does not substitute an Aurvania or Use Koinos wallet.
- Existing recovery-file wallets can link providers, download/check their independent backup, replace providers, or unlink every provider.
- Last-provider removal deletes active hosted recovery data and pending seed keys, revokes sessions, and keeps recovery/local-passphrase access. A durable deletion journal prevents supported database restores from reactivating removed links.
- Optional exact-email recipient lookup for verified, opted-in accounts, plus wallet addresses and @nicknames. Transfers show the resolved wallet before signing; unknown emails do not receive funds or create escrow.
- Smaller initial JavaScript and service-worker install, deferred rich editor, shared content/chain reads, persistent verified media-byte caching, prioritized/cancellable photo loads, and signed/encrypted previews for new photo uploads. Opening a photo retrieves its larger version.
- Existing five-post pagination and reaction queues remain. Server changes improve deferred hydration, People lookup, conditional media delivery and response timing visibility.

The website remains a static web app on Hostinger. A separate Node account service runs on the VPS at `accounts.opensocial.online`. Existing indexer/sponsor services receive the included optimization update. No contract deployment or database reindex is required.

## Files and deployment order

1. `OpenSocial-Accounts-Performance-Source.tar.gz`: complete source, including new service, tests, Docker/nginx examples and documentation. Extract on the VPS; never upload it to the public website directory.
2. `OpenSocial-Accounts-Performance-Deploy.md`: exact setup, backup, update, validation and rollback commands. Add the accounts DNS name, HTTPS, Google Web client ID, SMTP sender/credentials and a generated master key on the server.
3. `OpenSocial-Accounts-Performance-0.8.1-Frontend.zip`: production mainnet website. Upload its contents after the backend works. Upload hashed assets first, then root files, with `sw.js` and `index.html` last. Keep old hashed assets temporarily for already-open tabs.

The website build uses `VITE_OSP_NETWORK=mainnet` and `VITE_OSP_ACCOUNTS_URL=https://accounts.opensocial.online`. Google credentials, SMTP credentials, and encryption secrets are configured only on the backend. If the service is unavailable, recovery-file/local access remains available.

## Measured artifact sizes

These compare the supplied baseline with this final production build using the same gzip measurement. They measure download bytes, not a guaranteed page-load time.

| Measurement | Supplied baseline | This release | Reduction |
| --- | ---: | ---: | ---: |
| Initial JavaScript, gzip | 658,446 bytes | 503,685 bytes | 23.5% |
| Required service-worker install | 4,766,228 bytes | 2,152,566 bytes | 54.8% |

Older photos without a signed preview still load their original bytes on a cold visit. They benefit from verified caching and shared reads. Large private videos retain the existing integrity/decryption requirements. Actual production latency should be checked after deployment using the same device/network and the new timing headers.

## Validation

- Full SDK suite: 171 passed.
- Full indexer suite: 101 passed; full sponsor suite: 125 passed.
- Full web regression run: 757 passed, 2 intentionally skipped. Final account UI/vault checks additionally passed, including navigation cancellation and password-confirmed email verification.
- Accounts service integration/security suite: 23 passed, using real local HTTP, SQLite, signing, encryption and password hashing; Google verification and mail delivery are injected.
- Real Chromium checks cover signup/confirmation, same-wallet cross-browser login, password reset, recovery-file linking, unlink-all, local unlock after reload, replacement-email linking, lookup opt-in/out, responsive layout and native IndexedDB persistence. No uncaught browser errors were observed.
- Production mainnet website and extension builds, TypeScript checks, packaged-dist smoke checks and deployment-command syntax checks passed.

This package has not been deployed to the live VPS/site. Live Google sign-in, real SMTP delivery, on-chain registration and Docker/nginx execution must be checked with the deployment configuration; no production credentials or transactions were used here.

## Recovery boundary

While linked, the running account service can decrypt the hosted identity after authentication. This is the hosted recovery model used for this implementation; database encryption does not make it zero-knowledge custody. Independent recovery files still work without the service or email. Unlinking erases active hosted access but cannot invalidate keys already copied elsewhere or retained outside the supported deletion/backup process. Private messaging history and device ratchet keys are not reconstructed by an identity recovery file.
