# Live chat experience — 0.9.4

Adding a member previously paused every channel until the group transaction became irreversible. Existing conversations now continue during a signed membership or settings update. New access becomes available after confirmation; revoked access is denied immediately.

## Conversation UI

- Compact bubbles place timestamps and delivery icons alongside the text. Consecutive messages from the same author within five minutes share a sender heading and avatar.
- Reactions and message actions use the existing branded floating discs, rendered through a portal. Opening them does not add height to a message or change the conversation's scroll position.
- The picker supports the actions button, keyboard, right-click, and touch hold/slide/release. The complete picker fits a 320px viewport.
- Existing-group administrative status appears in the owner's group information panel. It does not replace or disable the conversation. Initial group setup still has a setup state.

## Delivery and access

The service retains the last confirmed configuration and the exact signed pending intent. During the transition, access is the intersection of both configurations for each permission and channel. Existing members retain their original history boundary. Added members cannot receive ciphertext, claim keys or read history before their access is confirmed; their history starts at that grant.

Clients verify the signed transition against the existing chain authority, or against the exact command hash and resulting chain state if the transaction has been included while the relay waits for finality. An expired restriction is not silently undone. Unknown external permission changes still fail closed.

Delivery version 2 derives encryption epochs from the actual channel device audience. Renaming a group or changing another channel no longer rotates every sender key. Removing or adding a receiving device changes the affected epoch. The server accepts legacy version 1 events only when their exact recipient set remains current. Deploy the new frontend and backend together for uninterrupted delivery across chain confirmation.

No message, reaction or attachment action is added to the blockchain. The existing Mana sponsor still pays for group administration. No contract or database migration is required.

Group snapshots bypass HTTP caches and appear before room processing completes. Slow room requests are isolated. Prekey HTTP requests happen outside the device's encrypted storage lock, allowing drafts, incoming messages and group status to update during key exchange.

## Updating the existing VPS

Prerequisites: the 0.9.3 shared-sponsor setup is running; chat is installed in `/opt/osp-chat` with Node at `/opt/osp-chat-runtime/bin/node`. Run the pinned release checkout's installer:

```bash
sudo bash ops/chat/update-live-membership.sh
curl --fail https://sponsor.opensocial.online/api/chat/v1/health
```

The installer builds while chat runs, backs up both chat and SDK code, installs both together, and restarts only `osp-chat`. Expect a brief reconnect during this one-time restart. It verifies `liveGroupUpdates: 1`, `deliveryVersion: 2` and `funding: "shared-sponsor"`; failed checks restore the saved code. It prints a rollback command. Database files, encryption keys, R2 configuration, sponsor/indexer/accounts services, nginx and contracts are retained.

Then replace the website files with the contents of the frontend ZIP, keeping `index.html` at the existing website root. Preserve host configuration and unrelated files. Refresh once to load 0.9.4. No manual refresh should be needed for ordinary incoming chat updates.

## Validation

- SDK tests exercise signed transitions before and after inclusion, rejected forged/domain-mismatched intents, premature access, immediate revocation, encryption rotation, and legacy behavior.
- Service integration tests deliberately delay ledger completion while existing members send messages, react, read and type. They verify new-member history boundaries, unaffected-channel continuity, stale-audience rejection, and continued chat during administrative retries.
- Frontend tests exercise storage availability during delayed prekey requests, slow-room isolation, fresh status preservation, no-store requests, compact author runs, and floating action controls. Existing post gesture tests remain covered.
- Browser checks at 1440, 390 and 320 pixels verify one-line short messages, all action discs inside the viewport, no message/scroll displacement, reaction selection, and touch hold/slide/lift behavior.
- Production mainnet build includes the existing bundle smoke checks and online sign-in defaults. Tests use synthetic accounts and local fixtures; no mainnet transaction is submitted.
