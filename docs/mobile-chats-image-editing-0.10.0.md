# OpenSocial 0.10.0 — mobile feedback, Chats and image editing

This release adds stronger hold/slide haptics to post and chat action bubbles, a Mobile settings section, optional phone push notifications, Chats navigation with permanent legacy redirects, Share on X, dismissible link cards in new posts/chats, tighter feed spacing, and FLUX image sizes/reference editing.

## Deploy the OpenSocial services

Run on **osp-harbinger**. The existing chat service must already support the discovery upgrade (`groupAdmissionSupport: 1`) and use the shared sponsor. This is a code/configuration update; it does not deploy a contract or change Mana funding.

```bash
sudo git clone --branch codex/mobile-chats-image-editing --single-branch \
  https://github.com/therexdev/Open-Social-Protocol.git /opt/osp-mobile-chats-20261204
cd /opt/osp-mobile-chats-20261204
sudo bash ops/chat/update-mobile-chats.sh
```

The updater builds while services remain available, installs the new runtime dependencies, configures persistent VAPID keys and an authenticated indexer-to-chat activity connection, and briefly restarts the indexer/chat services. It backs up the existing application, dependencies and environment files. Its printed rollback command restores these files without restoring or overwriting live databases. The sponsor container remains running. Notification keys are generated only if absent; retain them for future deployments.

Expected chat health at `http://127.0.0.1:8792/healthz`: `phonePushVersion: 1`, `pushAvailable: true`, `activityPushConfigured: true`. The updater also checks the authenticated activity bridge. Link previews are served by the existing indexer at `/v1/link-preview` and `/v1/link-preview/image`. Server outbound HTTPS must reach browser push services and public linked pages.

## Deploy the KAI image service

Run on **koinos-scheduler**, after the RPC recovery release `dc07b12e878e078e8f3bd4846679f4d926457d65` is active:

```bash
sudo git clone --branch codex/mobile-chats-image-editing --single-branch \
  https://github.com/therexdev/kai.git /opt/kai-image-editing-20261204
cd /opt/kai-image-editing-20261204
sudo npm ci
sudo node deploy/koin-mainnet/update-image-editing.js
```

The updater checks the active release before changing the service, drains jobs, preserves payment data, and runs billing/recovery probes. If it reports a different active base, stop and identify that installed release; do not bypass its checks. Health and OpenSocial capabilities should report `imageEditingVersion: 1`. The 100 daily free credits and free → membership → purchased order are retained.

## Upload the frontend

Extract **OpenSocial-0.10.0-Mobile-Chats-Image-Editing.zip** into the existing website root. Include **.htaccess**, **sw.js**, **release.json**, and the complete **assets** folder. Retain existing hashed assets during rollout so already-open tabs still work, and do not overwrite any site-specific credential/configuration files. The supplied archive contains only the built static release and the existing public post-preview script.

On Apache/LiteSpeed, `.htaccess` returns HTTP 301 for `/messages`, `/messages/legacy` and other `/messages/...` paths, preserving suffixes and query strings. The client also redirects old bookmarks. Hosts that do not read `.htaccess` need the equivalent redirect in their web-server configuration. On nginx: `rewrite ^/messages(/.*)?$ /chats$1 permanent;` before the SPA fallback.

After uploading, reopen the app or accept its update prompt. Version **0.10.0** should be visible. To verify the redirect: `curl -I 'https://opensocial.online/messages?group=test'` should show `301` with a `/chats?group=test` destination. Clear an upstream CDN cache if it serves the previous `.htaccess`/shell response.

## Use and verify

- **Settings → Mobile:** Off/Light/Medium/Strong touch feedback (Strong by default). Hold a post or chat message, slide across the actions, and lift to choose. Browsers control pulse duration; iPhone browsers currently do not expose vibration.
- **Phone notifications:** switch on and accept the browser permission. On iPhone/iPad, use the Home Screen installed app on iOS/iPadOS 16.4+. Test a chat message or social notification from another account with the app closed. Turning off unsubscribes this device. Muted chats do not trigger message push. Notification text is generic; private message text is not included.
- **Links:** the first HTTP(S) link gets an Open Graph/Twitter card while composing. Close it with X, or attach media to hide it. The metadata travels with the posted/encrypted content; older content is not silently fetched. Dismissal survives draft reopening.
- **Share:** Share on X opens X’s composer with an OpenSocial link. Posting remains the user’s choice.
- **KAI → Create image:** choose square, portrait, landscape or widescreen sizes, up to 3072×2048 / 2048×3072 where available. Upload one PNG/JPEG/WebP reference, or open an image in Create/Saved images and choose **Edit with AI**. An edit creates a new saved image and retains the original.

The displayed price updates with size/reference: 1024×1024 is 17.5 credits, 2048×2048 is 21.25, and 3072×2048 is 23.75. A reference adds 1.25 credits. References are normalized locally to PNG, stripped of metadata, and fit within 1024×1024 and a bounded request size. Successful outputs must match the requested dimensions before charging. Interrupted requests keep their original options and recover without a second generation charge.

Validation includes production builds; 998 passing frontend tests (2 skipped); 193 baseline SDK tests plus the link-card encryption test; indexer/chat tests; all 286 KAI release probes; and Chromium image/link/settings checks at mobile and desktop widths. Physical phone vibration, real push delivery and a paid live provider generation still require the production checks above. This package does not itself deploy either server.
