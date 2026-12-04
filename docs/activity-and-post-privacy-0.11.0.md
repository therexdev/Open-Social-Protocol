# OpenSocial 0.11.0 — Activity cards and editable post privacy

Activity now uses individual rounded cards with profile pictures, activity icons, readable descriptions and timestamps. Unread notifications have an accent border and a New label. OSAT amounts stand out, and request/post/music actions have separate, easy-to-tap links. The header, loading and empty states follow the selected appearance color and light/dark theme.

Posting no longer opens a second confirmation dialog. Post saves the encrypted local draft to the background publishing queue immediately. Duplicate taps are guarded, and a failed save keeps the text in the editor.

After the Publications upgrade below, Edit allows a regular post to switch between Public and Private (friends). The post keeps its ID, replies, reactions and revision chain. Private revisions use encrypted content and attachments; Public revisions use public copies of the original attachment bytes. Photos are not recompressed. Video/audio duration and encoding are retained, and private thumbnails are encrypted too. An unavailable or unsupported original attachment stops the edit rather than leaving public media in a private revision.

Changing a public post to Private restricts the current version in OpenSocial. It cannot recall copies already downloaded, erase previous public blockchain events or remove earlier public media copies from their storage hosts. Historical private versions still need their original keys, even after the latest version becomes Public. Opening revision history also requires access to the current version.

Group posts keep their group's private audience, replies in private threads cannot become public, and the existing restriction on editing polls remains. A reply edit rechecks the current parent thread. Text editing still works before the contract upgrade, but the visibility selector stays disabled until the chain advertises support.

## Install in this order

The Activity and posting changes are frontend changes. Editable privacy also requires the indexer and Publications contract updates. This checkout includes the earlier phone notification, messaging footer, profile tap-to-copy/icon tabs and Videos scrolling fixes.

On the existing mainnet VPS, run:

```bash
sudo git clone --branch codex/activity-and-post-privacy --single-branch \
  https://github.com/therexdev/Open-Social-Protocol.git \
  /opt/osp-post-privacy-20261204
cd /opt/osp-post-privacy-20261204
sudo bash ops/mainnet/update-post-visibility.sh
sudo bash ops/mainnet/upgrade-post-visibility.sh simulate
sudo bash ops/mainnet/upgrade-post-visibility.sh upgrade
```

If that checkout already exists, use it only if it is the same release; do not replace a checkout with a pending upgrade checkpoint. The upgrade script verifies the artifact hashes when resuming.

The first script builds while services stay online, preserves the previous indexer image, stops only the indexer long enough to back up its SQLite directory, then starts the new indexer on the same data volume. It leaves sponsor and Chats running. The readiness check requires `/v1/status` to report `healthy: true` and `postVisibilityVersion: 1`. An application rollback command is printed and the backup stays under `/var/backups/osp/`.

The simulation and upgrade commands privately prompt for the **original** `OSP_MAINNET_CONTRACT_SEED` and `KOINOS_MAINNET_DEPLOYER_WIF` from the deployment backup. Enter them only in the VPS terminal. The wrapper does not write those credentials to a file or put their values in command arguments. The payer needs enough existing resource credits for the measured upload.

Simulation does not broadcast. The upgrade replaces only the existing Publications contract in place; it does not initialize contracts, change contract addresses, move funds, change configuration or deploy a new token. Guards verify mainnet, the original contract signer, a separate payer and the existing dependencies. A private checkpoint retains the exact signed transaction so an interrupted run reconciles that same transaction. If a command times out, rerun `upgrade` from this checkout and preserve `/var/lib/osp-post-visibility-deployment/`.

Wait for `Post visibility version 1 is active` before uploading the frontend. A read-only capability check is available afterward:

```bash
sudo docker run --rm osp-post-visibility:0.11.0 \
  node --import tsx scripts/upgrade-post-visibility.ts \
  --network mainnet --action verify
```

## Frontend upload

Extract **OpenSocial-0.11.0-Activity-Post-Privacy.zip** into the existing website root, including `.htaccess`, `sw.js`, `release.json` and the full `assets` folder. Retain older hashed assets for open tabs. Reopen the app and accept its update to load **0.11.0**.

Check that Post queues without a confirmation dialog. Edit a test post Public → Private → Public and confirm its URL stays the same, the private version is absent from the public feed, and its attachments open with the intended audience. Test from a separate account/device for the access check.

## Validation and deployment status

Local validation covers the Publications contract, frontend suite, indexer replay/feed transitions, original attachment encryption/decryption, guarded deployment script checks, TypeScript, the release WASM build and the production frontend smoke checks. Browser checks use the actual Activity component with synthetic account data at phone and desktop widths in light/dark appearances.

No live contract transaction or VPS update was performed while preparing this release. Docker image building and live deployment must run on the VPS; Docker is not installed in the preparation environment. The scripts use the existing mainnet deployment manifest and service layout.
