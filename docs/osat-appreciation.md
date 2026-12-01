# OSAT — Open Social Appreciation Token

Show your appreciation for others' content with OSAT.

## Behavior

- Settings → Tipping is opt-in and stored separately for each account and network.
- Choose 0.25, 0.5, 0.75 or 1 OSAT, and either all reactions or specific reactions.
- Adding or changing to a matching reaction sends that amount. Removing a reaction
  sends nothing and does not reverse an earlier tip. Self reactions never send OSAT.
- A normal reaction remains free. If the balance is too low, the reaction is saved
  without a tip and the client explains how to add OSAT.
- Otherwise the reaction and tip are one atomic transaction. Failure commits neither.
- Posts and comments show a right-aligned two-line `Earned:` / `X OSAT` total.
- A paid reaction produces one appreciation notification instead of two duplicate
  reaction/payment notices. The indexer preserves the content ID and payment TX ID.
- OSAT and browser-plugin announcements share a swipeable carousel at the top of
  the site. Each card has an independently persisted close control.

## Current token implementation

The mainnet reserved `token` address receives an appreciation module with separate
state spaces (40–43), eight decimal places and no legacy reward or action credits.
The ordinary social contracts remain in token-free mode. Existing testnet reward
balances are neither converted nor overwritten.

The current implementation accepts KOIN and issues OSAT at 1:1; redemption burns
OSAT and releases the corresponding KOIN. Deposits use an exact one-use native
allowance, the deposit call and allowance cleanup in one transaction. A purchase
cannot issue OSAT without a successful deposit and adequate reserve. Redemption
cannot burn OSAT without successfully paying KOIN. Tips only redistribute supply.
Amounts use integer base units throughout, never floating-point arithmetic.

The reserve does not pay transaction Mana. The separate platform sponsor covers
allowed actions within its existing resource limits. Both the application and
sponsor pin the deployment and native token contract. The sponsor admits native
approvals only in exact bounded purchase bundles, never arbitrary approvals.

The contract remains upgradeable by its existing contract-account key. That key
is a trusted administration key; it can change the implementation and, with the
default account authority, control reserve assets. This is intentionally not an
immutable redemption guarantee. User-facing copy states that the contracts are
project-controlled and upgradeable and that redemption rates/availability may
change. No future token migration, market price or conversion is promised.

Wallet purchases, redemptions and automatic tips share the encrypted pending
transaction journal and cross-tab account submission lock. The signed request is
saved before broadcast. An uncertain outcome blocks additional spending until
its canonical receipt is checked in Wallet; it is never automatically repaid.
Each appreciation payment also carries a nonce rejected if already processed.

## Mainnet activation

Use the existing deployment environment with `OSP_MAINNET_CONTRACT_SEED` and
`KOINOS_MAINNET_DEPLOYER_WIF` already supplied securely. Never generate a new seed
for the existing reserved token account. The activation script checks that the
derived address matches the manifest and that the reserve is not the Mana payer.

```sh
npm ci
npm run build -w packages/proto -w packages/sdk
node packages/contracts/scripts/build.mjs release token
node --import tsx scripts/activate-appreciation.ts --network mainnet
node --import tsx scripts/activate-appreciation.ts --network mainnet --execute
```

The first activation command simulates. The second uploads and initializes the
token and bootstraps its registry discovery entry in a single transaction. It
verifies the confirmed upload and configuration before recording
`appreciation: true` in `deployments/mainnet.json`. It does not spend KOIN on a
purchase. Later runs upgrade the implementation without reinitializing balances.

If confirmation is interrupted, keep the local
`deployment-progress/mainnet-appreciation.json` checkpoint and rerun the same
command. It reconciles the saved TX before constructing any new upload. The file
contains signed transaction recovery data, not private keys; do not commit it.

Before distributing an activated frontend, rebuild and restart the services with
the updated manifest. Preserve the existing volumes:

```sh
docker compose -f ops/mainnet/compose.yml build
docker compose -f ops/mainnet/compose.yml up -d
```

The indexer automatically migrates to schema 10 without dropping existing data.
The sponsor's default policy enables the deployed appreciation operations and
registers the updated allowlist using its normal startup registration. For a
custom allowlist, explicitly include token `deposit_appreciation`,
`redeem_appreciation`, `tip_reaction`, `transfer` and the bounded native approval
support; otherwise keep the default policy for this rollout.

Build the mainnet frontend after activation so it embeds the verified manifest:

```sh
VITE_OSP_NETWORK=mainnet npm run build -w apps/web
```

Deploy `apps/web/dist` through the existing Hostinger process. A build created
before activation allows configuration but keeps spending disabled; publishing
that build alone does not activate OSAT. Test with a small deposit, a 0.25 OSAT
heart on another account's post/comment, its notification and earned total, then
redemption. Keep automatic legacy reward settlement disabled.

## Validation

Contract mock-VM tests cover issuance, fractional transfers, redemption, owner
authorization, nonce reuse, reaction removals, mismatched reactions and self tips.
SDK/sponsor tests cover precise amounts, opt-in rules and bounded approvals.
Web tests cover account-scoped preferences, carousel swipes/dismissal and payment
recovery. Indexer tests cover earned totals, combined notifications and replay.
Mainnet execution and real-wallet confirmation remain rollout checks.
