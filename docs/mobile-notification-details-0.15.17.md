# Open Social 0.15.17 — detailed phone notifications

Phone alerts describe friend requests, accepted requests, replies, appreciation (including the OSAT amount), private sharing, space changes and account security events. Public inline profile names are used when available; otherwise the summary says “Someone.” Post bodies, private comments, key packages and encrypted chat text are never copied into the push payload.

Tapping an alert uses the same destination rules as its in-app card: the actual reply, post, music track/comment section, friend request, profile, spaces or device settings. Chat alerts identify the group and channel and open that exact conversation. Direct chat alerts say that a private message arrived. The worker navigates an existing app window or opens one when the app is closed. Closed/stale windows cannot swallow a tap. Browser and operating-system rules determine whether the installed app window or a browser tab is used.

Events retain individual notification tags and durable queue entries. Chat bursts coalesce within the same channel; activity alerts and other conversations remain separate. The activity bridge pages new events without skipping them, establishes a baseline for new subscriptions, and works with older cursor-only indexers during rollout. Existing queued notifications migrate on startup. Existing push keys and subscriptions are retained.

## Website

Upload the contents of `OpenSocial-Mainnet-Notification-Details-0.15.17.zip` to the existing mainnet website root, including `sw.js` and `release.json`. This package preserves every app asset from the 0.15.16 Media Inner Border release, including the unified KAI changes. Keep existing hashed assets for open sessions. Reopen the app and accept **Update app → Update and reload**, or close all its windows and reopen it so the new service worker can activate.

## Server

The website and backend must both be updated. On **osp-harbinger**, run:

```bash
sudo git clone --branch codex/mobile-notification-details --single-branch \
  https://github.com/therexdev/Open-Social-Protocol.git /opt/osp-notification-details-20261206
cd /opt/osp-notification-details-20261206
sudo bash ops/chat/update-mobile-chats.sh
```

The existing updater stages the build, backs up application files/configuration, preserves push keys, installs the chat and indexer updates, and prints a rollback command. It leaves the live databases in place. It requires the existing chat discovery service with shared sponsorship and `groupAdmissionSupport: 1`.

After installation, `/healthz` on port 8792 should report `notificationDetailsVersion: 1`, `pushAvailable: true` and `activityPushConfigured: true`. The authenticated activity bridge also reports `notificationDetailsVersion: 1`. Enabling notifications again is unnecessary if they already work.

## Validation

Automated checks cover event wording/targets, event paging, account isolation, retry persistence, expired subscriptions, migration of old queued alerts, independent conversations/activity, and a new event arriving while an older one is being sent. Worker checks cover open/closed app taps, stale windows, preserved query strings and anchors, preview isolation, malformed/external links and account switches. Build and TypeScript checks cover the SDK, indexer, chat service and web app.

The hosting package is derived from the saved 0.15.16 build using `scripts/package-mobile-notifications.py`. Only `sw.js` and `release.json` change; every other file is checked byte for byte against that build. This avoids rebuilding the website from older source and losing later UI updates.

Live VPS deployment and receipt/tap behavior on a physical phone still require verification after installation. From another account, send a reply, appreciation, friend request and message while the recipient app is closed. Confirm the description and destination of each alert, then repeat while the app is open.
