# Accounts and loading-performance release

This release keeps the website on Hostinger and adds one small account service to
the existing VPS. Deploy the service before uploading the new website. The source
archive contains the backend changes; uploading only the website ZIP cannot enable
Google or email sign-in. These are deployment instructions, not a record of a live
deployment.

## Topology and trust

| Public address | Host | Purpose |
| --- | --- | --- |
| `https://opensocial.online` | Existing Hostinger site | Website and recovery-file login |
| `https://accounts.opensocial.online` | VPS nginx → `127.0.0.1:8791` | New Google/email sign-in and encrypted hosted recovery |
| `https://api.opensocial.online` | Existing VPS nginx → `127.0.0.1:8789` | Indexer, including faster public feed hydration |
| `https://sponsor.opensocial.online` | Existing VPS nginx → `127.0.0.1:8790` | Existing sponsorship and content service |
| Existing media hostname | Existing R2 setup | Media delivery |

The website is already a web app. It can remain a static build; the new persistent
service runs separately. Both website and accounts hostname use HTTPS under
`opensocial.online`. They are different origins but the same site. The client sends
requests with credentials; the service permits exactly `OSP_ACCOUNTS_WEB_ORIGIN`
and sets a host-only, HttpOnly, Secure, SameSite=Lax cookie. Do not replace this with
wildcard CORS or put a general PHP forwarding proxy on Hostinger. Redirect `www`
to the apex hostname so the website uses the configured origin consistently.

Google/email access is **hosted recovery**: the service can decrypt the recovery
identity after successful authentication. The operator and anyone who obtains the
service's recovery secrets are therefore trusted with wallet access. Password
reset or Google recovery can restore that access. This is not a zero-knowledge or
noncustodial Google wallet. An exported recovery file remains independent of email.

Unlinking removes the selected identity mapping, revokes affected sessions, and
removes email lookup for that identity. Removing the last linked identity also
deletes the hosted vault and its per-vault encryption key. Recovery-file access
still works. Pending email-link recovery data has its own encryption key, which is
also deleted on unlink, use, expiry cleanup or failed mail delivery. Deletion
cannot revoke a wallet seed already copied by another person
or retained in an old backup. Keep the deletion journal and backup-retention policy
described below; moving assets to a new wallet is necessary if an old signing key
may have been copied.

## 1. Prepare the source and preserve the current release

Use a Linux VPS with Docker Engine/Compose v2, nginx, certbot and OpenSSL. The new
container uses Node 22; a separate host Node installation is unnecessary. Existing
mainnet services must already use the supplied `ops/mainnet/compose.yml`, project
`osp-mainnet`, and `/etc/osp/mainnet-{indexer,sponsor}.env`. If your live paths or
project names differ, use their actual values rather than creating empty replacement
volumes.

Copy `OpenSocial-Accounts-Performance-Source.tar.gz` to the VPS. The archive should
extract with `package.json`, `apps/` and `ops/` directly inside the destination:

```sh
sudo install -d /opt/osp-accounts-performance
sudo tar -xzf OpenSocial-Accounts-Performance-Source.tar.gz -C /opt/osp-accounts-performance
cd /opt/osp-accounts-performance
test -f package.json
test -f ops/accounts/compose.yml
sudo docker compose version
sudo docker compose -p osp-mainnet -f /opt/osp-mainnet/ops/mainnet/compose.yml ps
```

Keep `/opt/osp-mainnet` (or your actual prior source directory), the previous website
ZIP, and the current nginx configuration for rollback. No GitHub push or pull is
required. Do not replace the existing mainnet environment files with examples.
Never use `docker compose down -v` for this update.

Tag the current backend image before rebuilding it:

```sh
sudo docker image tag osp-mainnet-services:local osp-mainnet-services:before-accounts
```

For a consistent pre-update database backup, briefly stop both services, copy their
entire data directories, then start them again. This includes SQLite WAL files.
The commands below assume the previous source is `/opt/osp-mainnet`:

```sh
osp_backup_dir="/var/backups/osp/pre-accounts-$(date -u +%Y%m%dT%H%M%SZ)"
sudo install -d -m 700 "$osp_backup_dir"
sudo docker compose -p osp-mainnet -f /opt/osp-mainnet/ops/mainnet/compose.yml stop indexer sponsor
sudo docker cp "$(sudo docker compose -p osp-mainnet -f /opt/osp-mainnet/ops/mainnet/compose.yml ps -aq indexer)":/app/data "$osp_backup_dir/indexer"
sudo docker cp "$(sudo docker compose -p osp-mainnet -f /opt/osp-mainnet/ops/mainnet/compose.yml ps -aq sponsor)":/app/data "$osp_backup_dir/sponsor"
sudo docker compose -p osp-mainnet -f /opt/osp-mainnet/ops/mainnet/compose.yml start indexer sponsor
```

If either copy fails, restart the services with the last command, resolve the
failure and repeat the backup before updating. Protect this backup like the source
databases. Do not copy only a live `.sqlite` file while its service is writing.

## 2. Configure Google and outbound email

In [Google Auth Platform](https://console.cloud.google.com/auth/clients), select or
create a **Web application** client. Configure the OpenSocial app name, support
contact and applicable consent-screen settings. Set **Authorized JavaScript
origins** to exactly:

```text
https://opensocial.online
```

The implementation uses a Google Identity Services JavaScript callback and sends
the resulting ID token to the account service with a server-issued nonce. It does
not use an OAuth redirect callback, so this flow needs no Authorized redirect URI
and no Google client secret. Put the Web client **ID** in
`OSP_ACCOUNTS_GOOGLE_CLIENT_ID`. A client ID is public; the service's master key and
SMTP credentials are not. See Google's [setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
and [callback flow guide](https://developers.google.com/identity/gsi/web/guides/integrate).

Google accounts with a third-party email can sign in, but that email becomes a
transfer alias only after independent email confirmation. Gmail and Google
Workspace addresses can use Google's current email ownership verification. All
email aliases still require the user's discovery opt-in.

Use a separate Google client and account database for staging. When Google limits
your app to test users, add the accounts used for validation; configure its
production audience before offering general sign-in. If you enforce CSP, allow
the account origin in `connect-src` and Google's documented GIS script/frame/connect
URLs. Do not self-host Google's GIS library. If popup communication is blocked by
COOP, use `Cross-Origin-Opener-Policy: same-origin-allow-popups` on the website.

Configure a transactional SMTP service with an authenticated sender for
`opensocial.online`. Set its required SPF/DKIM records and verify that test mail
arrives. Use `smtps://USER:PASSWORD@HOST:465`, or SMTP on port 587 with STARTTLS (the
service requires TLS). Percent-encode special characters in the URL's username and
password. Set `OSP_ACCOUNTS_MAIL_FROM` to the verified sender. A personal Gmail
password is not the Google sign-in configuration; do not use it as a substitute
for SMTP credentials. SMTP URL query parameters are ignored; TLS verification is
enforced by the service. Transport settings follow the
[Nodemailer SMTP documentation](https://nodemailer.com/smtp).

## 3. Create the accounts secret file and start the service

On the VPS, create the secret file once:

```sh
cd /opt/osp-accounts-performance
sudo install -d -m 700 /etc/osp
sudo install -m 600 ops/accounts/accounts.env.example /etc/osp/accounts.env
sudoedit /etc/osp/accounts.env
```

Replace the master-key placeholder with a locally generated 64-character hex key
from `openssl rand -hex 32`. Fill in Google client ID, SMTP URL and sender. Store a
secure offline copy of the master key; never put it in the frontend, source archive,
chat, or web root. **Do not regenerate it on upgrades.** Losing or changing it can
make existing hosted wallets unreadable. Never rerun the `install` command over a
configured secret file on subsequent upgrades.

Required production values are:

```dotenv
OSP_ACCOUNTS_WEB_ORIGIN=https://opensocial.online
OSP_ACCOUNTS_PUBLIC_ORIGIN=https://accounts.opensocial.online
OSP_ACCOUNTS_TRUST_PROXY=1
```

Compose sets `OSP_ACCOUNTS_HOST=0.0.0.0`, port `8791` and data directory `/app/data`
**inside the container**. Its published port is bound only to `127.0.0.1:8791` on
the VPS. nginx is the trusted public entry point. Do not enable
`OSP_ACCOUNTS_INSECURE_LOCAL` on the VPS.

```sh
sudo docker compose -p osp-accounts -f ops/accounts/compose.yml build accounts
sudo docker compose -p osp-accounts -f ops/accounts/compose.yml up -d
sudo docker compose -p osp-accounts -f ops/accounts/compose.yml ps
sudo docker compose -p osp-accounts -f ops/accounts/compose.yml logs --tail=80 accounts
curl --fail --silent --show-error http://127.0.0.1:8791/healthz
```

The separate `osp-accounts_accounts-data` named volume holds the database, vault
keys and deletion journal. The container's root filesystem is read-only; its data
volume is writable. A healthy HTTP process is not proof that SMTP delivery or live
Google sign-in works; test both before the frontend rollout.

## 4. Enable HTTPS for the account hostname

Create a DNS A record for `accounts.opensocial.online` pointing to the VPS. Add an
AAAA record only if the VPS and nginx also serve that IPv6 address. Allow inbound
HTTP/HTTPS; do not expose port 8791 publicly.

Install the **new accounts server block only**. Keep the existing api/sponsor HTTPS
sites unchanged. On a standard Ubuntu nginx layout, for the first installation:

```sh
cd /opt/osp-accounts-performance
sudo install -m 644 ops/accounts/nginx.conf /etc/nginx/sites-available/osp-accounts
sudo ln -s /etc/nginx/sites-available/osp-accounts /etc/nginx/sites-enabled/osp-accounts
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d accounts.opensocial.online
sudo nginx -t
curl --fail --silent --show-error https://accounts.opensocial.online/healthz
curl --fail --silent --show-error https://accounts.opensocial.online/api/accounts/config
```

After certbot adds TLS, retain that generated nginx configuration on later app
upgrades. Do not overwrite it with the HTTP bootstrap sample. If a CDN is in front
of this hostname, disable caching for **all** account paths, preserve cookies and
request bodies, and do not enable challenges that interrupt API fetches.

Check the CORS response from the configured website origin:

```sh
curl --include --request OPTIONS https://accounts.opensocial.online/api/accounts/email/login \
  --header 'Origin: https://opensocial.online' \
  --header 'Access-Control-Request-Method: POST' \
  --header 'Access-Control-Request-Headers: content-type'
```

It must allow the exact website origin and credentials. Repeat with an unrelated
origin and confirm it is not granted access. Browser developer tools should show
the account cookie as HttpOnly, Secure and SameSite=Lax with no parent-domain
`Domain` attribute. Account responses must not be cached by nginx or the service
worker.

## 5. Update the existing indexer and sponsor

This uses the existing project and data volumes. No contract deployment or fresh
chain indexing is required for the performance changes in this release.

```sh
cd /opt/osp-accounts-performance
sudo docker compose -p osp-mainnet -f ops/mainnet/compose.yml build indexer
sudo docker compose -p osp-mainnet -f ops/mainnet/compose.yml up -d indexer sponsor
sudo docker compose -p osp-mainnet -f ops/mainnet/compose.yml logs --tail=80 indexer sponsor
curl --fail --silent --show-error http://127.0.0.1:8789/v1/status
curl --fail --silent --show-error http://127.0.0.1:8790/healthz
```

Confirm the indexer is healthy, on the expected mainnet chain and caught up. Keep
the existing sponsor credentials, media bucket, content URLs, contracts and nginx
upload limits. The account service does not replace the sponsor or indexer.

No new performance environment settings or schema migrations are needed. The
indexer advertises `features.deferredContent: 1` and supports deferred hydration on
feed, account-post, reply, collection and address-profile lists. Mutable API JSON
is explicitly `no-store`. Immutable music bytes retain long caching and now support
ETag/conditional requests and `If-Range`; the service also reuses a bounded cache
of verified social-preview JPEGs. Permission checks still apply on each request.
`Server-Timing` on indexer/sponsor responses helps separate server work from browser
and media-network time. Preserve these headers through nginx/CDN, and preserve R2
cache/CORS/range headers. Do not override mutable API responses with a blanket CDN
cache rule.

## 6. Upload the website to Hostinger

The supplied frontend build must use:

```dotenv
VITE_OSP_NETWORK=mainnet
VITE_OSP_ACCOUNTS_URL=https://accounts.opensocial.online
```

These are **build-time** settings, not values to paste into `index.html`.

From frontend 0.9.2, a mainnet build also defaults to the existing
`https://accounts.opensocial.online/api/accounts` service if the account URL is
missing or blank. An explicit HTTPS URL overrides that default. Self-hosted
same-origin account services can set `VITE_OSP_ACCOUNTS_URL=/api/accounts`.
The production build smoke test opens the sign-in screen and checks the actual
configuration-request destination and provider options.

For a custom build from this source on Node 22.13 or newer:

```sh
npm ci
VITE_OSP_NETWORK=mainnet VITE_OSP_ACCOUNTS_URL=https://accounts.opensocial.online \
  node scripts/build.mjs packages/proto packages/sdk apps/extension apps/web
node scripts/package-browser-plugin.mjs
```

Upload the *contents* of the built website ZIP (or `apps/web/dist`) to the existing
Hostinger `public_html`. Keep PHP 8.1+ enabled for the existing social previews.

1. Back up the current `public_html` files, including `.htaccess`.
2. Upload new hashed `assets/` files and other supporting directories first. Keep
   old hashed assets temporarily so tabs opened before the update still work.
3. Upload supporting root files, then `sw.js` and `index.html` last.
4. Purge Hostinger/CDN caches for HTML and service-worker files. In an installed PWA,
   accept the app's update action and reopen it.
5. Verify that the Network panel requests `https://accounts.opensocial.online/api/accounts/config`.

Do not upload the source archive, environment files, database, or account-service
directory to `public_html`. Google sign-in is a website feature; the existing
extension download and recovery flow remain separate.

## 7. Validate before inviting users

Use new test wallets with no valuable assets and a separate staging service first.
Staging needs its own database volume, master key, port, Google client and exact
HTTPS origins (for example `staging.opensocial.online` plus
`accounts-staging.opensocial.online`). Build the staging website with its account
URL and configure its service with that exact website origin. Do not point staging
at production account storage.

Record the wallet address at each step:

| Test | Expected result |
| --- | --- |
| Create with Google, then sign in on another device | Identical wallet address and identity |
| Create with email, verify mail, then use another device | Confirmation requires the password chosen during signup; identical wallet after login |
| Download recovery, sign out, recover without email | Identical wallet and access |
| Import an existing recovery file, then link Google/email | Existing wallet stays unchanged; no replacement wallet |
| Attempt to link an already-used identity to a different wallet | Explicit refusal; no silent account merge |
| Wrong password, reused/expired token, rejected Google nonce | Request fails without changing the active wallet |
| Reset email password | New password works; previous password and revoked sessions fail |
| Unlink one provider while another remains | Unlinked provider stops working; remaining login still works |
| Unlink the final provider after exporting recovery | Hosted login/session no longer works; recovery file does |
| Email recipient lookup before opt-in, after opt-in, after unlink | Available only for an eligible opted-in verified link |
| Transfer by email | UI resolves and displays the actual wallet before confirmation |

Test feed loading on a cold cache and a repeat visit, including long posts, images,
video, polls, comments, private content and an older pre-update post. Check that
scrolling does not eagerly download every video and opening the composer still
loads the rich editor. Compare browser Network timings and request counts on the
same device/network; no universal load-time improvement percentage is guaranteed.
Check mobile taps, account switching, failed requests and the installed PWA update.

## 8. Backups, deletion and restore

Account recovery needs the entire data directory: `accounts.sqlite` (and any WAL
files from a stopped snapshot), `keys/`, `master-check`, and the latest
`revocations.jsonl`, together with the correct master key. A database-only backup cannot restore hosted
wallets. Keep encrypted, access-controlled backups outside the web root; keep the
master key separately. Restrict access to `/etc/osp/accounts.env` and to backups.

For a consistent snapshot, stop only the account service, copy its full data
directory, and restart it:

```sh
cd /opt/osp-accounts-performance
osp_accounts_backup="/var/backups/osp/accounts-$(date -u +%Y%m%dT%H%M%SZ)"
sudo install -d -m 700 "$osp_accounts_backup"
sudo docker compose -p osp-accounts -f ops/accounts/compose.yml stop accounts
sudo docker cp "$(sudo docker compose -p osp-accounts -f ops/accounts/compose.yml ps -aq accounts)":/app/data "$osp_accounts_backup/data"
sudo docker compose -p osp-accounts -f ops/accounts/compose.yml start accounts
```

If copying fails, restart the service and resolve the backup failure. Encrypt the
snapshot with your established backup tooling before moving it off the VPS. Keep
an independently updated copy of the append-only revocation journal; snapshot
retention alone is not enough to preserve deletions made after a snapshot.

**Never restore an older deletion journal over a newer one.** Before any restore,
stop the service, preserve the newest journal and current state, and replay the
newest journal against the restored database/key directory using the service's
startup reconciliation. It deletes restored revoked rows and vault-key files and
rejects invalidated sessions. Rehearse this on an isolated copy and confirm a
previously unlinked test account cannot return. Do not restore a snapshot publicly
if the current journal has been lost; resolve the deletion history first.

Startup reconciliation cleans the restored live store; it does not erase old key
files from offline snapshots. Remove revoked vault-key files from managed backups
as part of the restore/retention procedure.

The deletion journal prevents accidental reactivation during a supported restore;
it cannot make old offline key copies cryptographically disappear. Apply unlink
deletions to retained key backups and expire snapshots according to a documented
retention policy. Tell users that active service deletion and backup expiry are
different events. Never log passwords, recovery identities, JWTs or verification
tokens. Do not add account payloads to reverse-proxy access logging or analytics.

## 9. Rollback

Keep all current account data and the newest deletion journal during rollback.
Do not replace them with a pre-unlink snapshot. Restore the previous frontend files
using the same assets-first upload order, then purge HTML/service-worker caches.
Existing recovery files remain usable even when hosted sign-in is unavailable.

To return the indexer/sponsor code to the saved image without changing volumes:

```sh
sudo docker image tag osp-mainnet-services:before-accounts osp-mainnet-services:local
sudo docker compose -p osp-mainnet -f /opt/osp-mainnet/ops/mainnet/compose.yml up -d --no-build --force-recreate indexer sponsor
```

For the first account-service release, rollback means taking hosted login offline
while preserving its volume and secrets:

```sh
cd /opt/osp-accounts-performance
sudo docker compose -p osp-accounts -f ops/accounts/compose.yml stop accounts
```

Before later accounts upgrades, tag `osp-accounts:local` as a previous-version image
and retain the matching source. Restore application code only after checking its
database compatibility. Never delete the accounts volume as an application rollback.
