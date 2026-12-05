# OpenSocial 0.12.0 — Prism Glass and Liquid Glass themes

Settings → Appearance & gestures now contains **Themes** in place of Color. Two preview tiles offer Prism Glass (faceted rims with restrained spectral highlights) and Liquid Glass (rounded lens rims). All eleven existing color choices, including White and Black, remain available. Existing installations keep their selected color; Green remains the default.

Both glass themes apply translucent mint surfaces, brighter optical-style rims and deeper soft shadows to cards, navigation, settings, chat and KAI. A layered mint/teal background glides gently during page or nested scrolling and follows a mouse slightly on devices with a fine pointer. The visual refraction is approximated with CSS highlights and bevels; content and media remain sharp. Cards and their interaction targets stay in place. Prism outlines do not clip menus, cards or attachments.

Choices still use the existing `appearanceColor` device preference, restore in the document head before React mounts and follow existing cross-tab synchronization. No preference migration or account connection is required. Motion listeners and animation frames exist only while a glass theme is selected; they stop when movement settles, when the page is hidden or when the user switches themes. System reduced-motion settings disable movement immediately. Reduced transparency and browsers without backdrop filtering get readable solid-surface fallbacks. The background uses CSS only and adds no image download or new dependency.

## Frontend installation

Upload the contents of **OpenSocial-0.12.0-Glass-Themes.zip** to the existing frontend root, including `.htaccess`, `sw.js`, `release.json` and the complete `assets` folder. Retain older hashed assets for open tabs. Reopen OpenSocial and accept its app update, then select a theme in Settings → Appearance & gestures → Themes.

This is a frontend-only follow-up to `codex/install-alerts-compact-chats` (0.11.1) and includes its preceding changes. There is no additional server, database or contract update for themes.

Source branch: `codex/refractive-glass-themes`.

## Validation

Focused tests cover all thirteen choices, preservation of an existing color, persistence and cross-tab changes, pre-paint material restoration, leaving glass for a normal color or dark mode, mounting and removing the decorative backdrop, captured nested scrolling, fine-pointer input, idle frame settlement, hidden tabs, reduced-motion changes and listener cleanup. The production build includes TypeScript and the shipped-app smoke checks.

The separate preview browser could not reach this workspace's local server, so visual browser and physical-phone rendering were not verified in this environment. After upload, check both themes on the feed and settings at desktop and mobile widths; open the mobile menu and comment sheet, and verify that scrolling and theme changes remain comfortable. Optical CSS rendering varies by browser.
