# Claims — Open Social 0.13.0

Games is available in the desktop sidebar and the mobile More menu. Its first tile opens Claims: a swipe deck, a claim composer, My claims, My calls (including right/wrong/pending/invalid filters), and Head-to-head records. Public visitors can read a claim before creating or unlocking an account. Each claim is a public post with its own existing server-rendered social link preview and X share link.

Right means Agree, left means Disagree, and Make a Claim creates an independent, optionally linked prediction with its own dates, source and outcome. A counterclaim never automatically casts a vote on the original. Both competing claims can be false. Head-to-head details distinguish a call on the same claim from a comparison of independent linked claims, and retain the source links for each comparison.

## On-chain records

The new auxiliary `claims` contract stores immutable post and snapshot commitments, author/resolver, parent reference, three deadlines, account ballots, every answer change, counts and outcomes. Text, source wording and evidence remain content-addressed in the existing R2 namespace. Reading a snapshot verifies its hash and checks its dates and parent against ledger state. A missing body does not erase a record.

The existing Publications contract receives one new dependency in unused storage space 100. Creating a forecast through `publish` registers it in Claims in the same transaction and records the author's Agree stance. `answer_poll` updates the native ballot and Claims together. A sourced result is an ordinary public outcome post with a callback to Claims. Claims accepts these callbacks only from the pinned Publications contract; the existing identity owner/device authorization runs in Publications. A callback failure rolls the whole publication or ballot back.

These are the existing sponsored `publish` and `answer_poll` entry points, so the sponsor does not need a new externally callable game method. The frontend always uses sponsor-only submission, including when account settings allow self-pay. Unknown submissions retain the original transaction and block a duplicate until its status is checked.

Regular polls retain their original 30-day limit. Forecasts allow 7, 30 or 90 days; their cutoff must match that period within five minutes for clock/queue tolerance. Confirmation must be at least seven days after the cutoff. The initial resolver is the claim author and is displayed prominently. True, False or Invalid can be recorded once, at or after confirmation and before expiry. Unresolved claims become Invalid after 30 further days. Resolution is trusted to the named resolver; the contract verifies identity, timing and immutability, not the truth of an external website. No prizes, token transfers or trading are included.

Results count in personal records only after their actual last-irreversible-block confirmation. History distinguishes Confirming from Confirmed. There is no elapsed-block approximation. The optional indexer is used for ordinary feed/post delivery, never to decide a game result or a vote count.

## Deployment

The `deploy-claims` workflow runs on the `codex/prediction-game` release branch, builds both contracts, runs release-WASM unit and nested integration checks plus existing Publications tests, then deploys using the existing mainnet deployer and contract-seed secrets in GitHub's `mainnet` environment. It uploads the new Claims contract and upgrades Publications in place, preserving identity, relationships, token, music and resource configuration. It never initializes existing contracts or transfers funds.

The script keeps exact signed checkpoints under `deployment-progress/claims/`. Preserve the original checkout/checkpoint if confirmation is interrupted. Verified addresses and irreversible upload receipts are saved under `deployments/claims/mainnet.json` and the existing Publications entry is updated in `deployments/mainnet.json`.

For an operator-run deployment, use Node 24 with the original deployer WIF and seed already supplied securely in the terminal environment:

```bash
npm ci --no-audit --no-fund
node scripts/build.mjs packages/proto packages/sdk
node packages/contracts/scripts/build.mjs release claims
node packages/contracts/scripts/build.mjs release publications
node --import tsx scripts/test-claims-contract.ts
node --import tsx scripts/test-claims-integration.ts
node --import tsx scripts/deploy-claims.ts --network mainnet --action simulate
node --import tsx scripts/deploy-claims.ts --network mainnet --action deploy
node --import tsx scripts/deploy-claims.ts --network mainnet --action verify
VITE_OSP_NETWORK=mainnet node scripts/build.mjs apps/web
```

Deploy `apps/web/dist`, including hidden routing files and the existing PHP preview handler. The dedicated test frontend can be hosted separately while reading the same on-chain records; account vaults are scoped to the browser origin, as elsewhere in Open Social.

## Testing

1. Open Games → Claims and make a measurable claim with a public source. A 7-day voting period requires confirmation at least 14 days after publication; the 30/90-day periods require 37/97 days.
2. From a second account, Agree or Disagree, change the answer, and check the recorded history and original account's head-to-head view.
3. Use Make a Claim on the first card. Verify the new prediction has its own source/date/votes and that creating it did not answer the original.
4. Share its post link. Public readers should see the question and preview before joining. A hidden/deleted post stops ordinary voting but the on-chain game record and previous calls remain available.
5. Early resolution is intentionally rejected on mainnet. Release-WASM tests advance chain time to exercise successful resolution, both-wrong comparisons, expiry, authorization failures and boundary conditions without weakening the production deadlines.

Validation commands:

```bash
npx vitest run packages/sdk/src/games.test.ts
npm test -w apps/web -- src/features/games
node packages/contracts/scripts/test.mjs publications
node --import tsx scripts/test-claims-contract.ts
node --import tsx scripts/test-claims-integration.ts
```
