# Prediction admin corrections — 0.15.0

Prepared for https://opensocial.online/dev/temp/DB568/. This directory is a test frontend connected to **mainnet**, not a separate chain. Preparing this package does not deploy anything.

Designated Open Social admin: `1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4`.

## Behavior

- After a claim's confirmation date, the admin can set Right, Wrong or Unconfirmed, including already confirmed and expired claims.
- An explicit new result and a public reason of 10–2,000 characters are required in the frontend. A correction cannot repeat the current result.
- Claim text, dates, votes and answer history stay fixed. Earlier outcomes, actors, dates, result posts and content references are retained in an append-only result history.
- The result and its public correction post commit atomically. Stale revisions and unauthorized corrections are rejected by the contract.
- The current result drives scores after blockchain finality. Unconfirmed has no win/loss. A pending correction is withheld from scoring until finality.
- Original authors still confirm once during the original 14-day window. They cannot overwrite an admin correction.
- Existing voting rules remain unchanged: voting ends at the earlier of creation +30 days or confirmation −7 days, with at least 24 hours voting, so the confirmation date must be at least 8 days away.
- There is no automatic end date for this temporary permission. The Claims contract owner can rotate or disable it at any time.

## Install on your server

Use the separately provided `run-upgrade.sh` and `operator-update.zip` in `$HOME/osp-predictions-0.15.0`. Run:

```bash
bash "$HOME/osp-predictions-0.15.0/run-upgrade.sh"
```

The runner verifies the archive and all source/WASM hashes, installs locked dependencies, generates the SDK and runs real Claims/Publications WASM tests. It then asks for the **original** deployer WIF and contract seed at hidden prompts on your own terminal. Do not create new credentials or paste them in chat.

The runner upgrades these same contracts in place, in two measured transactions:

1. Claims `1HhrY3YhexZFJuPWiWrTpBnfwjin4tzR3X`, including appointment of the designated admin.
2. Publications `1CcbVwFrj4X7zTgKdNLYRgi8Vt7BtcrJJa`, enabling the authenticated correction relay.

Existing identity, token, media, messaging, resource and Publications dependencies/configuration are retained. No server container restart, sponsor limit increase or new contract address is required. Corrections use the existing sponsored `publications.publish` operation. Sponsor schema compatibility is tested to preserve the original operation bytes.

Keep the update directory. Signed transactions and confirmation checkpoints are saved before broadcast. If interrupted or confirmation is still pending, rerun the **same runner in the same directory**; do not remove checkpoints or start a fresh copy. No private keys are written into checkpoints. The runner clears its credential environment when it exits.

The frontend enables admin controls only when both contracts report the new capability. If the second upgrade has not finished, finish that upgrade before trying a correction.

## Frontend upload and use

Upload the **contents** of `OpenSocial-Predictions-DB568-0.15.0.zip` directly to `/dev/temp/DB568/` on your web hosting. Include `.htaccess`, `index.html`, `assets/` and all other files. Do not add an enclosing ZIP-name or `dist` directory. If necessary, purge the cache for `/dev/temp/DB568/*` and hard-refresh; keep browser account storage and saved transactions.

Sign in with the designated Open Social account. Open a claim's **Details** after its confirmation date. The **Admin correction** panel lets you choose a result, enter a public reason and publish. Everyone can read its result history. Contract owner credentials are never entered in the website.

## Disable or change the admin later

On your server, disable corrections without redeploying either contract:

```bash
bash "$HOME/osp-predictions-0.15.0/run-upgrade.sh" --set-admin disabled
```

To appoint another Open Social account:

```bash
bash "$HOME/osp-predictions-0.15.0/run-upgrade.sh" --set-admin NEW_WALLET_ADDRESS
```

Both commands request the original credentials at hidden terminal prompts, simulate the setting change, save the signed transaction, and wait for irreversible confirmation. If interrupted, rerun the same command with the same admin value. Setting checkpoints use a separate directory from upgrade checkpoints.

## Implementation and verification

Claims storage spaces 1–6 and all existing protobuf field numbers remain unchanged; result history uses new space 7. New claim fields 22/23 store result revision and admin-corrected status. Existing resolved records have revision zero until a new result; the first correction snapshots the pre-upgrade result. Read-only expiry does not need a keeper or server job.

Claims and Publications retain their existing protocol/rules version fields and append `admin_version=1`. Only the Claims contract account may call `set_result_admin`; corrections must arrive through Publications, whose identity/authority checks authenticate the publishing account. The Claims contract enforces the configured admin, confirmation date, expected prior outcome/revision, valid new outcome and content-addressed reason reference. Explanations remain off-chain under their on-chain digest; the frontend verifies that digest and claim/outcome before displaying a reason. As with other off-chain text, availability depends on the content host.

Local verification includes release-WASM authorization, rotation/revocation, pre-upgrade state preservation, stale/repeated correction rejection, expiry, atomic nested rollback, frontend permission/form/history tests, sponsor compatibility, scoring and deployment helper tests. Live Mana estimates and mainnet finality are checked only when you run the operator script.

This is a privileged manual result mechanism, not decentralized arbitration. The public history makes each use visible; it does not prevent the configured admin or contract owner from choosing an incorrect outcome.
