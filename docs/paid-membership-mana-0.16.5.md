# Paid membership Mana 0.16.5

Active Silver, Gold and Diamond members bypass the sponsor's daily Mana and
daily action caps. The sponsor reads the existing on-chain membership schedule
for the verified social account on each submission. This applies immediately
after activation, even if today's free allowance was exhausted. Queued terms
become eligible at their start; expired terms return to the free policy.
Authorized devices, recovered owners, private chat wallets and group relay
commands resolve to the same verified social account.

No contract upgrade or migration is required. KOIN holdings alone do not create
membership. KAI credit allowances remain separate. Shared pool capacity,
per-transaction resource ceilings, burst protection, ownership checks, maximum
liability reservations, duplicate prevention and uncertain-payment recovery
remain enforced. An unavailable membership read returns a temporary status
error rather than claiming the member exhausted a free allowance. The private,
authenticated Mana endpoint reports `unlimited: true` and nullable daily limits
for active members.

## Install on osp-harbinger

Download the matching `OpenSocial-Membership-Mana-Server-0.16.5.zip` from the
immutable release commit, then:

```sh
sudo mkdir -p /opt/osp-member-mana-0.16.5
sudo unzip -o OpenSocial-Membership-Mana-Server-0.16.5.zip -d /opt/osp-member-mana-0.16.5
sudo bash /opt/osp-member-mana-0.16.5/install.sh
```

The installer verifies checksums and builds a small image from the existing
sponsor runtime, replacing only its compiled server and Mana budget modules.
It retains the actual Compose files, environment and named volume. It checks
the image offline before stopping the sponsor, snapshots only its SQLite
databases and journals with the existing verified backup helper, then starts
the new image and requires `features.paidMembershipMana: 1` on `/healthz`.
Other services keep running. On failure after stopping, it invokes the saved
rollback. Rollback changes the image, never restores an old database over
later activity. Retain the printed Compose override for future updates.

Upload the complete `OpenSocial-Mainnet-Membership-Mana-0.16.5.zip` contents to
the main website, including `.htaccess`, and reload the app. Existing 0.16.4
chat sharing, media editing and palette changes are included.

## Purchase diagnosis

The reported wallet `1BJ62ZEt8C44EiTYaxmdPXsW2B1EGNHyv3` had 9,000 KOIN,
9,000 Mana and an empty membership schedule during the read-only checks.
Its signing owner was the same address. The live KAI gateway reported
`purchasePricing.state: unavailable` for its pinned KoinDX reference.
The configured pool returned 2,492.90596897 KOIN and 39.13957241 vUSDT;
the existing purchase policy requires at least 1,000 vUSDT. This is a
separate purchase-pricing condition, not evidence that the wallet lacks Mana.
These values are observations, not fixed account or market facts.

This release does not change the KAI pricing source or liquidity rule.
The user must choose any revised source or lower liquidity threshold separately.
Existing wallet balances and credits remain available while quotes are paused.
Before membership activation the user can enable the existing “Use my account
for extra usage” setting to use their wallet after the free sponsor allowance.

## Validation

All 149 sponsor tests pass, including every paid tier, upgrading after daily
exhaustion, expiry, queued terms, device and private-wallet attribution, group
relay attribution, private grants, depleted pools, duplicate submissions and
membership RPC failures. Sponsor type checking and the mainnet frontend build
are checked separately. Tests use synthetic identities and providers; no live
purchase was signed, no server was changed and no funds were transferred.

To reproduce: `npm ci`, build `packages/proto` and `packages/sdk`, build
`apps/sponsor`, run sponsor type checking and tests, build `apps/web` with
`VITE_OSP_NETWORK=mainnet`, then run
`python3 scripts/package-paid-membership-mana.py OUTPUT_DIRECTORY`.
