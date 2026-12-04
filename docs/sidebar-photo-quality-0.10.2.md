# OpenSocial 0.10.2 — sidebar and photo quality

This frontend release includes 0.10.1 and adds the following improvements:

- **Members** replaces “Members & Credits” in navigation and page headings. Membership and credit controls remain available on that page.
- The arrow beside the desktop logo collapses navigation to an 80-pixel icon bar and expands it again. The choice is saved on the device and follows changes in other open tabs. Icon links retain tooltips, accessible names and unread badges. Mobile navigation keeps its existing layout.
- Feed photos automatically replace their small preview with the verified full image when they enter the viewport. The preview stays visible until the full image has decoded. Offscreen previews still prefetch; full images use the existing bounded download queue and cache. Failed originals leave the preview usable, and opening the image reuses downloaded bytes. Private images are hidden and their displayed URLs revoked when the account locks.
- New hosted photo uploads support up to 4096 pixels on the longest side and an 8 MiB encoded image, starting at JPEG quality 94. Smaller sources are not enlarged. Resizing uses high-quality smoothing, strips metadata, and respects the smaller limits of legacy upload destinations.

Previously, the feed kept showing a thumbnail capped near 32 KB even when a more detailed image had been stored. Existing posts can now display that better stored image automatically. Detail already lost when an older image was uploaded cannot be recovered; those images need to be uploaded again to benefit from the new encoding settings.

## Upload

Extract **OpenSocial-0.10.2-Sidebar-Photo-Quality.zip** into the website root, including `.htaccess`, `sw.js`, `release.json`, and `assets`. Retain existing hashed assets during rollout so already-open tabs can finish loading. Reopen the app or accept its update prompt; the version should show **0.10.2**.

These changes require only the frontend upload, with no server, database or contract update. If the earlier 0.10.0 server updates for phone notifications, link previews and image editing have not been installed yet, follow [the 0.10.0 deployment instructions](mobile-chats-image-editing-0.10.0.md), using this newer frontend archive.

## Validation

- Focused tests cover image upgrades, waiting for decoding, failed originals, private-account locking, lightbox continuity, cache and queue behavior, upload encoding and byte limits, settings persistence, composer/profile upload paths, and application navigation.
- The mainnet production build runs TypeScript and shipped-app smoke checks, including the Members label, saved sidebar toggle, appearance settings, endpoint configuration and online sign-in.
- A Chromium harness exercises the actual sidebar, encoder and media loader at desktop and mobile widths: saved collapse state, offscreen loading, preview retention, automatic full-image upgrade, cached lightbox opening and no horizontal overflow.
- A 3200 × 2200 synthetic detail image retained its dimensions in the full upload. Its 640 × 440 preview was 25,605 bytes; the detailed image was 1,348,301 bytes. At an 800 × 550 display size, measured pixel error dropped from 154.35 for the preview to 7.34 for the full image. These are fixture results, not a guarantee for every image.

Build with `VITE_OSP_NETWORK=mainnet npm run build -w apps/web`. The browser fixture and runner are `apps/web/validation/sidebar-photos.tsx` and `apps/web/validation/run-sidebar-photos.mjs`.
