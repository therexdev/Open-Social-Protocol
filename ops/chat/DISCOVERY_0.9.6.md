# Saved images, group discovery and conversation polish — 0.9.6

This release builds on the deployed 0.9.5 frontend, the shared Mana sponsor and the live-membership chat service. It does not connect feed groups with chat groups or put message content/reactions on chain.

## Install in this order

Use the exact reviewed `feat/akash-image-credits` commit supplied with the frontend ZIP. Use a fresh checkout, not the directory of a running service. Keep the existing frontend until both backend health checks pass.

1. **osp-harbinger:** run `sudo bash ops/chat/update-discovery.sh` from this checkout. It builds while chat is running, backs up application code, updates chat/SDK/protobuf modules and briefly restarts `osp-chat`. Database, keys, R2 and sponsor configuration are retained. Verify `groupAdmissionSupport: 1` at `http://127.0.0.1:8792/healthz`. This service works with both the old and upgraded contract. The existing sponsor and account services need no update.
2. **osp-harbinger:** run `sudo bash ops/chat/upgrade-discovery-contract.sh` from the same checkout. It privately prompts for the original `OSP_MAINNET_CONTRACT_SEED` and `KOINOS_MAINNET_DEPLOYER_WIF`. Paste values only at those hidden prompts, never into chat or a command argument. It derives and verifies the existing chat contract `1J7FY3j9vWRXBF4yUrtPNoDnJWAWdBXXci` and its identity contract before simulating or uploading. It upgrades only chat-group bytecode/ABI, retaining existing storage, groups and permissions. It then restarts the compatible service. Verify `groupDiscoveryVersion: 1` and `funding: "shared-sponsor"` at `https://sponsor.opensocial.online/api/chat/v1/health`.
3. **koinos-scheduler:** install the accompanying KAI gallery release using `sudo /usr/bin/node deploy/koin-mainnet/update-image-gallery.js` from its exact reviewed checkout of `therexdev/kai`. It extends installed catalog release `60d228811c7463de7a09eb413d0e75406abdd63d`. Follow `deploy/koin-mainnet/IMAGE_GALLERY.md` there. Verify `imageGalleryVersion: 1` at `https://credits.koinosai.com/open-social/capabilities`.
4. Upload the **contents** of the 0.9.6 frontend ZIP to the existing website root, with `index.html` directly in that root. Include `.htaccess` if your host uses Apache. Preserve hosting configuration. Reload once and verify version 0.9.6. Open tabs/PWA windows need this one-time reload before participating in groups that enable the new discovery policy; older clients cannot verify its new permission proof.

The installation has brief service restarts. Routine membership changes do not restart anything: existing authorized members keep sending, receiving and reacting while a newcomer's access is confirmed. New members receive future messages after confirmation, and only in channels their permissions allow.

## Recovery

If an earlier installer stopped with `cannot stat '/opt/osp-chat/packages/proto/src'`, it stopped during staging, before changing the running service. Fetch the corrected release and rerun `update-discovery.sh` before the contract step. Protobuf schemas are in `osp/`; compiled-only installations need no source directories. The installer stages and backs up optional sources only when they are already installed.

The contract upload stores its exact signed transaction in `/var/lib/osp-chat-deployment-progress/chat-discovery/mainnet.json` before broadcasting. If confirmation takes longer, retain that file and rerun the same script from the same release; it reconciles the same transaction instead of replacing its nonce. Do not delete the checkpoint or deploy a new chat contract. After a version 2 contract upgrade, retain a service that understands version 2; the old version 1-only service cannot be restored. The generated application rollback script refuses a downgrade once an upgrade checkpoint exists.

KAI retains its existing clean drain, writer locks and billing safeguards. If that updater stops, retain its deployment plan and inspect service status. Do not force-kill the writer, restore an older database or run a competing updater. The update does not change FLUX pricing, credit charging, payments, recovery anchors or API keys.

## Using the features

- **KAI → Images → Saved images:** new generated results are automatically saved to the account across devices until deleted. Open an image for its prompt, Share to post, Use prompt, Download or Delete. Sharing attaches a PNG to the regular composer, where description, poll and audience remain editable. It does not generate again, spend credits or publish without pressing Post.
- Gallery data is encrypted at rest on the KAI server and account-scoped; this is not end-to-end encryption. There is no automatic gallery expiry. Deleting a saved image does not delete published posts or rewrite historical backups. A tombstone prevents a generation retry from recreating a deleted gallery entry. The latest older image can be imported only while its original charged provider result remains recoverable; expired older results cannot be reconstructed.
- **Group info → Group, members & tags → Access:** Discoverable and Join links are separate, off by default. Choose automatic joining or owner approval. Public previews contain the group name, description, picture and member count. Message history, members and restricted channels do not appear in search.
- **Group info → Join links & requests:** create, copy, replace or revoke a link; approve or decline waiting requests. New members receive no tags. Custom tags, individual permissions and channel names continue to work. Existing block rules apply. Links open login first when needed, then return to the invitation.
- The new up-arrow send control retains textarea focus. A decorative bubble moves into the queued message without changing delivery. Closing the keyboard or interacting during the animation settles it into its final location. Reduced-motion users get immediate placement. Conversation lists scroll inside the visible mobile viewport.

## Validation

The offline frontend suite passed 987 existing/updated checks; the additional saved-gallery-to-post-composer test also passed. The mainnet production build and sign-in smoke checks passed. Chat service tests cover delayed admission while existing members keep chatting, restricted history, hidden/revoked links, blocks, manual requests and repeat voluntary returns. Sponsor tests cover the new admission countersignature through the unchanged sponsor. The actual chat-group WASM tests reject escalated roles/permissions, forged admission signatures and unrelated membership edits. Type checks passed for web, chat, SDK and scripts; both installer shell files passed syntax checks.

Browser checks used the real UI components with local fixture accounts at desktop, 390px and 320px widths, including a simulated keyboard viewport change. Focus and document dimensions were verified. No real paid generation or mainnet transaction was submitted during tests. Real iOS/Android keyboard behavior and live cross-device delivery should be checked after installation.

Run `python3 ops/chat/test-update-discovery.py` to test the installer in temporary directories with mocked Docker, network and systemd commands. It covers the real protobuf directory layout, compiled-only installations, staging failure before any service stop, and restoration after an activation failure with or without optional sources.
