# OpenSocial 0.10.3 — remove Earlier chats

The website now uses only the current Chats experience. The “Earlier chats” link is gone from the inbox footer, the desktop rail no longer falls back to old conversations, and the retired messaging page and its background service are no longer imported or started by the website. The footer still reads “Private conversations.”

Existing `/messages` URLs continue to redirect to Chats. `/messages/legacy`, `/chats/legacy`, and their nested paths now redirect directly to `/chats`, retaining query parameters. Apache/LiteSpeed uses HTTP 301 through `.htaccess`; client routing also handles bookmarks on hosts without those rewrite rules. Other `/messages/...` redirects retain their existing behavior.

This is a website-only retirement. Shared legacy source remains available to the separately built browser extension and protocol test tools; it is not included by the website entry point. Current chat storage, permissions, encryption and group channels are unchanged.

## Upload

Extract **OpenSocial-0.10.3-Current-Chats-Only.zip** into the website root, including `.htaccess`, `sw.js`, `release.json`, and `assets`. Keep older hashed assets during rollout for already-open tabs. Reopen the app or accept its update prompt; the version should show **0.10.3**.

This archive includes the collapsible sidebar and photo-quality improvements from 0.10.2. No additional server, database or contract update is required for this change.

For nginx, place `rewrite ^/(messages|chats)/legacy(/.*)?$ /chats permanent;` before the existing `/messages` redirect and SPA fallback. On Apache/LiteSpeed, the included `.htaccess` contains both rules.

## Validation

- Application route tests open current Chats from five retired URL forms and preserve query/hash context; the old footer link is absent.
- Existing application, desktop rail and current chat tests remain applicable.
- The mainnet production build runs TypeScript and shipped-app smoke checks, including the packaged permanent redirect rule.
- Chromium chat validation exercises direct messages, encrypted attachments, groups, channel ordering, reload and mobile layouts using the current chat service.

Build with `VITE_OSP_NETWORK=mainnet npm run build -w apps/web`.
