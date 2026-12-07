# Open Social 0.16.4 — Share chat messages to the feed

Hold a sent chat message, or open its three-dot action menu, and choose **Post** (the accessible name and tooltip are **Post to Open Social**). The regular post composer opens with the selected message's text and supported photos, video or audio. It remains editable and is published only when the user selects Post in the composer.

The last paragraph reads `Posted in XYZ Chat.` A public, discoverable group with join links enabled and an existing invitation also includes `Join the Conversation: URL`. Channel names are included for named channels and groups with multiple channels. The invitation opens the relevant channel after joining. Private groups, direct conversations, restricted channels and groups without a confirmed invitation include attribution only.

Sharing uses the existing invitation and never creates or rotates it. Members can read existing invitations for their public groups; creating, rotating and revoking invitations remains owner-only. Pending access changes suppress invitations. The frontend falls back to attribution without a link if an older or unavailable chat service cannot supply one.

The handoff stores message text and decrypted media only in memory, under a random account-scoped ID that expires after ten minutes. The browser URL contains only that ID. A fresh post upload handles the copied media; chat attachment keys and private file references are not copied into the post. Deleted, empty or unsent messages cannot be shared. Unsupported file types and failed downloads remain in the chat with an error instead of silently dropping attachments.

## Website upload

Upload the entire contents of `OpenSocial-Mainnet-Chat-Sharing-0.16.4.zip` to the main site root, including `.htaccess`, `index.html`, `assets`, `sw.js`, `release.json`, icons and licenses. Keep older hashed assets for already-open tabs. Reload and accept the app update; the version should be 0.16.4.

The release preserves the shipped 0.16.3 media editor, all 22 theme palettes and the chat background edge fix. Hosting rules, icons, manifest, privacy page, preview handler and licenses match 0.16.3 byte-for-byte.

## One-time chat VPS update

Run the generated `releases/0.16.4/install-chat-sharing.sh` as root on the existing chat VPS. It contains the compiled discovery module and verifies its SHA-256 before installation. It checks the runtime import before replacing `/opt/osp-chat/apps/chat/dist/discovery.js`, saves the previous module and a rollback command under `/var/backups/osp`, restarts `osp-chat`, and verifies health. A failed restart restores the previous module automatically. Re-running an already installed update exits without restarting.

This code update uses the existing chat runtime, database and group contract. Database migrations and contract transactions are not required. The frontend can be uploaded independently, but ordinary members need the VPS update for public invitation attribution.

To reproduce the artifacts, build packages/proto and packages/sdk, build apps/chat, build apps/web with `VITE_OSP_NETWORK=mainnet`, then run `python3 scripts/package-chat-sharing.py OUTPUT_DIRECTORY`.

## Validation

- 70 focused web tests cover sharing, composer behavior, uploads, message actions and theme preservation.
- 13 chat server tests cover public invitation access, owner-only controls, private groups, removed members and existing chat delivery/admission behavior.
- Nine Chromium checks exercise the actual message menu and ComposerPage on desktop and 320/390-pixel phone layouts, press-and-hold, editable content, explicit publishing, media, missing/private/restricted invitations and classic themes.
- Mainnet TypeScript build and production distribution smoke checks pass. The compiled server module imports with the existing dependencies, and the generated installer passes shell syntax validation.

Browser checks use isolated fixture identities and transports, without live messages or transactions. The installer still needs to be run on the operator's VPS.
