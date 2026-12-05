# OpenSocial 0.15.14 — Compact chats and friend rows

The chat input has balanced, smaller vertical padding. Legacy conversation styles no longer add extra space above the current chat composer. The field still expands for multiple lines, shrinks when cleared, and retains bottom safe-area spacing on phones.

Each existing friend now occupies one compact row, with their avatar, name and address on the left and profile, message and friendship-menu controls on the right. Mobile uses labeled icons with 44-pixel touch targets. Desktop keeps the text labels. Long names truncate within the available space, and the friendship menu opens below the right-hand control without increasing the row height.

## Install

Upload the entire contents of `OpenSocial-Mainnet-Compact-Chats-Friends-0.15.14.zip` to the mainnet site root, including `.htaccess`, `index.html`, `sw.js`, `release.json`, `assets` and `licenses`. Retain older hashed assets for already-open tabs. Reload and accept the app update, then check version 0.15.14.

This release includes the 0.15.13 navigation, liquid-glass and wallet Mana fixes. It requires no server or contract changes.

## Validation

The mainnet TypeScript build and production smoke check pass. Four existing Friends and chat-header tests pass; the two opt-in live-network cases remain skipped. Browser checks use isolated fixture accounts and intercepted requests, with no live messages or transactions.

Responsive checks cover friend rows and their menus at 320–760 pixels, profile and message links, and desktop layout. The mobile composer measures 50 pixels when empty, expands for multiple lines and returns to 50 pixels when cleared. Short viewports remain usable, and no browser exceptions were recorded.
