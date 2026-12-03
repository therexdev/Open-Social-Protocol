# X account login 0.8.5

X joins Google and email as an optional way to open the same Open Social wallet
on another device. New users can create an account through X. Existing users
unlock their current account, open Linked accounts, and link X to that wallet.
Recovery exports and provider-independent unlinking continue to work.

This release includes the frontend performance and interaction fixes from 0.8.4.
X requires an accounts-service update and its own OAuth credentials before the
frontend displays the X button. Google and email keep their existing settings.

## Configure the X app

1. Open the [X Developer Console](https://console.x.com/) and create or select the
   Open Social app.
2. Enable OAuth 2.0 user authentication. Choose **Web App**, a confidential client.
3. Set the website URL to `https://opensocial.online`.
4. Register this exact callback URL, without a trailing slash:

   ```text
   https://accounts.opensocial.online/api/accounts/x/callback
   ```

5. Obtain the OAuth 2.0 **Client ID** and **Client Secret**. The app-only bearer
   token and older OAuth 1.0 API key pair are different credentials.
6. Ensure the app has access to `GET /2/users/me` and sufficient API credits.
   The application requests `tweet.read users.read`, the scopes listed for that
   endpoint. It does not request posting, direct-message, or offline access.
   If the portal requires legal/contact URLs, use Open Social's published pages
   and support contact.

X currently uses usage-based API pricing; identity lookup consumes API reads.
Check the current rates and spending controls in the console. Daily deduplication
can affect billing, so the published per-resource rate is not a guaranteed
per-login price.

Official references:

- [OAuth 2.0 and confidential clients](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)
- [User access token exchange](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token)
- [Endpoint scope mapping](https://docs.x.com/fundamentals/authentication/guides/v2-authentication-mapping)
- [Authenticated user lookup](https://docs.x.com/x-api/users/get-my-user)
- [API pricing](https://docs.x.com/x-api/getting-started/pricing)

## Update the existing VPS

Use the pinned source archive linked in the release reply, extracted into
`/opt/osp-x-login-0.8.5`. Keep `/opt/osp-accounts-performance` available. The update
uses the existing Compose project `osp-accounts`, named volume
`osp-accounts_accounts-data`, and `/etc/osp/accounts.env`.

Edit the existing secret file:

```sh
sudoedit /etc/osp/accounts.env
```

Add these two entries with your actual OAuth 2.0 values. Single quotes preserve
literal characters in Docker Compose env files. Do not paste the secret in chat,
put it in the website, or commit it to source control.

```dotenv
OSP_ACCOUNTS_X_CLIENT_ID='YOUR_X_OAUTH2_CLIENT_ID'
OSP_ACCOUNTS_X_CLIENT_SECRET='YOUR_X_OAUTH2_CLIENT_SECRET'
```

Keep every existing setting, especially `OSP_ACCOUNTS_MASTER_KEY`, Google's client
ID, the SMTP URL, and mail sender. Do not replace this file with the example or
generate a new master key.

From the new source directory, install the callback-specific proxy settings and
run the accounts-only updater:

```sh
cd /opt/osp-x-login-0.8.5
sudo python3 ops/accounts/configure-x-proxy.py
sudo bash ops/accounts/update-with-backup.sh
```

The proxy helper preserves the existing HTTPS configuration and prevents nginx
access logs from recording callback authorization codes. The updater checks the
existing volume, preserves the current image, builds before stopping the service,
then briefly stops accounts to back up its full data directory and secret file.
It starts the new service on the same data volume and checks health. Keep the
printed backup path and rollback command. Backups contain sensitive recovery
material and must stay private.

Check the public configuration:

```sh
curl --fail --silent --show-error --max-time 15 --write-out '\n' \
  https://accounts.opensocial.online/healthz
curl --fail --silent --show-error --max-time 15 --write-out '\n' \
  https://accounts.opensocial.online/api/accounts/config
```

The config should include `"xEnabled":true` alongside the existing Google client
ID and email setting. It never returns X's client secret. If X remains disabled,
check that both new values are present and that the updated container was recreated.
No DNS change, new hostname, certificate replacement, indexer update, sponsor
update, or contract deployment is required.

## Upload the frontend

Extract `OpenSocial-X-Login-0.8.5-Frontend.zip` and upload its contents into the
existing `public_html`, including `.htaccess`. Upload `assets/` first and
`index.html`/`sw.js` last. Keep older hashed assets temporarily for open tabs.
Refresh or accept the app update; do not clear wallet/site storage.

## Verify with your X account

- Unlock an existing Open Social account and note its wallet address. In Linked
  accounts, accept hosted recovery and choose **Continue with X**. Allow the X sign-in tab
  if your browser blocks it.
- Complete X authorization, then return to Open Social. The linked X username
  should appear and the wallet address should stay unchanged.
- On another device, choose **Continue with X** and verify the same wallet opens.
- Export and check the recovery file. Unlink X and confirm the other linked login
  still works. Recovery-file access remains available after unlinking every login.
- Test new-account creation with an X account that is not already linked. A saved
  local wallet is never silently replaced by creating another wallet.
- Denying or cancelling X authorization should show an actionable message and
  leave the current wallet unchanged.

Local automated tests use mocked X responses. Live authorization cannot be
completed until your X app and server credentials are configured.

Release checks passed: 876 web tests (2 skipped), 42 accounts-service tests,
11 deployment-helper tests, frontend TypeScript/build/distribution smoke checks,
and 18 Chromium scenarios using the real local accounts service and vault with
simulated X responses. Browser scenarios cover cross-device wallet equality,
linking, recovery export, unlinking, blocked popups, mobile layout, and cancellation
while provider verification is still running. No real X account or live wallet
transaction was used in these tests.

## Identity and recovery behavior

The X account's stable numeric ID identifies the login. Its mutable username is
only a label in Linked accounts. X login does not create an email transfer alias
or enable transfers to an X username. Existing Open Social addresses, registered
handles, and opted-in verified email aliases continue to work.

X uses the same hosted encrypted recovery model as Google: Open Social's service
can restore the wallet after provider authentication. An exported recovery file
remains independent of X. Unlinking X removes its login mapping and invalidates
sessions and pending account flows. Removing the final provider also erases the
hosted vault and its per-vault key; keep the latest revocation journal with backups.

OAuth state, PKCE, browser-bound HttpOnly cookies, short expiration, one-use
completion, and wallet-signed link approval protect the flow. X access tokens
are used on the server for identity verification and are not retained for API
features or returned to the browser. Sign-in works without relying on a popup's
opener relationship, which X or browser isolation policies can remove.

## Roll back code without undoing unlinking

Use the rollback command printed by the updater. It restores the previous image
against the current account data and current environment. Do not restore an old
database or revocation journal merely to roll back application code: that can
resurrect revoked access. Keep the new additive metadata table if present; older
versions ignore it. Restore the previous frontend ZIP if needed.
