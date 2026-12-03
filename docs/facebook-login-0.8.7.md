# Facebook login and consistent sign-in buttons — 0.8.7

This release adds Facebook account creation, login on another device, linking to
an existing Open Social wallet, and unlinking. It also gives Google, Facebook, X,
and MetaMask a consistent rounded button layout with recognizable provider icons.
Google keeps its actual Google Identity Services button and supported styling.

Facebook identifies a separate Open Social/Koinos wallet through the existing
hosted encrypted recovery service. Linking requires proof from the currently
unlocked Open Social wallet. Recovery files continue to work independently.
Facebook email addresses are not collected or used as transfer aliases, and
Facebook identities are not automatically merged with Google or email accounts.
The integration does not request Facebook posts, friends, or publishing access.

## Create the Meta app

1. Open https://developers.facebook.com/apps/creation/ and register as a developer
   if needed. Create **Open Social**, with your contact email.
2. Choose **Authenticate and request data from users with Facebook Login**.
   This integration needs the ordinary Facebook Login use case for a website.
3. Add the Website platform with `https://opensocial.online/`. Use
   `opensocial.online` and `accounts.opensocial.online` as the app domains.
4. In the Facebook Login use-case settings, enable Client OAuth Login and Web
   OAuth Login. Keep HTTPS and strict redirect URI matching enabled. Add exactly:
   `https://accounts.opensocial.online/api/accounts/facebook/callback`
5. Configure the deauthorization callback:
   `https://accounts.opensocial.online/api/accounts/facebook/deauthorize`
6. Configure the data deletion request callback:
   `https://accounts.opensocial.online/api/accounts/facebook/data-deletion`
7. Supply your app icon, contact email, published privacy-policy URL, terms URL,
   and the other details requested by the dashboard. Frontend 0.8.9 includes the
   public policy at `https://opensocial.online/privacy/` and deletion instructions
   at `https://opensocial.online/privacy/#data-deletion`. Upload its `privacy/`
   directory with the other frontend files before entering the policy URL.
   Keep the signed deletion callback in step 6 configured. Check that your
   published policy's operator/contact details and actual practices are current.
   The privacy page is a notice, not a Terms of Service page.
8. Keep the permission set to **public_profile**. Email, friend-list, posts, and
   Pages permissions are not needed for this feature.
9. Copy the **App ID** and **App Secret** from the app settings. Enter them only
   on the accounts server as described below. Do not put the secret in the website
   files, browser JavaScript, a chat message, or a source-control commit.

During development, test with people who have an accepted role on your Meta app.
Before allowing ordinary users, select **Increase access** for `public_profile`
and complete the dashboard's review, business/verification, data-handling, and
publishing requirements. Meta's current creation guide says review is required
for users without a role on the app or its associated business. Enabling the
button in Open Social does not itself grant Meta production access.

## Configure the existing accounts server

Download the pinned source archive from the release reply and extract it to
`/opt/osp-facebook-login-0.8.7`. Keep the existing `/etc/osp/accounts.env` file,
master key, database, and volume. Do not replace the environment file with the
example file in the source archive.

Edit the existing environment file:

```sh
sudo nano /etc/osp/accounts.env
```

Add or update only these two entries, using the credentials from your Meta app:

```dotenv
OSP_ACCOUNTS_FACEBOOK_APP_ID=YOUR_APP_ID
OSP_ACCOUNTS_FACEBOOK_APP_SECRET=YOUR_APP_SECRET
```

Keep the file private:

```sh
sudo chmod 600 /etc/osp/accounts.env
```

From `/opt/osp-facebook-login-0.8.7`, run:

```sh
sudo python3 ops/accounts/configure-facebook-proxy.py
sudo bash ops/accounts/update-with-backup.sh
```

The proxy helper adds an exact callback route with query-string logging disabled
while preserving the existing Certbot HTTPS configuration. It checks nginx before
and after the edit, keeps a private backup, and restores the earlier files if
validation or reload fails. Existing X callback protection remains intact.

The accounts updater builds before downtime, preserves the previous image, backs
up the complete stopped accounts data directory, and starts the new image on the
existing `osp-accounts_accounts-data` volume. It prints a code-only rollback
command. It does not update the mainnet indexer, sponsor, or contracts.

Check both endpoints:

```sh
curl --fail --silent --show-error --max-time 15 --write-out '\n' \
  https://accounts.opensocial.online/healthz
curl --fail --silent --show-error --max-time 15 --write-out '\n' \
  https://accounts.opensocial.online/api/accounts/config
```

Look for `"facebookEnabled":true`. Without the app credentials, Facebook stays
disabled and the existing login providers continue working. No new hostname or
certificate is required. The backend uses pinned Graph API v27.0.

## Upload the frontend

Upload the contents of `OpenSocial-Facebook-Login-0.8.7-Frontend.zip` to the current
`public_html`, including `.htaccess`. Upload new `assets/` first, then `index.html`
and `sw.js`. Keep older hashed assets temporarily for people with open tabs.
Refresh normally or accept the app update; do not clear wallet or site storage.

## Check account continuity

1. Unlock an existing Open Social account and record its Koinos wallet address.
2. Open Linked accounts, accept the hosted recovery explanation, and choose
   Continue with Facebook. Complete the Facebook popup and return to the site.
3. Verify that Facebook appears in the linked methods and the Koinos address
   stays unchanged. Use a second browser/device with the same Facebook account
   and confirm that it opens that same wallet.
4. Test creation in an isolated browser using a different, unlinked Facebook
   account. Do not create a new account when you intend to link an existing one.
5. Download and check an Open Social recovery file. Test unlinking Facebook and
   restoring through that file. Other linked providers continue to work.
6. In Facebook's Apps and Websites settings, remove Open Social and submit its
   data deletion request. Verify that the callback returns a confirmation code
   and a working status URL, and Facebook access is removed from Open Social.

The browser must allow the login popup. Open Social polls its own cookie-bound
flow, so the popup does not need to retain an opener or send credentials to the
main window. Declining or cancelling the Facebook flow leaves the current wallet
unchanged. A new flow supersedes an older one.

## Removing Facebook access

The signed deauthorization and data deletion callbacks remove the relevant
Facebook connection and Facebook-derived pending login/profile data. If that was
the final online login method, the existing hosted recovery data and per-vault
key are removed using the same revocation safeguards as manual unlinking.
Save a recovery file or link another login method before removing Facebook.

Removing a Facebook connection does not erase an independently owned Koinos
wallet, copied recovery files, public blockchain records, or independent social
content. The returned deletion status explains what was removed without exposing
an account identifier. Invalid or forged callback signatures cannot unlink an
account. Delayed requests must not remove a newer, explicitly re-established
Facebook connection.

Meta timestamps these callbacks to whole seconds. A connection recorded after
the signed request time is retained and the status explains that newer access
may remain. An ambiguously timed pending login must start again. This avoids
letting a delayed callback remove a newer authorization; users can remove the
current method directly in Linked accounts. Opaque deletion receipts are
available for 90 days and contain no Facebook ID or wallet address.

Use the printed rollback command for a code rollback. Do not restore an older
account database or revocation journal merely to revert the application version;
that could undo later unlinking. Keep your existing master key and current data.

## Validation

- All 101 accounts tests passed, including existing Google, email, X, and
  MetaMask flows and 37 Facebook verification/integration tests.
- All 962 web tests passed, with 2 existing skipped tests.
- The mainnet frontend production build and distribution smoke test passed.
- Chromium passed 21 production-browser checks in 6 isolated contexts, including
  cross-browser access to the same wallet, signed linking, recovery, final
  unlinking, secure cookies, and desktop/mobile button alignment. The actual
  Google Identity Services control rendered in these checks. Facebook responses
  were simulated against the real local accounts service; no live provider login
  or user wallet was used.
- All 18 deployment-helper tests passed, including preservation of existing
  HTTPS/X configuration, backup, and rollback behavior.
- Facebook's real login dialogue still requires testing with your configured
  Meta app and its approved roles/access. Local tests do not grant public access
  or substitute for Meta's review.

## References

- https://developers.facebook.com/documentation/development/create-an-app
- https://developers.facebook.com/documentation/development/create-an-app/facebook-login-use-case
- https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow
- https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/data-deletion-callback
- https://developers.google.com/identity/gsi/web/guides/integrate
- https://developers.google.com/identity/branding-guidelines
