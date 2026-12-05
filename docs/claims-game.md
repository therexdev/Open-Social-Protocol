# Predictions — Open Social 0.14.0

Games → Claims is the prediction game. Create a claim using only **Prediction** and **Confirmation date**. Source of truth, source/data, argument and voting-period inputs have been removed from the new claim form. A response to another claim remains an independent prediction and does not cast a vote on the original.

## New prediction rules (v2)

- Voting closes at the earlier of creation + 30 days and confirmation − 7 days.
- Voting must remain open for at least 24 hours. The earliest confirmation date is therefore 8 days after creation. The date picker includes a small submission margin.
- The claim owner confirms **I was right** or **I was wrong**, once, from the confirmation date up to (but not including) confirmation + 14 days.
- At the 14-day deadline an unresolved prediction reads as **Unconfirmed**, without a scheduled job or transaction. It counts as neither a win nor a loss.
- A result submitted in time remains pending in scores until its block is irreversible. Reaching the expiry date during that wait does not turn it into Unconfirmed.
- Existing v1 claims preserve their committed dates, votes, resolver and outcomes. Their former automatic Invalid expiry remains unchanged.

Deadlines use elapsed 24-hour days, not calendar-day boundaries. Contracts enforce the 24-hour minimum, 30-day maximum, seven-day gap and 14-day confirmation window. The automatic cutoff has up to five minutes of clock/queue tolerance inside those hard limits. Result truth is the owner's public attestation; the protocol does not independently verify the prediction. The stored confirmation is generated automatically; no source or evidence URL is requested.

## Storage and server compatibility

The existing Claims contract stores immutable commitments, deadlines, ballots, history and results. Text and generated confirmation bodies use existing content-addressed R2 storage. Claims records append protobuf field 21 (`rules_version`); existing field numbers and storage spaces are unchanged. Outcome 4 means Unconfirmed.

Publications continues to use `publish` for claims/results and `answer_poll` for votes. Owner/device authorization, atomic callback rollback and sponsor-only frontend submission are preserved. Regular polls retain the five-minute to 30-day range. The new frontend reads game results directly from Claims, including when the indexer is still using an older schema.

No sponsor/indexer database migration, new API, scheduler, R2 change or service restart is required for these rules. The sponsor still validates the same actor and entry points and retains the exact signed operation bytes even when it does not recognize the additional protobuf field. Existing service availability and sponsor capacity remain prerequisites.

## Manual blockchain upgrade

This release has **not** been deployed. The included workflow source is manual-only and defaults to simulation; it has not been pushed to GitHub, so it does not change the currently installed workflow. The local commands below do not require GitHub secrets. Upgrade the two existing accounts in place:

| Contract | Mainnet address |
| --- | --- |
| Claims | `1HhrY3YhexZFJuPWiWrTpBnfwjin4tzR3X` |
| Publications | `1CcbVwFrj4X7zTgKdNLYRgi8Vt7BtcrJJa` |

Use the operator ZIP locally or on your server with Node.js 24. It includes source and tested release WASM/ABI files. Do not upload the operator ZIP to public web hosting. Keep the original mainnet deployer WIF and **original mainnet contract seed** on your machine. A new seed derives different contract addresses and cannot upgrade the existing contracts. You do not need to re-add secrets to GitHub.

From the extracted operator directory:

```bash
sha256sum -c SHA256SUMS
npm ci --no-audit --no-fund
node scripts/build.mjs packages/proto packages/sdk
node --import tsx scripts/test-claims-contract.ts
node --import tsx scripts/test-claims-integration.ts
```

Enter the existing credentials privately in Bash (input is hidden):

```bash
read -rsp 'Original mainnet deployer WIF: ' KOINOS_MAINNET_DEPLOYER_WIF
printf '\n'
read -rsp 'Original mainnet contract seed: ' OSP_MAINNET_CONTRACT_SEED
printf '\n'
export KOINOS_MAINNET_DEPLOYER_WIF OSP_MAINNET_CONTRACT_SEED
```

Then run each command after the previous one succeeds:

```bash
node --import tsx scripts/upgrade-claims-v2.ts --network mainnet --action accounts
node --import tsx scripts/upgrade-claims-v2.ts --network mainnet --action simulate
node --import tsx scripts/upgrade-claims-v2.ts --network mainnet --action deploy
node --import tsx scripts/upgrade-claims-v2.ts --network mainnet --action verify
unset KOINOS_MAINNET_DEPLOYER_WIF OSP_MAINNET_CONTRACT_SEED
```

`accounts` prints public addresses and checks that the original seed matches both existing contracts. `simulate` signs simulations with broadcast disabled; it cannot resume/broadcast deployment checkpoints. **`deploy` is the command that submits mainnet contract upgrades.** It measures Mana before each upload, preserves existing configuration, guards against an incompatible newer Publications ABI, waits for irreversible inclusion and records receipts. `verify` is read-only and checks the release hashes, upload receipts, irreversibility and Claims v2 status. A funded deployer needs enough available Mana for both uploads.

Do not run the generic initial deployment script, initialize either contract, create new accounts, reset settings, or change dependencies for this upgrade. If deployment is interrupted, preserve the whole operator directory, especially `deployment-progress/claims-v2/mainnet.json`, and rerun the same `deploy` command with the same release. It reconciles the exact saved transaction. Stop on an address mismatch, incompatible ABI or changed bytecode message. Keep the updated deployment manifests with your records.

Both uploads change shared mainnet contracts for every frontend. Old frontends can still read and vote on existing claims but cannot create v1 claims after the upgrade. Publish the new frontend for game testers after both uploads verify. The DB568 frontend prevents new claims while it sees Claims v1.

## DB568 frontend upload

The separate frontend ZIP is built specifically for:

`https://opensocial.online/dev/temp/DB568/`

Extract its **contents** directly into that hosting folder. `index.html`, `assets/`, `.htaccess`, `sw.js`, `manifest.webmanifest`, `post-preview.php` and the other packaged files must be at the same level. Enable hidden-file upload so `.htaccess` is included. There must not be an extra enclosing `dist` or ZIP-name folder.

The old root-based asset URLs caused the blank screen when hosted in a subfolder. This build uses the DB568 asset base, router base, share links, Apache/LiteSpeed rewrite rules, PHP preview path, and service-worker/cache scope. It preserves the main site's service worker/cache. If you use a CDN, purge only `/dev/temp/DB568/*` after replacement and hard-refresh the test page. Never place the operator bundle or credentials in the public folder.

This is a **mainnet frontend test URL**, not Harbinger or a sandbox ledger. It shares accounts, posts and claims with the main site because it uses the same network and origin. Opening the page and reading records makes no transaction; posting or voting uses the live mainnet contracts.

## Verification

The release was tested locally with real compiled Claims/Publications WASM and mocked chain services. No mainnet transaction was sent during preparation.

```bash
npm test -w packages/sdk -- src/games.test.ts src/polls.test.ts
npm test -w apps/web -- src/features/games
npm test -w apps/sponsor -- src/claimsCompatibility.test.ts
npm test -w apps/indexer -- src/polls.test.ts
node packages/contracts/scripts/test.mjs publications
node --import tsx scripts/test-claims-contract.ts
node --import tsx scripts/test-claims-integration.ts
```

The frontend production build also runs TypeScript checking and the browser entry smoke test. Local desktop and phone tests check subfolder navigation, direct route refresh, assets and service-worker isolation with all external requests intercepted. Live multi-user posting and the mainnet upgrade remain operator-run steps.
