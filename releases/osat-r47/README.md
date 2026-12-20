# Open Social mainnet OSAT memberships r47

Use the release on the two existing servers. No new accounts, passwords, token distributions or manual KOIN transfers are needed. This release authorizes a real change to the live token and to KOIN spending. It does not include any wallet key or transaction signature from the operator.

| Membership | 1 month | 3 months | 6 months | 12 months | KAI credits each month | KOIN cost per month |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Silver | 350 | 900 | 1,650 | 3,000 | 1,000 | 50 |
| Gold | 450 | 1,200 | 2,250 | 4,200 | 3,000 | 150 |
| Diamond | 550 | 1,500 | 2,850 | 5,400 | 5,000 | 250 |

The first four amounts are the total OSAT prices. Each sale pays for the whole term in one transaction. The member pays OSAT to 19C9kF7uBC2a3kWY5iXF4zpWhzahGCmeJd. The separate funding contract uses a bounded allowance from the same wallet to pay KAI Master Node 15CM9Qr4GKREDgqnyXJ8tckPj2biERTM1T at 50 KOIN per 1,000 credits. If the funding leg fails, the purchase reverts. KAI credits unlock monthly after the service verifies payment. The reserve cannot purchase its own memberships.

The initial 3,000 KOIN allowance covers all sales combined. One 12-month Diamond sale uses it all. Insufficient balance or allowance prevents affected sales. The launcher never refills it on a repeat run. Keep the private reserve key and original contract seed backed up separately.

## Deployment

1. Open an interactive SSH terminal on osp-harbinger and use the provided pinned mainnet command. The script checks the installed Members and Sponsor services. It reads the Node executable directly from the existing Members unit and verifies Node 22.5 or later, SQLite and the HTTP APIs under the Members service account. It leaves system Node and other services on their current runtimes. The two hidden prompts are the original OSP_MAINNET_CONTRACT_SEED and the WIF of 19C9kF7uBC2a3kWY5iXF4zpWhzahGCmeJd. Supplying both starts the live deployment. Never paste them in chat or put them in shell commands.
2. The existing OSAT address 12h59VFjudRFPi82FG7GMbktF8B9MyUqsx must match the original token signer. The separate provider is derived under osp/v1/mainnet/kai_funding/ with the same seed. The launcher publishes that contract and waits for both mainnet nodes to report the same irreversible receipt.
3. Leave the first terminal open. Copy the printed command into an SSH terminal on koinos-scheduler. It installs the KAI observer with the derived public address. No signing secrets go to that server. The scheduler and sponsor briefly restart. The first terminal resumes when the public KAI service reports the correct mainnet route.
4. The launcher upgrades Members and Sponsor, waits for legacy quotes to expire and upgrades the existing OSAT contract with checkout paused. It authorizes 3,000 KOIN from the reserve and opens checkout after confirming the provider and allowance. Each chain step waits for irreversible confirmation. Allow several minutes per transaction.
5. Wait for OSAT MEMBERSHIPS ACTIVE on osp-harbinger. Back up the site. Extract the r47 Update ZIP directly into the existing r43 web root, merge assets, overwrite the supplied entry files and preserve older assets and .htaccess. Purge the site cache. Install the r47 APK as an update to r45 or r46.

## Recovery and source

For the interrupted r47 rollout with a confirmed funding receipt and the OSAT Members service already staged, use the updated command with the resume argument on osp-harbinger. This requires the funding intent, its final receipt and the Members override. It checks the old quotes before requesting the two keys. Only the Members service user reads the local journal. The launcher reads the same irreversible block through both Koinos nodes and requires matching block IDs and timestamps at or beyond the last recorded expiry. It keeps past orders and the original transaction journal intact.

If SSH disconnects, use the same release command again. The journal in /var/lib/osp-osat-v3 contains public transaction details. A pending ID is checked for finality without rebroadcasting. If the ID remains unknown or a transaction reverted, preserve the journal and review the exact ID. Do not delete the journal, rerun an older deployment tool or restore an old live balance database. Service backups are under /var/backups/osp and /var/backups/kai-osat-membership-v2. Restoring the website does not reverse an on-chain change.

The server bundle includes the contract binaries and ABIs, OSP and sponsor source patches, the bundled mainnet reader and transaction code. The scheduler bundle contains the updated observer and scheduler installer. Keep server packages off the website. The generic protocol checkout can operate without KAI on other deployments. This release configures KAI for this existing token.
