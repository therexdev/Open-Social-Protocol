# OpenSocial 0.10.4 — phone notification recovery

The live chat service answered `/api/chat/v1/health` successfully but returned HTTP 404 for `/api/chat/v1/push` on December 4, 2026. The notification server update from 0.10.0 has not been installed on that service. Updating only the website cannot enable push delivery.

## Install the server update

Run on **osp-harbinger**:

```bash
sudo git clone --branch codex/fix-phone-notifications --single-branch \
  https://github.com/therexdev/Open-Social-Protocol.git /opt/osp-notifications-20261204
cd /opt/osp-notifications-20261204
sudo bash ops/chat/update-mobile-chats.sh
```

The updater builds while the existing services run, backs up application files and configuration, retains notification keys, configures the activity bridge, and restarts the indexer and chat service. It prints an application rollback command and checks notification availability and the authenticated activity bridge. It retains the live databases and existing sponsor. It requires the discovery service with `groupAdmissionSupport: 1`, which the public health response already advertises. The release check now accepts subsequent releases that contain the required capabilities instead of requiring the exact 0.10.0 release name.

Check locally after completion:

```bash
curl --fail --silent --show-error http://127.0.0.1:8792/healthz
```

Expect `phonePushVersion: 1`, `pushAvailable: true`, and `activityPushConfigured: true`. The public `/api/chat/v1/push` endpoint should now return HTTP 401 without a session instead of HTTP 404. Reopen OpenSocial, unlock the account, and enable **Settings → Mobile → Phone notifications**. Accept the browser permission. Send a chat or activity event from another account while the recipient's app is closed to verify delivery.

## Optional website update

Upload **OpenSocial-0.10.4-Phone-Notifications.zip** into the existing website root, including `.htaccess`, `sw.js`, `release.json`, and `assets`. Keep older hashed assets for already-open tabs. This includes all website changes through 0.10.3.

The updated screen identifies a missing notification server update, offers **Check again**, and rechecks on network recovery, chat reconnection, and returning to the app. A temporary check failure allows another Turn on attempt. Permission is requested only through the user's Turn on click. Older checks cannot overwrite newer results.

Frontend regression tests cover these recovery paths and enabling/disabling subscriptions. Mainnet build verification includes TypeScript and shipped-app smoke checks. Live delivery remains dependent on installing the server update, browser permission, and a real message test on the phone.
