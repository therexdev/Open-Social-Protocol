# OpenSocial 0.15.13 — Navigation, conversations and Mana fallback

The desktop sidebar now fits its contents without scrollbars caused by the decorative glass rim. The expanded and collapsed layouts fit normal laptop heights; only the navigation links scroll when a very short window or enlarged text requires it. The sidebar frame and its bottom controls remain fixed.

Mobile navigation gives the selected-page glass treatment to the current route, including KAI only while on KAI. Buttons light up under a desktop pointer and respond when pressed. Mobile post actions use a short icon animation without a circular background; returning from Comments or KAI does not leave the button lit. Keyboard focus remains visible.

Activity cards, notification popups, the mobile overflow menu and conversation sheet share the themed liquid-glass surfaces and reflections. The overflow menu uses two columns. Comment replies and the reply editor no longer gain an extra card frame from the reflective border stylesheet. Reflection rules have low specificity so the borderless nested surfaces can override them. Dialog rims stay inside their bounds to avoid artificial scrolling.

## Own-Mana fallback

Wallet transfers, OSAT purchases and OSAT redemptions previously replaced the saved payment preference with `sponsor-only`. This bypassed the existing fallback and caused a daily-limit dialog even when own Mana was enabled. Those actions now pass through the selected preference:

- Sponsors first: a definite sponsor refusal can fall back to the signing wallet's Mana.
- Sponsors only: the wallet never pays for the transaction.
- Own account only: the sponsor is skipped.

Wallet review text reflects that preference. Pending transactions remain journaled before broadcast, including the replacement transaction after a definite sponsor refusal. An unknown sponsor outcome stays pending for reconciliation and never triggers a duplicate self-paid transaction. A failed fallback due to unavailable account Mana is reported as account capacity, separately from the free allowance.

## Install

Upload the entire contents of `OpenSocial-Mainnet-Glass-Navigation-0.15.13.zip` into the existing mainnet website root, including `.htaccess`, `index.html`, `sw.js`, `release.json`, `assets` and `licenses`. Retain older hashed assets for tabs that are already open. Reload and accept the app update, then check that the version is 0.15.13.

This is a root-hosting frontend release. No sponsor-server, database or smart-contract update is required.

## Validation

103 focused tests pass, covering wallet submission and recovery, the payment preferences, daily and account limits, comments, activity and glass behavior. Eleven new wallet regression cases use the real submission pipeline with simulated RPC and sponsor responses, including confirmed daily refusals and ambiguous sponsor responses.

The web TypeScript check, mainnet production build and distributed-app smoke check pass. Browser rendering is checked with isolated fixture data and all live writes blocked. These checks cover normal and collapsed sidebars, the eleven appearance palettes, pointer glow, actual touch emulation, current-page navigation, unboxed replies, Comments/KAI back navigation, activity surfaces, narrow layouts and keyboard focus restoration. Physical phones and live wallet transactions are not used for validation.

The existing combined web/extension build has a separate stale `GroupsPage` import in the browser extension. This frontend package is built with `VITE_OSP_NETWORK=mainnet npm run build -w apps/web` after building the protocol and SDK; it does not replace the hosted extension download.
