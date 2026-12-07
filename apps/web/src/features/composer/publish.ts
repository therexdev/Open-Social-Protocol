/**
 * Builds the operations for a publication (spec sections 2, 5, 6):
 *  - everyone: suite-0 envelope, `publish`;
 *  - friends: read relationships.get_audience for the epoch, reuse the trusted epoch key (cached
 *    here or recovered from chain history and verified) or create one, seal it to every active
 *    friend who does not hold it yet (+ self for a new key) and submit
 *    [distribute_keys..., publish] in ONE transaction.
 * Who is a friend and which encryption key they use comes from the chain; the indexer only
 * supplies the candidate list (spec section 1). The idempotency key derives from a persisted
 * attempt id; callers never republish blindly (see `findExistingPost`).
 */
import {
  AUDIENCE,
  utf8,
  type CollectionRecord,
  type Deployment,
  parseClipLocation,
  hostedFileUrl,
  validatePoll,
  type PollDefinition,
  LIMITS,
  LONG_POST_FALLBACK,
  validatePostText,
  RELATIONSHIP_STATUS,
  buildKeyPackageSets,
  contentHash as sha256Envelope,
  encodeContent,
  encryptContent,
  idempotencyKey,
  newEpochKey,
  postId as computePostId,
  type Content,
  type DistributeKeysArgs,
  type MediaRefInput,
  type OperationJson,
  type PublishArgs,
  type Recipient,
  type Rng,
  readMediaResponse,
  wrapMediaKey,
  ipfsCid,
} from "@osp/sdk";
import type { KeySource, KeyStore, KeyVerifier } from "../../api/keystore";
import { bytesOf, fromHex, toBase64url } from "../../util/bytes";

/** The parts of ProtocolClient the composer needs (mockable). */
export interface PublishChain {
  deployment: Deployment;
  chainId: string;
  ops: {
    publications: {
      publish(args: PublishArgs): Promise<OperationJson>;
      distribute_keys(args: DistributeKeysArgs): Promise<OperationJson>;
    };
  };
  reads: {
    relationships: {
      get_audience(args: { account: string }): Promise<{ value?: { epoch: number } } | undefined>;
      get_relationship(args: { a: string; b: string }): Promise<{ value?: { status: number } } | undefined>;
    };
    publications: {
      get_collection?(args: { id: Uint8Array }): Promise<{ value?: CollectionRecord } | undefined>;
      get_poll?(args: { post_id: Uint8Array }): Promise<{ now: string } | undefined>;
      get_author_state(args: { author: string }): Promise<{ value?: { next_sequence: string } } | undefined>;
      get_post_by_idempotency_key(args: { author: string; idempotency_key: Uint8Array }): Promise<{ value?: { post_id: Uint8Array } } | undefined>;
    };
    identity: { get_identity(args: { account: string }): Promise<{ value?: { encryption_key: Uint8Array; key_version: number } } | undefined> };
  };
}

/** The parts of IndexerClient the composer needs (mockable): candidate friends and our sealed keys. */
export interface PublishIndexer extends KeySource {
  graph(account: string): Promise<{ friends: Array<{ account: string }> }>;
}

export interface PublishIdentity {
  account: string;
  seed: Uint8Array;
  encryption: { secretKey: Uint8Array; publicKey: Uint8Array; keyVersion: number };
}

export interface PublishInput {
  friendsKey?: { epoch: number; key: Uint8Array };
  sequenceOverride?: string;
  mediaParent?: Uint8Array;
  mediaItems?: Uint8Array[];
  mediaFollowParent?: boolean;
  mediaKind?: number;
  externalRef?: string;
  forecastResolution?: import("@osp/sdk").PublishArgs["forecast_resolution"];
  linkPreview?: import("../links/LinkPreview").LinkMetadata | null;
  quote?: { postId: string; version: string };
  hostText?: (text: string, encrypted: boolean) => Promise<string>;
  replyGuard?: { parentHash: string; friendsEpoch?: number };
  poll?: PollDefinition;
  chain: PublishChain;
  indexer: PublishIndexer;
  me: PublishIdentity;
  keys: KeyStore;
  text: string;
  audience: typeof AUDIENCE.EVERYONE | typeof AUDIENCE.FRIENDS | typeof AUDIENCE.CUSTOM;
  selectedAccounts?: string[];
  collectionId?: string;
  galleryOnly?: boolean;
  media?: MediaAttachment[];
  /** base64url post id of the parent for replies. */
  replyTo?: string;
  /** New version of an existing post. */
  edit?: { postId: string; previousVersion: string; versionNumber: number };
  /** Persisted 16-byte attempt id (hex or bytes). */
  attemptId: Uint8Array | string;
  /** Verifies on chain a sealed key the indexer serves before it is reused (keyProvenance.ts). */
  verify?: KeyVerifier;
  lang?: string;
  createdAt?: number;
  rng?: Rng;
}

export interface MediaAttachment {
  sourcePostId?: string;
  child?: { postId:string;previousVersion:string;versionNumber:number;audience:number;caption:string;selectedAccounts:string[];followParent:boolean;mediaKind:number;mediaHash:string;altText?:string };

  id?: string;
  caption?: string;
  audience?: number;
  selectedAccounts?: string[];
  followParent?: boolean;
  hostedUri?: string;
  stagedUpload?: { id: string; token: string; hash: string; size: number };

  /** Preview is archived with the clip; its key stays in the enclosing post. */
  videoPoster?: { hostedUri?: string; stagedUpload?: MediaAttachment["stagedUpload"]; url: string; mime: string; size: number; contentHash: string; archiveBytes?: string; encryption?: { key: string; nonce: string } };
  /** Prepared ciphertext persisted only inside the encrypted publication draft. */
  archiveBytes?: string;
  durationMs?: number;
  gzipOriginalSize?: number;
  url: string;
  mime: string;
  size: number;
  /** sha256 of the fetched bytes. */
  contentHash: Uint8Array;
  altText?: string;
  /** Local-only secret material. Persisted only in the encrypted draft, never outer refs. */
  encryption?: { key: string; nonce: string };
}

export interface PublishPlan {
  operations: OperationJson[];
  postId: Uint8Array;
  contentHash: Uint8Array;
  idempotencyKey: Uint8Array;
  audience: number;
  epoch: number;
  audienceId?: Uint8Array;
  sequence: string;
  versionNumber: number;
  envelopeBytes: number;
  /** Set when the plan creates a new epoch key; store it after a successful submit. */
  epochKey?: Uint8Array;
  /** Friends who receive a sealed copy of the epoch key in this transaction (self excluded). */
  recipients: string[];
  children?: PublishPlan[];
  /** Friends without a registered encryption key (they cannot receive the key). */
  skipped: string[];
}

export class PublishError extends Error {
  override name = "PublishError";
}

/** Bytes an envelope will occupy for `content` (exact for suite 0, upper bound for suite 1). */
export function estimateEnvelopeBytes(content: Content, encrypted: boolean): number {
  const plain = encodeContent(content).length;
  // suite 1: payload tag (16) + nonce (24) + wrapped key (32 + 16) + wrap nonce (24) + field headers.
  return encrypted ? plain + 16 + 24 + 48 + 24 + 16 : plain + 8;
}

export function buildContent(input: Pick<PublishInput, "text" | "media" | "lang" | "createdAt" | "linkPreview" | "externalRef">, contentKey?: Uint8Array): Content {
  const content: Content = { version: 1, text: input.text, mime: "text/plain" };
  if (input.externalRef) content.external_ref = input.externalRef;
  if (input.linkPreview !== undefined && !input.media?.length) content.link_preview = JSON.stringify(input.linkPreview);
  if (input.lang) content.lang = input.lang;
  if (input.createdAt) content.created_at = String(input.createdAt);
  if (input.media && input.media.length > 0) {
    content.media = input.media.map((m) => ({
      content_hash: m.contentHash,
      mime: m.mime,
      size: String(m.size),
      locations: [m.url],
      ...(m.altText && { alt_text: m.altText }),
      ...(m.videoPoster && { poster: {
        content_hash: bytesOf(m.videoPoster.contentHash), mime: m.videoPoster.mime, size: String(m.videoPoster.size), locations: [m.videoPoster.url],
        ...(m.videoPoster.encryption && { nonce: bytesOf(m.videoPoster.encryption.nonce), wrapped_key: contentKey ? wrapMediaKey(bytesOf(m.videoPoster.encryption.key), contentKey, bytesOf(m.videoPoster.contentHash)) : new Uint8Array(73) }),
      } }),
      ...(m.encryption && { nonce: bytesOf(m.encryption.nonce), wrapped_key: contentKey ? wrapMediaKey(bytesOf(m.encryption.key), contentKey, m.contentHash) : new Uint8Array(73) }),
    }));
  }
  return content;
}

function mediaRefs(media: MediaAttachment[] | undefined): MediaRefInput[] {
  return (media ?? []).map((m) => ({ content_hash: m.contentHash, mime: m.mime, size: String(m.size), locations: [m.url] }));
}

const CHAIN_UNREACHABLE = "The network could not confirm your friends list, so the post was not sent. Check the RPC endpoints in Settings and try again.";

/**
 * Every active friend with the encryption key the chain records for them. The indexer only
 * proposes candidates: each is confirmed with relationships.get_relationship and keyed from
 * identity.get_identity, so a wrong or hostile indexer cannot add a reader or swap a key.
 * Fails closed when the chain cannot be consulted.
 */
export async function collectRecipients(input: Pick<PublishInput, "chain" | "indexer" | "me">): Promise<{ recipients: Recipient[]; skipped: string[] }> {
  let candidates: string[];
  try {
    const graph = await input.indexer.graph(input.me.account);
    candidates = [...new Set(graph.friends.map((f) => f.account))];
  } catch (error) {
    throw new PublishError(`Your friends list could not be loaded from the indexer (${error instanceof Error ? error.message : String(error)}). The post was not sent.`);
  }
  const recipients: Recipient[] = [];
  const skipped: string[] = [];
  for (const friend of candidates) {
    if (friend === input.me.account) continue;
    let status: number | undefined;
    try {
      status = (await input.chain.reads.relationships.get_relationship({ a: input.me.account, b: friend }))?.value?.status;
    } catch {
      throw new PublishError(CHAIN_UNREACHABLE);
    }
    if (status !== RELATIONSHIP_STATUS.ACTIVE) continue; // not a friend according to the chain
    let record: { encryption_key: Uint8Array; key_version: number } | undefined;
    try {
      record = (await input.chain.reads.identity.get_identity({ account: friend }))?.value;
    } catch {
      throw new PublishError(CHAIN_UNREACHABLE);
    }
    if (record && record.encryption_key.length === LIMITS.keyBytes) recipients.push({ address: friend, publicKey: record.encryption_key, keyVersion: record.key_version || 1 });
    else skipped.push(friend);
  }
  return { recipients, skipped };
}

function addressOf(recipient: Recipient): string {
  return typeof recipient.address === "string" ? recipient.address : toBase64url(recipient.address);
}

/** The author's current friends-audience epoch from the chain (0 when never rotated). */
export async function currentEpoch(chain: PublishChain, account: string): Promise<number> {
  const audience = await chain.reads.relationships.get_audience({ account });
  return audience?.value?.epoch ?? 0;
}

export async function buildPublishPlan(input: PublishInput): Promise<PublishPlan> {
  if (input.poll) {
    validatePoll(input.poll);
    if (input.audience !== AUDIENCE.EVERYONE || input.replyTo || input.edit) throw new PublishError("Polls require a new public post.");
    // Older contracts ignore unknown protobuf fields: verify support before publishing.
    const support = await input.chain.reads.publications.get_poll?.({ post_id: new Uint8Array(32) });
    if (!support?.now || support.now === "0") throw new PublishError("This network has not enabled polls yet.");
  }
  const attemptId = typeof input.attemptId === "string" ? fromHex(input.attemptId) : input.attemptId;
  const key = idempotencyKey(input.me.account, attemptId);
  const contentKey = input.audience !== AUDIENCE.EVERYONE ? newEpochKey(input.rng) : undefined;
  for (const media of input.media ?? []) {
    const isClip = media.url.startsWith("osp-clip://") || media.url.startsWith("osp-file:");
    if (media.url.startsWith("osp-clip://")) parseClipLocation(media.url, input.chain.deployment.contracts.publications.address);
    if (media.url.startsWith("osp-file:")) hostedFileUrl(media.url, media.contentHash);
    if (input.audience !== AUDIENCE.EVERYONE && !media.encryption) throw new PublishError("Linked media files are public at their original host. Remove the attachment and attach the file again with private sharing selected.");
    if (input.audience === AUDIENCE.EVERYONE && media.encryption) throw new PublishError("Remove private attachments before changing this post to Public.");
    if (media.encryption) {
      const archived = isClip || media.url.startsWith("ipfs://") || media.url.startsWith("osp-photo://");
      if (!archived || bytesOf(media.encryption.key).length !== 32 || bytesOf(media.encryption.nonce).length !== 24) throw new PublishError("Invalid encrypted attachment.");
      if (media.url.startsWith("ipfs://")) ipfsCid(media.url);
    }
  }
  if (input.quote) {
    if (input.replyTo || input.galleryOnly || bytesOf(input.quote.postId).length !== 32 || bytesOf(input.quote.version).length !== 32) throw new PublishError("Invalid shared post reference.");
  }
  validatePostText(input.text);
  const content = buildContent(input, contentKey);
  if (!content.text?.trim() && !input.media?.length && !input.quote && !input.mediaItems?.length) throw new PublishError("Write something or add a photo first.");
  if ((input.media?.length ?? 0) > LIMITS.maxMediaRefs) throw new PublishError(`At most ${LIMITS.maxMediaRefs} media attachments per post.`);
  const operations: OperationJson[] = [];
  const isEdit = input.edit !== undefined;
  const versionNumber = input.edit?.versionNumber ?? 1;
  const previousVersion = input.edit ? bytesOf(input.edit.previousVersion) : undefined;
  const editPostId = input.edit ? bytesOf(input.edit.postId) : undefined;

  let audienceId: Uint8Array | undefined;
  let epoch = 0;
  let epochKey: Uint8Array | undefined;
  let newKey: Uint8Array | undefined;
  let recipients: string[] = [];
  let skipped: string[] = [];
  if (input.audience === AUDIENCE.FRIENDS && input.friendsKey) { epoch = input.friendsKey.epoch; epochKey = input.friendsKey.key; }
  if (input.audience === AUDIENCE.FRIENDS && !input.friendsKey) {
    epoch = await currentEpoch(input.chain, input.me.account);
    const ref = { author: input.me.account, audienceId: new Uint8Array(0), epoch };
    // The key this account already uses for the epoch: cached and trusted here, or recovered from
    // chain history (through the indexer) and verified on chain. Never an unverified copy.
    const existing = await input.keys.resolveTrusted(ref, input.me, input.indexer, input.verify);
    if (!existing.entry && existing.unverifiable) {
      throw new PublishError("Your existing reading keys could not be verified on the network. Try again when the network is reachable.");
    }
    const collected = await collectRecipients(input);
    skipped = collected.skipped;
    let toSeal: Recipient[];
    if (existing.entry) {
      epochKey = existing.entry.key;
      const holders = new Set(existing.entry.recipients);
      toSeal = collected.recipients.filter((r) => !holders.has(addressOf(r)));
    } else {
      newKey = newEpochKey(input.rng);
      epochKey = newKey;
      toSeal = [{ address: input.me.account, publicKey: input.me.encryption.publicKey, keyVersion: input.me.encryption.keyVersion }, ...collected.recipients];
    }
    recipients = toSeal.map(addressOf).filter((a) => a !== input.me.account);
    if (toSeal.length > 0) {
      const sets = buildKeyPackageSets({ author: input.me.account, epoch, epochKey, recipients: toSeal, ...(input.rng && { rng: input.rng }) });
      for (const set of sets) {
        operations.push(await input.chain.ops.publications.distribute_keys({ author: input.me.account, epoch, packages: set.bytes }));
      }
    }
  }

  if (input.audience === AUDIENCE.CUSTOM) {
    let selected = [...new Set(input.selectedAccounts ?? [])].filter(a => a !== input.me.account);
    epoch = input.edit?.versionNumber ?? 1;
    if (input.collectionId) {
      const collection = (await input.chain.reads.publications.get_collection?.({ id: bytesOf(input.collectionId) }))?.value;
      if (!collection || collection.closed || collection.kind !== 2 || (collection.owner !== input.me.account && !collection.members.includes(input.me.account))) throw new PublishError("You no longer have access to this space.");
      selected = [...new Set([collection.owner, ...collection.members])].filter(a => a !== input.me.account);
      epoch = collection.revision;
    }
    if (selected.length > 50) throw new PublishError("Select at most 50 accounts.");
    // A fresh audience and key for EACH post/version avoids granting unrelated
    // private posts when an individual post is shared later.
    audienceId = sha256Envelope(utf8(`osp/selected/v1:${input.chain.chainId}:${input.me.account}:${toBase64url(attemptId)}`));
    newKey = newEpochKey(input.rng); epochKey = newKey;
    const toSeal: Recipient[] = [{ address: input.me.account, publicKey: input.me.encryption.publicKey, keyVersion: input.me.encryption.keyVersion }];
    for (const account of selected) {
      const record = (await input.chain.reads.identity.get_identity({ account }))?.value;
      if (!record || record.encryption_key.length !== LIMITS.keyBytes) throw new PublishError(`Account ${account} has no registered encryption key. No post was sent.`);
      toSeal.push({address: account, publicKey: record.encryption_key, keyVersion: record.key_version || 1});
    }
    recipients = selected;
    content.share_with = selected;
    for (const set of buildKeyPackageSets({ author: input.me.account, audienceId, epoch, epochKey, recipients: toSeal, ...(input.rng && {rng: input.rng}) })) {
      operations.push(await input.chain.ops.publications.distribute_keys({ author: input.me.account, audience_id: audienceId, epoch, packages: set.bytes }));
    }
  }

  const aad = {
    chainId: input.chain.chainId,
    author: input.me.account,
    ...(editPostId && { postId: editPostId }),
    audience: input.audience,
    ...(audienceId && { audienceId }),
    epoch,
    versionNumber,
  };
  if (input.hostText && content.text && estimateEnvelopeBytes(content, input.audience !== AUDIENCE.EVERYONE) > LIMITS.maxEnvelopeBytes) {
    content.text_ref = await input.hostText(content.text, input.audience !== AUDIENCE.EVERYONE);
    content.text = LONG_POST_FALLBACK;
  }
  const encrypted = input.audience !== AUDIENCE.EVERYONE ? encryptContent({ content, aad, epochKey, contentKey, ...(input.rng && { rng: input.rng }) }) : encryptContent({ content, aad });
  const envelope = encrypted.bytes;
  if (envelope.length > LIMITS.maxEnvelopeBytes) {
    throw new PublishError(`This post is ${envelope.length} bytes; the limit is ${LIMITS.maxEnvelopeBytes}. Shorten it or remove attachments.`);
  }
  const hash = sha256Envelope(envelope);

  let sequence = "0";
  let postId: Uint8Array;
  if (isEdit && editPostId) {
    postId = editPostId;
  } else {
    const state = await input.chain.reads.publications.get_author_state({ author: input.me.account });
    sequence = input.sequenceOverride ?? state?.value?.next_sequence ?? "1";
    if (sequence === "0") sequence = "1";
    postId = computePostId({ chainId: input.chain.chainId, author: input.me.account, sequence, contentHash: hash });
  }

  operations.push(
    await input.chain.ops.publications.publish({
      author: input.me.account,
      ...(input.mediaParent && { media_parent: input.mediaParent, media_follow_parent: input.mediaFollowParent !== false, media_kind: input.mediaKind }),
      ...(input.mediaItems?.length && { media_items: input.mediaItems }),
      ...(input.forecastResolution && { forecast_resolution: input.forecastResolution }),
      ...(input.quote && { quote_post_id: bytesOf(input.quote.postId), quote_version: bytesOf(input.quote.version) }),
      ...(input.poll && { poll: input.poll }),
      post_id: postId,
      ...(previousVersion && previousVersion.length > 0 && { previous_version: previousVersion }),
      ...(!isEdit && { sequence }),
      audience: input.audience,
      ...(audienceId && { audience_id: audienceId }),
      ...(input.collectionId && { collection_id: bytesOf(input.collectionId) }),
      gallery_only: !!input.galleryOnly,
      epoch,
      envelope,
      content_hash: hash,
      ...(input.audience === AUDIENCE.EVERYONE && input.media?.length && { media: mediaRefs(input.media) }),
      ...(input.replyTo && { reply_to: bytesOf(input.replyTo) }),
      ...(input.replyTo && input.replyGuard && { reply_parent_version: bytesOf(input.replyGuard.parentHash), reply_friends_epoch: input.replyGuard.friendsEpoch }),
      idempotency_key: key,
    }),
  );

  return {
    operations,
    postId,
    contentHash: hash,
    idempotencyKey: key,
    audience: input.audience,
    ...(audienceId && { audienceId }),
    epoch,
    sequence,
    versionNumber,
    envelopeBytes: envelope.length,
    ...(newKey && { epochKey: newKey }),
    recipients,
    skipped,
  };
}

/** Spec 7: before retrying, ask the chain whether the idempotency key already produced a post. */
export async function findExistingPost(chain: PublishChain, account: string, attemptId: Uint8Array | string): Promise<Uint8Array | undefined> {
  const id = typeof attemptId === "string" ? fromHex(attemptId) : attemptId;
  const result = await chain.reads.publications.get_post_by_idempotency_key({ author: account, idempotency_key: idempotencyKey(account, id) });
  const found = result?.value?.post_id;
  return found && found.length > 0 ? found : undefined;
}

/** Fetches a media URL and hashes the bytes (requires CORS on the media host). */
export async function attachMediaFromUrl(url: string, fetchFn: typeof fetch = fetch, maxBytes = 50 * 1024 * 1024, signal?: AbortSignal): Promise<MediaAttachment> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new PublishError("Enter a full media URL (https://…).");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new PublishError("Only http(s) media URLs are supported.");
  if (url.length > LIMITS.maxLocationChars) throw new PublishError(`Media URLs are limited to ${LIMITS.maxLocationChars} characters.`);
  let response: Response;
  try {
    response = await fetchFn(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", signal });
  } catch {
    throw new PublishError("The media host does not allow this site to read the file (CORS). Host it elsewhere or paste a link in the text instead.");
  }
  if (!response.ok) throw new PublishError(`The media host answered ${response.status}.`);
  let buffer: Uint8Array;
  try {
    buffer = await readMediaResponse(response, maxBytes, signal);
  } catch (e) {
    throw new PublishError(e instanceof Error && e.message === "Image is too large" ? "The file is too large to attach." : "The media download was interrupted.");
  }
  if (!buffer.length) throw new PublishError("This media file is empty.");
  const digest = sha256Envelope(buffer);
  const mime = (response.headers.get("content-type") ?? "application/octet-stream").split(";")[0]?.trim() || "application/octet-stream";
  return { url, mime, size: buffer.length, contentHash: digest };
}

/** Precompute child envelopes before the parent. Parent linkage lives in signed
 * operation arguments, avoiding a circular hash. All records publish atomically. */
export async function buildCollectionPlan(input: PublishInput): Promise<PublishPlan> {
  const media = input.media ?? [];
  if(input.edit && input.mediaItems?.length) return buildCollectionEditPlan(input);
  if ((media.length < 2 && !media.some(item=>item.caption?.trim()) && !input.text.includes("[[osp-media:")) || input.replyTo || input.edit || input.galleryOnly) return buildPublishPlan(input);
  if (media.length > LIMITS.maxCollectionItems) throw new PublishError("Choose at most 50 attachments.");
  if (input.poll || input.quote) throw new PublishError("Publish this collection separately from a poll or shared post.");
  const support = await (input.chain.reads.publications as PublishChain["reads"]["publications"] & { get_library_version?(): Promise<{ media_collection_version?: number }> }).get_library_version?.();
  if (support?.media_collection_version !== 1) throw new PublishError("Collections are waiting for the Publications network upgrade. Your draft is saved.");
  const state = await input.chain.reads.publications.get_author_state({ author: input.me.account });
  const first = BigInt(state?.value?.next_sequence || "1");
  const children: PublishPlan[] = [];
  let friendsKey = input.friendsKey;
  for (let index = 0; index < media.length; index++) {
    const item = media[index]!, follow = item.followParent !== false;
    const childAudience = follow ? input.audience : item.audience ?? input.audience;
    if (input.collectionId && !follow) throw new PublishError("Space attachments keep the Space audience.");
    if ((childAudience !== AUDIENCE.EVERYONE) !== !!item.encryption) throw new PublishError("The attachment audience changed. Remove and re-upload that attachment for its new audience.");
    children.push(await buildPublishPlan({ ...input, friendsKey, text: item.caption ?? item.altText ?? "", media: [item],
      externalRef: `osp-media:${item.id ?? index}`, linkPreview: null, audience: childAudience as PublishInput["audience"],
      selectedAccounts: follow ? input.selectedAccounts : item.selectedAccounts,
      attemptId: sha256Envelope(utf8(`${typeof input.attemptId === "string" ? input.attemptId : toBase64url(input.attemptId)}:media:${item.id ?? index}`)).slice(0, 16),
      sequenceOverride: String(first + BigInt(index + 1)),
    }));
    const child = children[children.length - 1]!;
    if (childAudience === AUDIENCE.FRIENDS && child.epochKey) friendsKey = { epoch:child.epoch,key:child.epochKey };
  }
  let text = input.text;
  for (let index=0;index<media.length;index++) if (media[index]!.id) text=text.replaceAll(`[[osp-media:${media[index]!.id}]]`,`[[osp-media:${Array.from(children[index]!.postId,byte=>byte.toString(16).padStart(2,"0")).join("")}]]`);
  const parent = await buildPublishPlan({ ...input, text, friendsKey, media: [], mediaItems: children.map(c => c.postId), sequenceOverride: String(first), linkPreview: null });
  const operations = [...parent.operations];
  for (let index = 0; index < children.length; index++) {
    const child = children[index]!, publish = child.operations[child.operations.length - 1]!;
    // Rebuild only the operation arguments, preserving its signed envelope and id.
    const contracts = input.chain as PublishChain & { contracts: { decodeOperation(op: OperationJson): { args: Record<string, unknown> } } };
    const args = contracts.contracts.decodeOperation(publish).args;
    child.operations[child.operations.length - 1] = await input.chain.ops.publications.publish({ ...args, media_parent: parent.postId,
      media_follow_parent: media[index]!.followParent !== false, media_kind: media[index]!.mime.startsWith("image/") ? 1 : media[index]!.mime.startsWith("video/") ? 2 : 3 } as unknown as PublishArgs);
    operations.push(...child.operations);
  }
  return { ...parent, operations, children };
}

async function buildCollectionEditPlan(input:PublishInput):Promise<PublishPlan>{
  const media=input.media ?? [];
  if(!input.edit || media.length!==input.mediaItems!.length || media.some(item=>!item.child))throw new PublishError("Open all collection media before editing this post.");
  const parent=await buildPublishPlan({...input,media:[],mediaItems:media.map(item=>bytesOf(item.child!.postId))});
  const operations=[...parent.operations],children:PublishPlan[]=[];
  let friendsKey=input.audience===AUDIENCE.FRIENDS&&parent.epochKey?{epoch:parent.epoch,key:parent.epochKey}:undefined;
  for(const item of media){
    const previous=item.child!,follow=item.followParent!==false,audience=(follow?input.audience:item.audience ?? previous.audience) as PublishInput["audience"];
    const selected=follow?input.selectedAccounts ?? []:item.selectedAccounts ?? [];
    const caption=item.caption ?? "";
    if(caption===previous.caption && item.altText===previous.altText && audience===previous.audience && follow===previous.followParent && toBase64url(item.contentHash)===previous.mediaHash &&
      (audience!==AUDIENCE.CUSTOM || JSON.stringify([...selected].sort())===JSON.stringify([...previous.selectedAccounts].sort())))continue;
    const child=await buildPublishPlan({...input,text:caption,media:[item],mediaItems:undefined,mediaParent:parent.postId,mediaKind:previous.mediaKind,mediaFollowParent:follow,
      externalRef:`osp-media:${item.id}`,linkPreview:null,audience,selectedAccounts:selected,friendsKey,
      edit:{postId:previous.postId,previousVersion:previous.previousVersion,versionNumber:previous.versionNumber},
      attemptId:sha256Envelope(utf8(`${typeof input.attemptId === "string"?input.attemptId:toBase64url(input.attemptId)}:edit:${previous.postId}`)).slice(0,16)});
    children.push(child);operations.push(...child.operations);if(audience===AUDIENCE.FRIENDS&&child.epochKey)friendsKey={epoch:child.epoch,key:child.epochKey};
  }
  return {...parent,operations,children};
}
