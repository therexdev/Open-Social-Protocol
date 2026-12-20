# Open Social membership recovery r49

Apply on osp-harbinger with the existing r48 sponsor and r33.1 recovery worker. The package contains the installer, the reversible file converter and the guard module. Verify the archive against the supplied checksum before extraction.

Run `sudo /usr/bin/python3 -I install.py install` in the private extracted directory. This briefly restarts the sponsor. The installer checks the deployed files, creates a private backup with the sponsor stopped, replaces only the recovery module, then checks the active mounts, worker, KAI integration and signed sponsor policy. It automatically attempts to restore the original module on failure. It never restores a queue snapshot or submits a payment.

Wait for **OSAT MEMBERSHIP RECOVERY ACTIVE** and publish the matching website and Android releases. No smart contract upgrade or scheduler change is required.

## What changes

The sponsor reports a definitive membership refusal only for an exact local nonce conflict rejected before signing, with zero broadcast attempts. Unknown network outcomes remain pending. The clients can clear their own expired OSAT orders once independent mainnet reads verify the expiry, absence of both the transaction and the purchase record, and matching final block evidence.

The order review offers an unchecked option to replace a stuck post. Checking it requests a new review. Paying signs a fresh membership order that includes the choice. Only an earlier unresolved distribute_keys and publish pair for the same account, same owner and same transaction number can qualify. The old post must have no active media job or final proof. The sponsor checks two mainnet nodes and retains the maximum Mana liabilities of both requests until reconciliation. It never automatically resends a post or payment. The prior post might still resolve first. If a post no longer appears, check the feed and drafts before publishing it again.

## Administrator commands

Verify the installed service

```sh
sudo /usr/bin/python3 -I /var/backups/osp/osat-membership-recovery-r49/install.py verify
```

Revert only the recovery module if necessary

```sh
sudo /usr/bin/python3 -I /var/backups/osp/osat-membership-recovery-r49/install.py rollback
```

The rollback leaves the existing r48 membership policy and all transaction records intact. Do not replay saved payments or restore an old queue.
