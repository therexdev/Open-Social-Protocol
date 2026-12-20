# Sponsored OSAT memberships, r48

For the Open Social mainnet VPS running r47 with the r32 KAI integration and the r33.1 recovery worker. The package updates only the existing Mana sponsor. Install the sponsor before publishing the matching website and Android r48 build. No wallet credentials are needed.

After verifying the archive against the release checksum in a private directory, extract it there and run `sudo /usr/bin/python3 -I install.py install` on osp-harbinger. The installer confirms the running file, funding network, sponsor identity, recovery worker, quota and signed discovery. It briefly stops the sponsor, saves a private backup, updates the host bind, starts the same container and verifies its signed policy. If activation fails, it attempts to restore the previous code and leaves the live transaction queue intact. An unchanged repeat installation only verifies the service.

Wait for **OSAT MEMBERSHIP MANA SPONSOR ACTIVE**. The discovery document can be cached for five minutes. The public health response should report `features.osatMembershipMana` equal to `1` and list `token.purchase_osat_membership`. This is a service check. It does not make a purchase.

The sponsor accepts one eligible membership operation signed by the registered account owner. The OSAT price, recipient, funding provider, term, balance, order, nonce, contract versions, pause flags, reserve and remaining allowance are checked. First-time buyers use the existing shared Mana budget. The 10 Mana ceiling per operation and 50 Mana daily allowance for free accounts stay in place. The OSAT, KAI, identity and KOIN contracts remain unchanged.

To verify the installed service, run

```sh
sudo /usr/bin/python3 -I /var/backups/osp/osat-membership-mana-r48/install.py verify
```

To revert this exact upgrade, keep the private backups and run

```sh
sudo /usr/bin/python3 -I /var/backups/osp/osat-membership-mana-r48/install.py rollback
```

A rollback disables shared Mana for membership purchases. Restore the prior clients if needed. Never restore a stale sponsor database or replay a pending transaction.
