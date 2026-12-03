# Responsive actions 0.8.4

This frontend update addresses missed love/comment taps, registration fields
being erased by background checks, repeated profile lookup, and unclear action
confirmation. It preserves the feed/media improvements from 0.8.3.

## Interaction fixes

- A cancelled post gesture could suppress the next independent button click.
  Suppression now applies only to the post-body click associated with the gesture.
  Hold, slide, and release still selects an action once.
- Opening comments immediately shows a cancellable loading dialog while its code
  loads. Cancelling prevents the conversation from appearing late.
- Background registration checks retain the settled account state, so the
  registration form stays mounted and keeps typed names and handles. Stale
  responses and late submissions cannot replace a different account's state.
- Address-to-handle navigation carries a short-lived, one-use verification token
  scoped to the protocol client. This removes a duplicate registry lookup and
  the second “Finding profile” screen. Direct handle links are still verified.
  Canonical redirects wait while the user edits their profile.

## Action progress and confirmation

Actions report preparation, account-queue waiting, network submission, and block
confirmation separately. Reactions and poll answers show progress beside their
controls. An uncertain result stays pending with its transaction ID; a read-only
“Check status” action checks the existing transaction without broadcasting it
again. Canonical block receipts, including rejection status and events, replace
the earlier broadcast receipt before an action is marked confirmed. OSAT
transfers retain their existing wallet reconciliation.

Poll choices remain selected while submission is pending. Confirmed votes stay
confirmed even when a following totals refresh is slow or fails. Synchronous
guards prevent duplicate submissions before React updates the button state.

Nonce, resource-balance, and transaction-confirmation reads take priority over
queued feed reads. The three-read concurrency limit, minimum request spacing,
endpoint cooldowns, ordered writes, and no-replay rules remain in force. This
reduces avoidable client waiting; it does not shorten blockchain block times.
“Confirmed” means canonical block inclusion, not irreversible finality.

## Deploy

Upload the contents of `OpenSocial-Responsive-Actions-0.8.4-Frontend.zip` into the
existing `public_html`, keeping its folder structure and including `.htaccess`.
Upload `assets/` first and `sw.js`/`index.html` last. Keep older hashed assets
temporarily for visitors with open tabs. Refresh normally or accept the app
update. Do not clear wallet/site storage.

No Docker rebuild, server command, contract deployment, email-setting change,
or account migration is needed for this release.

## Validation

Chromium checks use real components with synthetic services and accounts, with
external network blocked. The old sources reproduce the missed first taps,
registration reset, duplicate profile lookup, and lost editing state. Updated
sources pass native touch scrolling, hold-slide-release, cold comment loading
and cancellation, registration retries, and profile navigation checks without
browser JavaScript errors. Unit suites cover submission stages, uncertain
outcomes, status checks, reverts, stale account/network callbacks, and read
priority. No live wallet transaction is used for these checks.

The broad web suite passed 852 tests (2 skipped); the SDK suite passed 186.
Final transaction-focused tests passed 49 web tests after the SDK rebuild.
Web TypeScript, SDK production compilation, frontend build, and distribution
smoke checks passed. Chromium interaction checks passed 16/16. The separate SDK
test-typecheck still reports two pre-existing casts in `nicknames.test.ts`.

Ordinary reaction and poll pending state is local to the mounted control; its
duplicate lock does not persist across navigation. Pending toasts retain the
public transaction ID. The durable wallet queue for tipped reactions is unchanged.
