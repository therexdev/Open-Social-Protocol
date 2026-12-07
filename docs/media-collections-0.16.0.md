# Open Social 0.16.0 — media collections

A regular post can contain up to 50 mixed images, videos and audio attachments. There is no separate collection composer. Videos accept a source file up to **4,000,000,000 bytes (4 GB)** and **240 minutes**; multiple videos are allowed. The small encrypted-file overhead is additional to the source limit.

The compact upload tray opens **Edit Media**. Captions and accessibility descriptions are optional and collapsed. Media can be reordered and inserted between paragraphs with **Insert media**. Feed cards show the first three items and a fourth `+remaining` tile; opening the article preserves its authored positions. The media viewer has arrows, keyboard navigation, swipe navigation, sharing, caption editing and an individual comment thread.

The collection is a normal Publications record with **no media upload of its own**. Each media item is a normal, independently versioned publication with one attachment, its own caption, comments, shares and appreciation/OSAT. `media_parent` and the parent's ordered `media_items` link them. Main feeds omit children; Images, Videos and profile galleries show the canonical items and link to the original post. An ordinary single attachment keeps the legacy post form unless it has an independent caption or inline placement.

Existing photo albums stay in Publications. New album entries for posted media contain only a canonical publication reference, with no copied media key. Opening an album resolves each item’s current access and caption independently, preserving engagement without granting access through the album. Legacy album entries remain readable. The same generic collection storage now accepts video and mixed category kinds (3 and 4), alongside photo albums (1) and private Spaces (2). Profile video category management is for a later video-section release. **`collection_id` remains exclusively the existing private-Space access boundary** and is not reused for media grouping.

## Permissions and editing

Attachments default to following the post. Edit Media can select independent Public, Friends or selected-account access; encrypted private originals and previews are prepared on the device. A public item can be shared from a private collection without exposing its parent's text. Inaccessible items have locked placeholders without captions or previews. Following items verify the parent's current state and audience before opening.

Editing a collection retains its existing media ids and all engagement. Main text edits do not rewrite unchanged children. Caption/access changes create versions only for affected items, and reordered references retain the same canonical records. Post access changes re-encrypt following attachments and publish the changes together. Earlier public versions or downloaded copies cannot be recalled. Adding/removing files after a collection has been published is not part of this release; reorder and edit its existing items, or publish a new collection. Individual items can still be hidden/deleted through their own post pages.

## Durable publishing

1. File selection starts bounded preparation and resumable 8 MiB transfers while composing. Private files and previews are encrypted before transmission. No multi-gigabyte ArrayBuffer or base64 video draft is created.
2. The server fsyncs received parts and persists upload progress. Fully received, authorized uploads move to a persistent finishing queue that resumes after service restarts.
3. Post saves an encrypted local draft and prepares the exact archive/key/publication operations. The account signs the entire transaction. The server retains those unchanged signed bytes plus the complete upload receipts in a durable publication job.
4. Only after the server acknowledges the complete files and signed job does the app say **you can close the app**. The server finishes R2 storage, relays the transaction and reconciles its ledger idempotency key after a lost acknowledgement or restart. It never receives a user's private signing key.
5. Temporary upload files are removed after the durable R2 object is confirmed. R2 originals remain for the published media and publication retries. A publication failure does not remove those durable originals.

Bytes that have not left the device cannot finish uploading after the browser is closed. Keep the app open until the safe-to-close acknowledgement. An expired/replaced account nonce or changed signing authority can require reopening the saved draft to authorize a new exact transaction; the server cannot change user-signed operations. Video duration is validated in the client; the server cannot inspect private encrypted videos.

The queue admits only signed Publications, reading-key distribution and photo-reference operations. Transfers, approvals, unrelated operations, altered signatures and another account's upload receipts are rejected. Signatures and chain id are validated before persistence. Workers reconcile before retrying and preserve exact transaction ids. A failed file fingerprint pauses publishing for review.

## VPS update

Download `OpenSocial-Collections-Server-0.16.0.zip` to the existing VPS. The package contains a source patch pinned to published base commit 88a58f8, including the subsequent 0.15.18 Mana recovery fix, tested Publications WASM/ABI, installer and checksums. It does not contain credentials.

```bash
sudo unzip OpenSocial-Collections-Server-0.16.0.zip -d /opt/osp-collections-0.16.0
cd /opt/osp-collections-0.16.0
sudo bash install.sh
sudo bash upgrade.sh simulate
sudo bash upgrade.sh upgrade
```

`install.sh` verifies the release, creates its own checkout, applies the patch, builds a Docker image and updates the running `osp-mainnet` sponsor/indexer using their actual Compose files. It preserves `/etc/osp/mainnet-{sponsor,indexer}.env` credentials, existing volumes, R2 configuration and the daily Mana allowance. It takes SQLite backups and writes a rollback script under `/var/backups/osp/media-collections-*`. The indexer migrates schema 10 to 11 in place; no replay or deletion of the database is required.

The installer raises only the operation-count and upload-capacity settings needed for 50-item bundles: up to 512 operations per transaction, 1,024 burst operations, 512 uploaded objects/account/day including previews/envelopes, 100,000 lifetime object reservations and 1 TB of lifetime byte reservations. The existing daily Mana budget remains authoritative. These storage reservations do not preallocate disk space. The Docker data disk must have at least 8 GB free; allow more space for simultaneous large video transfers. Temporary uploads use the sponsor's existing persistent `/app/data` volume. Staging checks disk availability before reserving each upload and waits for earlier files to finish when space is low.

The corrected image build installs build dependencies explicitly and uses the repository's sequential workspace builder. The installer deliberately keeps its checkout private (`umask 077`); Docker preserves those permissions when copying source and contract artifacts. The build makes the copied code readable and directories traversable before switching to the unprivileged runtime user. Files remain owned by root inside the image. It verifies the compiled publication worker, service entrypoints, SQLite schema and contract artifacts as the runtime user inside the build and again before changing the running services. If an earlier 0.16.0 attempt stopped with a missing `publicationJobs.js`, use the corrected server package in a fresh directory; that preflight failure did not replace services or upgrade the contract. The frontend package is unchanged.

Database backups copy each stopped SQLite file together with any WAL or rollback journal into a private staging folder. SQLite opens only those writable copies, checkpoints them and validates a standalone backup. The original volume remains mounted read-only, and media staging files are not copied. Storage permissions are checked before stopping services. This fixes Node 22's `unable to open database file` failure when the earlier installer tried SQLite's backup API directly against a read-only WAL volume. A backup failure restarts the saved service images before returning an error. If the corrected media image has already been built, the updater accepts `--reuse-image` and `--release-dir PATH` so the backup repair can resume without another build.

The upgrade commands privately prompt in the VPS terminal for the **original** `OSP_MAINNET_CONTRACT_SEED` and **original** `KOINOS_MAINNET_DEPLOYER_WIF`. Use the deployment backup; do not create replacement credentials. The tool checks that the original seed derives the existing Publications address, measures the upload, saves its exact signed checkpoint, waits for irreversible confirmation and compares the original dependency/resource/media configuration. Only Publications is upgraded. Identity, Relationships, the token, Claims and messaging contracts are not deployed or rewired.

After the upgrade succeeds, upload the contents of `OpenSocial-Mainnet-Collections-0.16.0.zip` to the website root, including `.htaccess`, and reload the PWA. Upload the website last. KAI continues using the existing KAI credit/image service; this release requires no KAI service migration.

## Recovery and checks

```bash
curl -fsS http://127.0.0.1:8790/v1/media
curl -fsS http://127.0.0.1:8789/v1/status
```

Media discovery should report `publicationJobs: 1`, `multipart.durable: 1`, and a maximum stored size of `4000007652` (the 4 GB source plus authenticated encryption overhead). Indexer status should report `mediaCollectionVersion: 1`. The contract upgrade independently verifies `media_collection_version: 1` and `max_collection_items: 50` from mainnet.

If the backend update fails, its trap restores the sponsor and starts an indexer compatible with the database's current schema. Once schema 11 has committed, the compatible new indexer is retained; an older indexer cannot read that schema. Database snapshots are never automatically restored over newly indexed activity. Queued files/jobs remain in the persistent sponsor volume and resume when the new service returns. A backend rollback does not roll the blockchain contract backwards.

For a deployment interruption, rerun the same `upgrade.sh upgrade`; it reconciles the saved transaction instead of creating a second upgrade. Do not delete `/var/lib/osp-media-collections-deployment` or replace the release while that checkpoint is pending.

## Validation

The release is tested offline against the Publications mock VM, sponsor/indexer/SDK suites and the web client. Tests cover 50-item planning and rejection of item 51, canonical parent/child ids, caption-only edits, friends keys, owner/audience checks, schema migration/replay, separate media feeds, locked previews, viewer navigation/comment targets, file/hash binding and recovery after a service restart. Frontend builds include the distribution smoke check. Live VPS installation and mainnet upload require the operator's environment and original deployment credentials.
