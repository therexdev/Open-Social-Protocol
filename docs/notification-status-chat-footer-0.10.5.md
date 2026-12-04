# OpenSocial 0.10.5 — notification status and Chats footer

**Check again** refreshes the server and browser subscription status. It does not request notification permission, subscribe, unsubscribe, or change the account's push registration. Previously it appeared after every status message, including successful Turn on and Turn off actions. It now appears only after a failed check or action, with a short explanation of what it does.

A successful check reports whether this account and browser are connected. If the phone has granted notification permission but the subscription is not connected to the account, the status explains that Turn on completes the connection. A failed check retains the last known On/Off state. Returning to the app and network reconnection still refresh status without changing the subscription.

The remaining footer at the bottom of the Chats list has been removed completely, including its lock icon, text, separator and reserved spacing. The retired messaging link remains absent, and old messaging URLs continue redirecting to current Chats.

## Install

Upload **OpenSocial-0.10.5-Notifications-Chats.zip** into the existing website root, including `.htaccess`, `sw.js`, `release.json`, and the full `assets` folder. Retain older hashed assets for open tabs. Reopen the app and accept its update prompt so it loads version **0.10.5**.

This is a website update. No additional server or contract update is required when notifications already connect successfully.

## Validation

Regression tests cover permission versus active subscription, retaining On after returning to the app, showing Check again only after failure, and read-only retry behavior. Application route tests verify the footer and old messaging links are absent, including when opening retired URLs. The mainnet production build includes TypeScript and shipped-app smoke checks. Physical phone delivery relies on the existing server setup and the phone's permissions.
