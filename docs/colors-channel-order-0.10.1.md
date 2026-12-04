# OpenSocial 0.10.1 — colors and channel ordering

This frontend update includes all changes from 0.10.0 and adds appearance palettes and shared chat channel ordering.

## Appearance

Open **Settings → Appearance & gestures → Color**. Green remains the default. The other ten choices are Blue, Indigo, Purple, Rose, Coral, Amber, Olive, Slate, White (light mode), and Black (dark mode).

The selection applies immediately across the interface and is saved on that device. Open tabs follow changes automatically. The document restores the selection before the application loads. The palettes use soft tinted surfaces and readable controls; photos, videos, profile pictures, and custom member-tag colors retain their colors.

## Reorder group channels

As the group owner, open **Chat options → Group, members & tags → Channels**. Use the up/down arrows, then choose **Save group**. Cancel discards unsaved changes. Members see the saved order for the channels they can access, including after reopening the app. Channel IDs, names, permissions and history are preserved. Saving keeps the current channel selected when it still exists.

This uses the existing group update path. It requires no new server, database or contract migration.

## Upload

Extract **OpenSocial-0.10.1-Colors-Channel-Order.zip** into the website root, including `.htaccess`, `sw.js`, `release.json`, and `assets`. Retain existing hashed assets during rollout so already-open tabs can finish loading. Reopen the app or accept its update prompt; the version should show **0.10.1**.

These two additions only require the frontend upload. If the 0.10.0 server updates for phone notifications, link previews and image editing have not been installed yet, follow [the 0.10.0 deployment instructions](mobile-chats-image-editing-0.10.0.md); use this newer frontend archive instead of the 0.10.0 archive.

## Validation

- Mainnet production build and shipped-app smoke checks: theme restoration before React, all 11 choices in Settings, restoring Green, endpoint configuration and online sign-in.
- 34 focused frontend tests for preferences, palette contrast, channel ordering and application navigation; TypeScript checks pass.
- 22 Chromium chat/appearance checks with synthetic accounts at desktop and mobile widths, including cross-tab preferences, reordered channels reaching a second member, restricted channels, history, reload and uninterrupted message delivery.
- Four Chromium image-editing, link-card and mobile-settings checks in Black mode; reviewed mobile and desktop screenshots.

Reproduce the build with `VITE_OSP_NETWORK=mainnet npm run build -w apps/web`. Browser harnesses are in `apps/web/validation`; set `OSP_APPEARANCE=black` when running `run-mobile-updates.mjs` to validate dark mode.
