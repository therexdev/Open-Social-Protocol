import { archiveClip } from "../media/clipArchive";
import { acceptPublication, readPublicationJob, handoffPublication } from "../../api/publicationJobs";
import { mediaStorageEndpoint } from "../../api/mediaStorage";
import { stagePhoto, stagedPhotoOperation, archivePhoto } from "./archivePhoto";
import { usesExternalMedia } from "../../api/mediaStorage";
import { uploadPostText } from "../../api/postText";
/** Publication transport; UI may wait for it or run it in the background. */
import { AUDIENCE, LIFECYCLE, MUSIC_CHUNK_BYTES, Provider, requirePhotoLibrary, waitForInclusion, type ProtocolClient } from "@osp/sdk";
import type { KeyVerifier } from "../../api/keystore";
import type { PaymentPreference } from "../../stores/settings";
import { ActionError, submitAction, type SubmitContext, type SubmitOptions } from "../../tx/submit";
import { bytesOf, toBase64url } from "../../util/bytes";
import type { DraftRecord, Session } from "../../vault/store";
import { removeDraft, saveDraft } from "./drafts";
import { PublishError, buildCollectionPlan, currentEpoch, findExistingPost, type MediaAttachment, type PublishIndexer, type PublishPlan } from "./publish";
import type { IndexerClient } from "../../api/indexer";
import { mediaForVisibility } from "./mediaVisibility";
export interface PublishOutcome {
  /** base64url post id. */
  postId: string;
  txId?: string;
  /** True when the idempotency key already had a post (no new transaction). */
  reconciled: boolean;
}

export interface PublishRequest {
  draft: DraftRecord;
  media?: MediaAttachment[];
}

export interface PublishDeps {
  session: Session;
  protocol: ProtocolClient;
  indexer: PublishIndexer & Partial<Pick<IndexerClient, "photoChunks">>;
  payment: PaymentPreference;
  verify?: KeyVerifier;
  /** Injectable for tests; defaults to submitAction. */
  submit?: (ctx: SubmitContext, operations: PublishPlan["operations"], options: SubmitOptions) => ReturnType<typeof submitAction>;
  background?: boolean;
  assertActive?: () => void;
  onProgress?: (draftId: string, progress: PublishProgress | undefined) => void;
}
export interface PublishProgress {
  stage: "preparing" | "uploading" | "publishing" | "server";
  uploadedBytes: number;
  totalBytes: number;
}
class PublicationRejectedError extends PublishError {}

export async function planDraft(deps: PublishDeps, request: PublishRequest): Promise<PublishPlan> {
  if (request.draft.audience === AUDIENCE.CUSTOM || request.draft.galleryOnly || request.draft.collectionId) await requirePhotoLibrary(deps.protocol);
  if (request.draft.quote) {
    const feature = await deps.protocol.reads.publications.get_library_version({});
    if (feature?.quote_reference_version !== 1) throw new PublishError("Sharing is waiting for the network upgrade. Your draft is saved; nothing was published.");
  }
  if (request.draft.quote && !request.draft.edit) {
    const source = (await deps.protocol.reads.publications.get_post({ post_id: bytesOf(request.draft.quote.postId) }))?.value;
    if (!source || source.state !== LIFECYCLE.ACTIVE || source.audience !== AUDIENCE.EVERYONE || source.collection_id?.length) throw new PublishError("Only available public posts can be shared. Nothing was published.");
    if (toBase64url(source.latest_version) !== request.draft.quote.version) throw new PublishError("The shared post changed. Open it again to review its latest version before sharing.");
  }
  const audience = request.draft.audience === AUDIENCE.CUSTOM ? AUDIENCE.CUSTOM : request.draft.audience === AUDIENCE.FRIENDS ? AUDIENCE.FRIENDS : AUDIENCE.EVERYONE;
  const plan = await buildCollectionPlan({
    ...(usesExternalMedia(deps.protocol) && { hostText: (text: string, encrypted: boolean) => uploadPostText(
      { client: deps.protocol, signer: deps.session.identity.signer, payment: deps.payment }, deps.session.identity.account, text, encrypted, deps.assertActive) }),
    chain: deps.protocol,
    indexer: deps.indexer,
    me: deps.session.identity,
    keys: deps.session.keys,
    text: request.draft.text,
    linkPreview: request.draft.linkPreview,
    quote: request.draft.quote,
    ...(request.draft.poll && { poll: request.draft.poll }),
    audience,
    selectedAccounts: request.draft.selectedAccounts,
    replyGuard: request.draft.replyGuard,
    collectionId: request.draft.collectionId,
    galleryOnly: request.draft.galleryOnly,
    ...(request.draft.edit?.mediaParent && {mediaParent:bytesOf(request.draft.edit.mediaParent),mediaKind:request.draft.edit.mediaKind,mediaFollowParent:request.draft.edit.mediaFollowParent}),
    ...(request.draft.edit?.mediaItems?.length && {mediaItems:request.draft.edit.mediaItems.map(bytesOf)}),
    ...((request.media ?? request.draft.media) && { media: request.media ?? request.draft.media!.map(m => ({ ...m, contentHash: bytesOf(m.contentHash) })) }),
    ...(request.draft.replyTo && { replyTo: request.draft.replyTo }),
    ...(request.draft.edit && { edit: request.draft.edit }),
    attemptId: request.draft.attemptId,
    createdAt: request.draft.createdAt,
    ...(deps.verify && { verify: deps.verify }),
  });
  const attachments = request.media ?? request.draft.media?.map(m => ({ ...m, contentHash:bytesOf(m.contentHash) })) ?? [];
  const archiveOps = [];
  for (const item of attachments) {
    for (const media of [ ...(item.videoPoster ? [{...item.videoPoster,contentHash:bytesOf(item.videoPoster.contentHash)}] : []), item ]) {
      const operation = await stagedPhotoOperation(media,deps.protocol,deps.session.identity.account);
      if (operation) archiveOps.push(operation);
    }
  }
  return { ...plan,operations:[...archiveOps,...plan.operations] };
}

async function completeDraft(deps: PublishDeps, draft: DraftRecord, outcome: PublishOutcome): Promise<PublishOutcome> {
  const p = draft.publication;
  for (const child of p?.childKeys ?? []) await deps.session.keys.put({author:draft.account,audienceId:child.audienceId ? bytesOf(child.audienceId) : new Uint8Array(0),epoch:child.epoch},bytesOf(child.key),{recipients:child.recipients});
  if (draft.audience !== AUDIENCE.EVERYONE && p) {
    const ref = { author: draft.account, audienceId: p.audienceId ? bytesOf(p.audienceId) : new Uint8Array(0), epoch: p.epoch };
    if (p.epochKey) await deps.session.keys.put(ref, bytesOf(p.epochKey), { recipients: [draft.account, ...p.recipients] });
    else if (p.recipients.length) await deps.session.keys.addRecipients(ref, p.recipients);
  }
  if (deps.background) await saveDraft(deps.session, { ...draft, media: draft.media?.map(({ archiveBytes, videoPoster, ...reference }) => reference), state: "published", lastError: undefined,
    publication: { postId: outcome.postId, contentHash: p?.contentHash ?? "", epoch: p?.epoch ?? 0, recipients: [], txId: outcome.txId ?? p?.txId }, updatedAt: Date.now() });
  else await removeDraft(deps.session, draft.id);
  return outcome;
}

/** Reconcile ledger outcomes and exact signed handoffs without rebuilding content. */
export async function reconcileDraft(deps: PublishDeps, draft: DraftRecord): Promise<PublishOutcome | undefined> {
  const existing = await findExistingPost(deps.protocol, draft.account, draft.attemptId);
  if (existing) return completeDraft(deps, draft, { postId: toBase64url(existing), reconciled: true });
  // RPC nodes can briefly disagree while an edit confirms. A matching version
  // and fingerprint prove our saved payload landed even if the attempt lookup
  // has not caught up. A version number alone could belong to another editor.
  if (draft.edit && draft.publication?.postId === draft.edit.postId && draft.publication.contentHash) {
    const record = (await deps.protocol.reads.publications.get_post({ post_id: bytesOf(draft.edit.postId) }))?.value;
    if (record?.author === draft.account && record.state === LIFECYCLE.ACTIVE &&
        record.version_count === draft.edit.versionNumber && toBase64url(record.latest_version) === draft.publication.contentHash)
      return completeDraft(deps, draft, { postId: draft.edit.postId, txId: draft.publication.txId, reconciled: true });
  }
  if (!draft.serverJob && draft.publication?.signedTransaction && draft.media?.some(item => item.stagedUpload || item.videoPoster?.stagedUpload)) {
    const endpoint=mediaStorageEndpoint(deps.protocol)?.replace(/\/v1\/media\/?$/, "") + "/v1/publication-jobs";
    if (endpoint.startsWith("https://")) {
      const uploads=draft.media.flatMap(item=>[item.stagedUpload,item.videoPoster?.stagedUpload]).filter(Boolean);
      const serverJob=await acceptPublication(endpoint,draft.publication.signedTransaction,uploads);
      draft={...draft,serverJob};await saveDraft(deps.session,draft);
    }
  }
  if (draft.serverJob) {
    const state = await readPublicationJob(draft.serverJob);
    if (state.state === "review") {
      await saveDraft(deps.session,{...draft,state:"failed",serverJob:undefined,publication:{...draft.publication!,operations:undefined,signedTransaction:undefined,txId:undefined},lastError:state.error});
      throw new PublicationRejectedError(state.error ?? "Review this saved publication before retrying.");
    }
    if (state.state !== "published") return undefined;
  }
  const txId = draft.publication?.txId;
  if (txId && (draft.state === "unknown" || draft.state === "submitting")) {
    const provider = deps.protocol.provider;
    let included;
    try { included = provider instanceof Provider ? await waitForInclusion(provider, txId, 1500) : await provider.wait(txId, "byTransactionId", 1500); }
    catch { return undefined; }
    const blocks = await provider.getBlocksById([included.blockId], { returnBlock: false, returnReceipt: true });
    const receipt = blocks.block_items.find(b => b.block_id === included.blockId)?.receipt?.transaction_receipts?.find(r => r.id === txId);
    if (receipt?.reverted && !receipt.rpc_error) {
      await saveDraft(deps.session, { ...draft, state: "failed", updatedAt: Date.now(), publication: { ...draft.publication!, operations: undefined },
        lastError: "The network rejected this post. Your text is saved; review it before trying again." });
      throw new PublicationRejectedError("The network rejected this post. Your text is saved; review it before trying again.");
    }
  }
  return undefined;
}

/**
 * Spec 7: every attempt has a persisted local record before anything is signed or broadcast, so
 * a reload mid-submit leaves a "submitting" draft whose retry checks the chain first instead of
 * publishing a second post.
 */
export async function publishDraft(deps: PublishDeps, request: PublishRequest, prepared?: PublishPlan): Promise<PublishOutcome> {
  const { session, protocol } = deps;
  const me = session.identity;
  deps.assertActive?.();
  let draft = request.draft;
  // A retried attempt must first ask the chain whether the key already produced a post.
  if (draft.state !== "draft") {
    const existing = await reconcileDraft(deps, draft);
    if (existing) return existing;
  }
  // An uncertain attempt must keep its exact encrypted payload and reading key.
  // Rebuilding it could replace the key while the original transaction confirms.
  let audienceChanged = false;
  const checkThread = async () => {
    let parentId = draft.replyTo;
    if (draft.edit) {
      const record = (await protocol.reads.publications.get_post({ post_id: bytesOf(draft.edit.postId) }))?.value;
      if (!record || record.author !== draft.account || toBase64url(record.latest_version) !== draft.edit.previousVersion || record.version_count + 1 !== draft.edit.versionNumber)
        throw new PublishError("This post changed after the editor opened. Your draft is saved. Open the latest version before editing again.");
      if (record.collection_id?.length && draft.audience !== AUDIENCE.CUSTOM) throw new PublishError("Space posts must keep their space's private audience.");
      audienceChanged = record.audience !== undefined && record.audience !== draft.audience;
      if (audienceChanged) {
        const support = await protocol.reads.publications.get_library_version({});
        if (support?.post_visibility_version !== 1) throw new PublishError("Changing Public or Private needs the post visibility network upgrade. Your edit is saved; nothing was published.");
      }
      parentId = record.reply_to?.length ? toBase64url(record.reply_to) : undefined;
    }
    if (!parentId) return;
    const parent = (await protocol.reads.publications.get_post({ post_id: bytesOf(parentId) }))?.value;
    if (!parent || parent.state !== LIFECYCLE.ACTIVE) throw new PublishError("This thread is no longer available.");
    if (parent.audience === AUDIENCE.EVERYONE) return;
    if (draft.audience === AUDIENCE.EVERYONE) throw new PublishError("Replies in a private thread must stay private.");
    const guard = draft.replyGuard;
    const ownFriends = draft.edit && draft.audience === AUDIENCE.FRIENDS && parent.audience === AUDIENCE.FRIENDS && parent.author === draft.account;
    if (draft.replyTo !== parentId || !guard || (draft.audience !== AUDIENCE.CUSTOM && !ownFriends) || toBase64url(parent.latest_version) !== guard.parentHash ||
        (parent.audience === AUDIENCE.FRIENDS && (await currentEpoch(protocol, parent.author)) !== guard.friendsEpoch))
      throw new PublishError("The readers of this thread changed. Reopen the original post to compose a new private reply.");
  };
  try { await checkThread(); }
  catch (error) {
    // Confirmation can arrive between the initial attempt lookup and this
    // version check. Resolve the saved edit before reporting a stale editor.
    if (draft.edit && draft.publication?.contentHash) {
      const existing = await reconcileDraft(deps, draft);
      if (existing) return existing;
    }
    throw error;
  }
  if (audienceChanged && !draft.publication?.operations) {
    const media = request.media ?? draft.media?.map(m => ({ ...m, contentHash: bytesOf(m.contentHash) })) ?? [];
    const context={client:protocol,signer:me.signer,payment:deps.payment};
    const converted:MediaAttachment[]=[];
    for(const item of media){
      let next=draft.edit?.mediaItems?.length&&item.followParent===false?item:(await mediaForVisibility([item],draft.audience!==AUDIENCE.EVERYONE,context,deps.indexer,draft.account,deps.assertActive))[0]!;
      if(next.archiveBytes&&next.url.startsWith("osp-photo://")&&usesExternalMedia(protocol))next=await stagePhoto(next,context,draft.account,deps.assertActive ?? (()=>{}));
      converted.push(next);
    }
    draft = { ...draft, media: converted.map(m => ({ ...m, contentHash: toBase64url(m.contentHash) })), updatedAt: Date.now() };
    await saveDraft(session, draft);
    request = { ...request, draft, media: converted };
  }
  const saved = draft.publication;
  const built = (audienceChanged ? undefined : prepared) ?? (saved?.operations ? {
    operations: saved.operations, postId: bytesOf(saved.postId), contentHash: bytesOf(saved.contentHash),
    audience: draft.audience, epoch: saved.epoch, ...(saved.audienceId && { audienceId: bytesOf(saved.audienceId) }), recipients: saved.recipients,
    ...(saved.epochKey && { epochKey: bytesOf(saved.epochKey) }),
  } : await planDraft(deps, request));
  const label = request.draft.edit ? "Saving your edit" : request.draft.replyTo ? "Posting your reply" : "Publishing your post";
  const submit = deps.submit ?? submitAction;
  draft = { ...draft, state: "submitting", updatedAt: Date.now(), publication: {
    ...(saved?.childKeys && {childKeys:saved.childKeys}),
    ...("children" in built && built.children && { childKeys: built.children.filter(child => child.epochKey).map(child => ({audienceId:child.audienceId ? toBase64url(child.audienceId) : undefined,epoch:child.epoch,key:toBase64url(child.epochKey!),recipients:[draft.account,...child.recipients]})) }),
    ...(built.audienceId && { audienceId: toBase64url(built.audienceId) }),
    postId: toBase64url(built.postId), contentHash: toBase64url(built.contentHash), epoch: built.epoch,
    ...(built.epochKey && { epochKey: toBase64url(built.epochKey) }), recipients: built.recipients, operations: built.operations,
  } };
  await saveDraft(session, draft);
  try {
  const uploads = (request.media ?? draft.media?.map(m => ({ ...m, contentHash: bytesOf(m.contentHash) })) ?? [])
    .flatMap(m => [...(m.videoPoster ? [{ ...m.videoPoster, contentHash: bytesOf(m.videoPoster.contentHash) }] : []), m]).filter(m => m.archiveBytes);
  const totalBytes = uploads.reduce((n, m) => n + m.size, 0);
  let uploadedBytes = 0;
  for (const media of uploads) {
    const ctx = { client: protocol, signer: me.signer, payment: deps.payment };
    const report = (bytes: number) => deps.onProgress?.(draft.id, { stage: "uploading", uploadedBytes: uploadedBytes + bytes, totalBytes });
    report(0);
    if (media.url.startsWith("osp-clip://")) await archiveClip(media, ctx, me.account, deps.assertActive, (received, total) => report(received >= total ? media.size : Math.min(media.size, received * MUSIC_CHUNK_BYTES)));
    else await archivePhoto(media, ctx, me.account, deps.assertActive, report);
    uploadedBytes += media.size;
  }
    deps.onProgress?.(draft.id, { stage: "publishing", uploadedBytes: totalBytes, totalBytes });
    const result = await submit({ client: protocol, signer: me.signer, payment: deps.payment }, built.operations, {
      label,
      ...(mediaStorageEndpoint(protocol) && (request.media ?? draft.media)?.some(item => item.stagedUpload || item.videoPoster?.stagedUpload) && { signedTransport: async (transaction, sponsorEndpoint) => {
        const endpoint = mediaStorageEndpoint(protocol)!.replace(/\/v1\/media\/?$/, "") + "/v1/publication-jobs";
        if (sponsorEndpoint && new URL(sponsorEndpoint).origin !== new URL(endpoint).origin) throw new PublishError("Select this hosting service's sponsor to finish the publication in the background.");
        const uploads = (request.media ?? draft.media ?? []).flatMap(item => [item.stagedUpload,item.videoPoster?.stagedUpload]).filter(Boolean);
        return handoffPublication(endpoint,transaction,uploads,async job => {
          draft = {...draft,serverJob:job,lastError:undefined}; await saveDraft(session,draft);
          deps.onProgress?.(draft.id,{stage:"server",uploadedBytes:totalBytes,totalBytes});
        });
      } }),
      success: request.draft.edit ? "Edit saved" : request.draft.replyTo ? "Reply posted" : "Post published",
      quietProgress: deps.background,
      deferUnsentRetry: deps.background,
      beforeBroadcast: async transaction => {
        deps.assertActive?.();
        if (!transaction.id) throw new PublishError("Could not save this post's transaction ID.");
        draft = { ...draft, publication: { ...draft.publication!, txId: transaction.id, signedTransaction: transaction } };
        await saveDraft(session, draft);
      },
      beforeSubmit: async () => {
        deps.assertActive?.();
        await checkThread();
        if (built.audience === AUDIENCE.FRIENDS && await currentEpoch(protocol, me.account) !== built.epoch) {
          throw new PublishError("Your private-post audience changed after this preview. Review the post again so removed friends do not receive it.");
        }
      },
    });
    return await completeDraft(deps, draft, { postId: toBase64url(built.postId), ...(result.transaction.id && { txId: result.transaction.id }), reconciled: false });
  } catch (error) {
    // A retry may race with the first transaction's confirmation. Reconcile its
    // original payload before reporting a duplicate-key rejection as a failure.
    try { const existing = await reconcileDraft(deps, draft); if (existing) return existing; } catch (recoveryError) {
      if (recoveryError instanceof PublicationRejectedError) throw recoveryError;
      // Keep the saved attempt when its status cannot be read.
    }
    const cause = error instanceof ActionError ? error.cause : error;
    const unknown = cause instanceof Error && cause.name === "TransactionOutcomeUnknownError";
    await saveDraft(session, {
      ...draft,
      updatedAt: Date.now(),
      state: unknown || draft.serverJob ? "unknown" : "failed",
      ...(!unknown && !draft.serverJob && { publication: { ...draft.publication!, operations: undefined } }),
      lastError: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}
