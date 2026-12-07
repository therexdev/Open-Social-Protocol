# Open Social 0.15.18 — appreciation and pending Mana

A funded wallet can receive `insufficient pending account resources` (RPC code 104). The normal self-pay path used all of the payer's available RC as the transaction limit. The mempool reserves the requested limit, so any other pending reservation can prevent acceptance even when the action's actual cost would fit. This applies to appreciation after own-Mana fallback as well as other self-paid actions.

## Correction

After the exact code-104 mempool refusal, the SDK simulates without broadcasting, takes the measured cost plus 10% and 10,000 RC, caps it to the available Mana, and re-signs a smaller limit with the same nonce. The replacement ID is journaled before broadcast. There is at most one measured recovery attempt per submission. An explicit caller RC limit is respected.

Definite resource refusals remain in the existing appreciation queue. Other actions show readable pending-resource wording. Timeouts, uncertain receipts, and transport failures never trigger this recovery or an extra payment. A simulation timeout retains the original known-unsent rejection rather than falsely marking a payment pending.

The sponsor now releases its operation/Mana reservations for the exact code-104 refusal and returns a definitive 400 response. This allows the selected own-Mana fallback. Unknown send outcomes retain their holds and reconciliation. Existing historical holds are not deleted by this update.

The underlying reservation behavior is visible in Koinos's [`check_pending_account_resources_on_node`](https://github.com/koinos/koinos-mempool/blob/2aa415fc75fd40038509f06e66688ab505cf8df8/src/koinos/mempool/mempool.cpp), which subtracts the transaction's requested resource limit from pending account resources before admission.

## Website

Upload the complete contents of `OpenSocial-Mainnet-Appreciation-Mana-0.15.18.zip` to the main website root. Accept **Update app → Update and reload**, or fully close and reopen the app. The package preserves 0.15.17 notifications, unified KAI, media borders and other shipped UI. Original hashed assets are retained for open sessions; updated modules and their dependents receive new names and a new service-worker cache.

The distribution is patched from the verified 0.15.17 package using `scripts/package-pending-mana.mjs`. The recovery method and predicates are compiled directly from the tested TypeScript source. Rebuilding the entire website from this backend branch would omit independently shipped UI updates, so use the supplied hosting package.

Package: 4,160,990 bytes. SHA-256: `d971ab2e925365389c82326a08586a10058a25a3aefc2ab1f3a88123be6a359c`. Worker cache: `60ae2bd910ebd0bc`.

## Server

On **osp-harbinger**, run:

```bash
sudo git clone --branch codex/appreciation-pending-mana --single-branch \
  https://github.com/therexdev/Open-Social-Protocol.git /opt/osp-appreciation-mana-0.15.18
sudo bash /opt/osp-appreciation-mana-0.15.18/ops/mainnet/update-appreciation-mana.sh
```

The updater builds first, preserves the actual Compose files and overrides, backs up the stopped sponsor's databases, and recreates only the sponsor on its existing volume. It prints the rollback command and the new Compose override to retain for future updates. The indexer, chat service, accounts, contracts, purchase rules and funding configuration remain in place.

Verify:

```bash
curl -fsS http://127.0.0.1:8790/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["features"]["pendingResourceRefusal"] == 1; print("Pending Mana fix active")'
```

## Validation

- 146 focused SDK, sponsor and web tests pass, covering measured limits, unchanged nonce, journal replacement, fallback, freed holds, explicit limits and ambiguous outcomes.
- SDK, sponsor and web TypeScript checks pass; SDK and sponsor builds pass.
- The actual hosting package passes the full app smoke check and a separate runtime test of its shipped transaction methods and error feedback.
- Package checks verify unchanged original assets, existing release feature flags, worker file references, a changed cache version and ZIP integrity.
- The VPS updater passes shell syntax checking. Installation on the VPS and a successful appreciation from the physical phone remain to be verified after deployment.

The reported wallet was read on December 6, 2026 with approximately 3,000.46 Mana available, and its identity owner matched the supplied address. The sponsor pool reported 10,000 Mana available. The public RPC does not expose pending transaction inspection, so these reads do not reconstruct the exact competing reservation at the time of the screenshot. No transaction was signed or submitted during diagnosis.
