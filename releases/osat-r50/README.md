# Open Social wallet recovery r50

The website and Android checkout use the existing r49 sponsor for the original stale-post pattern. This worker extends recovery to newly recorded membership deadlines and additional checked publication bundles. It applies across accounts on the existing mainnet sponsor. No address, transaction ID or signing key is needed at installation.

## Install on osp-harbinger

Verify the archive against the pinned SHA-256 and extract it to a private directory. Run `sudo /usr/bin/python3 -I install.py install` there. The installer requires the r48 membership policy and r49 worker. It checks the running code, volume, publication queue schema and signed discovery. It stops the sponsor briefly for a private backup, replaces just the recovery module and verifies health. It attempts to restore the previous code if activation fails. A repeated install checks the active version. Wait for **OPEN SOCIAL WALLET RECOVERY ACTIVE**.

## Behavior

* The worker records the signed membership order ID and expiry or the validated publication method sequence. No private keys, post content or signed payloads are added to the metadata.
* A new request can proceed past verified expired, unfulfilled membership holds for the same account and nonce. Two nodes must agree on an irreversible block past every deadline. Both nodes must show an unused transaction number, no conflicting transaction in the pool or history, and no purchase for each order.
* A membership may replace one eligible unresolved publication after 30 minutes plus finality only with explicit consent in the signed order. Active publication jobs block replacement. For older posts, only the existing r49 operation pair qualifies. Unclassified operations, transfers, earlier payments without expiry metadata and inconsistent evidence stay protected.
* The sponsor distinguishes eligible posts, active holds and unverified conflicts before signing. Ambiguous submissions keep the original payment journal. Nothing automatically sends a payment or replays an old post.
* Both Mana reservations remain until the normal receipt checks settle them. Finalizing a successful replacement schedules an immediate check of other holds for that account and transaction number. The worker still requires two independent receipt proofs.

## Administration

Verify the installation

```sh
sudo /usr/bin/python3 -I /var/backups/osp/wallet-recovery-r50/install.py verify
```

Revert the recovery module to r49 if necessary

```sh
sudo /usr/bin/python3 -I /var/backups/osp/wallet-recovery-r50/install.py rollback
```

Preserve the transaction queue and backups. The rollback leaves the additional metadata intact. Never restore an outdated queue over the live one. No contract, scheduler, allowance or pricing changes are included.
