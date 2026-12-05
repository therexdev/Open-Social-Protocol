# OpenSocial 0.11.1 — installation, desktop alerts and compact chats

## Included changes

- A dismissible mobile install suggestion appears after three seconds on suitable browsing screens. Android uses the native installation prompt when the browser supplies it, with menu instructions as a fallback. iPhone gets Safari Share → Add to Home Screen steps, including Open as Web App where offered. Installed apps, open chats, video scrolling, writing and account recovery are excluded. Dismissal lasts seven days; installation remains available from the menu.
- Signed-in desktop users get an on-brand invitation to enable notifications. The browser permission request runs only after clicking Enable notifications, then the existing Web Push service connects the current browser to the current account. Already enabled or blocked browsers are not prompted again. Settings → Notifications & mobile contains the device controls.
- The tab title shows the combined unread activity and chat count, independently of desktop notification permission. It follows route and public-post title changes, caps at 99+, and clears as items are read or the account locks. Hidden tabs check activity every 30 seconds; a push event wakes the counter immediately when browser execution permits. Background browser suspension can delay updates until the tab wakes.
- Chat selection rows and headers are shorter. The conversation name and preferred Koinos handle/address sit beside the search and three-dot menu. Handles are verified against the signed profile preference and mainnet registry; an unavailable lookup falls back to the account address. Group information and profile actions remain accessible.
- Activity contains only its notification cards, without the Activity introduction, Recent activity heading, announcement carousel or View post buttons. The entire card is a keyboard-accessible link. Friend requests open the Requests tab and highlight the requester; acceptances open the profile; replies open the comment itself; reactions, appreciation, music and security alerts open their corresponding post or section.

## Install

Upload the contents of **OpenSocial-0.11.1-Install-Alerts-Compact-Chats.zip** to the existing frontend root, including `.htaccess`, `sw.js`, `release.json` and the complete `assets` folder. Keep older hashed assets for open tabs, then reopen OpenSocial and accept the app update.

This update is frontend-only and adds no contract or database migration. Desktop Web Push uses the same configured chat/push backend as phone notifications. If that backend has not yet been updated or its keys are missing, device settings will explain that it is unavailable. The Public/Private editing feature from 0.11.0 still depends on its previously supplied Publications/indexer upgrade.

Source branch: `codex/install-alerts-compact-chats`, based on the released Activity/post privacy branch.

## Verification

Checks cover the Android install event, iPhone Home Screen instructions, permission requested in a click, declined/blocked notification behavior, subscription registration and failure cleanup, account-scoped push wakeups, hidden-tab unread counts, route-title preservation, card destinations, the Requests tab, verified chat handles and late lookup cancellation. The production build includes TypeScript and shipped-app smoke checks. Browser review uses the actual components with synthetic data and simulated permission/install responses; native Android/iPhone installation and OS delivery need a device check after upload.
