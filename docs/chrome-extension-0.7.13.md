# Open Social Chrome / Brave beta 0.7.13

## Update an existing installation

1. Extract the ZIP into the same permanent folder used for your existing extension,
   replacing its files. `manifest.json` must be at that folder's top level.
2. Open `brave://extensions` in Brave or `chrome://extensions` in Chrome. Enable
   Developer mode if needed, then click Reload on the Open Social extension card.
   Keep the existing extension installed so its local account and messages stay available.
3. Refresh your Facebook and X tabs and reopen Open Social.

## Reconnect a connection that will not unlock

1. Unlock your full Open Social account in the extension panel as usual.
2. Open More → Browser connections → Reconnect existing account.
3. Choose and repeat a new browser connection passphrase, then click Reconnect
   this account. Your unlocked full account must match the connected account.
4. Click Authorize this browser using the new connection passphrase. The default
   keeps only restricted device and reading keys in the site connection afterwards.

The account passphrase and the browser connection passphrase can be different.
Reconnecting does not require the old connection passphrase. It preserves your
full account, messages, posts, settings and unfinished cross-posts. The previous
device authorization remains valid until it expires or you revoke it from
Account & settings → Devices. Reconnecting itself sends no blockchain transaction;
authorization happens only when you choose Authorize this browser.

If the full account is locked, unlock it first. If its identity is missing, restore
the matching identity backup in the panel, then return to Browser connections.
Do not create another account to recover your existing one.

## Changes

- Includes the current mainnet OSAT appreciation update and its verified deployed
  contract configuration (based on `a7bb6bb`).
- Clarifies which passphrase unlocks Browser connections and offers recovery when
  the saved connection cannot be opened.
- Validates account ownership and encryption-key version before replacing a
  connection. Invalid input or a failed storage write leaves the old vault intact.
- Recovery is available only to trusted extension pages, never Facebook/X scripts
  or embedded feed cards.

This build targets Koinos mainnet. No website, VPS or contract update is needed.
