# Pending wallet payment recovery — 0.17.3

A saved payment with an uncertain submission outcome can block later hearts.
The old status path only looked for the saved transaction ID, even after another
transaction made its account sequence unusable. Reloading kept the encrypted
request and therefore kept the blockage.

Both reported transaction IDs were absent from `api.koinos.io` and
`api.koinosblocks.com` during the investigation on December 9, 2026. The first
was also absent from the pending pool at the time checked. Confirmed control
transactions were returned by both RPCs, and both accounts had later confirmed
activity. This is consistent with replacement, but it is not proof of what
happened to either saved request: its signed nonce is only available in that
browser's encrypted journal. No payment was sent during the investigation.

## Recovery behavior

The wallet and the automatic appreciation queue share a read-only recovery
check. It uses the saved signed request's chain, nonce source and uint64 nonce.
Account history supplies a candidate; it is never accepted as proof on its own.
The candidate must have a different ID and use the exact same chain, account
and nonce. Its full block must contain that transaction and a successful receipt,
and the block must be canonical and at or below the last irreversible height.

Only then can the matching saved request be released. Its status says it was
replaced, not that the recipient received the payment. No saved transaction is
rebroadcast, re-signed or silently repeated. An uncertain tip that was replaced
ends with the recovery notice. Later queued user intents can then proceed.
The wallet refreshes balances and allows a new transfer to be reviewed.

A missing transaction, elapsed time, a higher head nonce, an unavailable history
service, a fork or incomplete receipts cannot release the journal. Optional
history searches are bounded to five pages of 40 entries, coalesced between
status callers and throttled to once per 15 seconds after a search completes.
An older request outside that history window stays unresolved. A newer journal
record is protected by the existing account submission lock and an ID comparison.

This adds `account_history.get_account_history` to the browser transport's
read-only methods so optional history reads receive its normal pacing and read
failover behavior. There are no sponsor, indexer, contract or VPS changes.

## Validation

Regression tests cover exact nonce matching, canonical finality, wrong chains,
forks, reverts, malformed nonces, missing records and receipts, RPC failures,
bounded history pagination, concurrent status checks, protecting a newer journal,
releasing later queued hearts, and never resending the replaced request. Wallet
UI tests verify the recovery notice and that transfer review becomes available
without claiming the recipient was paid.

The full frontend suite passes: 1,282 tests passed and 2 were skipped across
180 passing test files. TypeScript, the mainnet production build, shipped-site
smoke check and project boundary check pass. An additional read-only mainnet
check used a synthetic original ID with a known confirmed transaction's header
and verified the replacement through its canonical irreversible block. It did
not sign, submit or modify a payment journal; the two reported missing requests
still require reconciliation from their respective browser journals.

## Installation

Upload the contents of `OpenSocial-Mainnet-Payment-Recovery-0.17.3.zip` to the
existing website root, including `.htaccess`, `index.html`, `sw.js`,
`release.json` and the assets. Preserve older hashed assets and existing
downloads. Reload the website or reopen the installed PWA. The release endpoint
should report `payment-recovery-0.17.3`.

Open Wallet and use **Check transfer status**, or wait for its automatic check.
The client verifies the request saved in that browser before releasing it. If
proof is unavailable, it retains the request as pending. Do not clear site data
to resolve the queue: the encrypted request is needed to reconcile it safely.

The release includes the 0.17.0 membership service changes, 0.17.1 chat/edit fixes,
and 0.17.2 chat gesture and attachment preview improvements. No VPS update is
required.

To reproduce the upload ZIP:

```bash
VITE_OSP_NETWORK=mainnet node scripts/build.mjs packages/proto packages/sdk apps/web
python3 scripts/package-payment-recovery.py OUTPUT_DIRECTORY
```
