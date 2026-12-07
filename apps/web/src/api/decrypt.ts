/**
 * Opening PostViews: plaintext (everyone) directly, friends-only through the key store.
 * Decryption happens on the device; a missing key is a normal state, not an error.
 */
import { LIFECYCLE, SUITE, bytesEqual, contentHash, decodeEnvelope, decryptContent, resolvePostText, toBase64url, unwrapContentKey, unwrapMediaKey, type AadInput, type Envelope, type MediaItem, type ProtocolClient } from "@osp/sdk";
import { bytesOf } from "../util/bytes";
import type { KeyResolverIdentity, KeySource, KeyStore, KeyVerifier } from "./keystore";
import type { PostVersionView, PostView } from "./indexer";
import { readPostRevision } from "./postRevision";
import { parseContentReference } from "@osp/sdk";

export interface OpenedContent {
  link_preview?: string;
  text_ref?: string;
  share_with?: string[];
  version: number;
  text: string;
  mime: string;
  lang: string;
  created_at: string;
  external_ref: string;
  media: (Omit<Required<MediaItem>, "poster"> & { mediaKey?: Uint8Array; poster?: MediaItem["poster"] & { mediaKey?: Uint8Array } })[];
}

export type PostContent =
  | { status: "plain" | "decrypted"; content: OpenedContent }
  | { status: "tombstone" | "hidden" | "unavailable"; reason?: string }
  | { status: "no-key" | "locked" | "error"; message: string };

export interface OpenContext {
  chainId: string;
  keys?: KeyStore;
  me?: KeyResolverIdentity;
  keySource?: KeySource;
  /** Checks on chain where a sealed key served by the indexer came from (keyProvenance.ts). */
  verify?: KeyVerifier;
  chain?: Pick<ProtocolClient, "reads">;
}

async function fullContent(status: "plain" | "decrypted", content: OpenedContent): Promise<PostContent> {
  try { return { status, content: await resolvePostText(content, status === "decrypted") }; }
  catch (error) { return { status: "error", message: error instanceof Error ? error.message : "This post's full text could not be loaded. Please try again." }; }
}

function tryDecrypt(envelope: Envelope, epochKey: Uint8Array, aad: AadInput): OpenedContent | undefined {
  try {
    const content = decryptContent({ envelope, epochKey, aad }) as OpenedContent;
    if (content.media.some(m => m.wrapped_key?.length)) {
      const key = unwrapContentKey(envelope, epochKey, aad);
      try { content.media = content.media.map(m => ({ ...m,
        ...(m.wrapped_key?.length && { mediaKey: unwrapMediaKey(m.wrapped_key, key, m.content_hash) }),
        ...(m.poster?.wrapped_key?.length && { poster: { ...m.poster, mediaKey: unwrapMediaKey(m.poster.wrapped_key, key, m.poster.content_hash!) } }),
      })); }
      finally { key.fill(0); }
    }
    return content;
  } catch {
    return undefined;
  }
}

// Coalesce only requests which are currently in flight. Visibility, revisions,
// and group membership are mutable; a later open must read their current state.
const verifying = new WeakMap<object, Map<string, Promise<unknown>>>();
function verifyTogether<T>(scope: object, key: string, read: () => Promise<T>): Promise<T> {
  let requests = verifying.get(scope);
  if (!requests) { requests = new Map(); verifying.set(scope, requests); }
  const existing = requests.get(key);
  if (existing) return existing as Promise<T>;
  const pending = Promise.resolve().then(read).finally(() => { if (requests!.get(key) === pending) requests!.delete(key); });
  requests.set(key, pending);
  return pending;
}

type EnvelopeBytes = { bytes: Uint8Array } | { error: PostContent };
async function envelopeBytes(post: PostView, ctx: OpenContext): Promise<EnvelopeBytes> {
  try {
    const bytes = bytesOf(post.envelope), reference = parseContentReference(bytes);
    if (!reference) return { bytes };
    // A feed cannot use speculation to request an unrelated hosted object.
    if (!bytesEqual(reference.digest, bytesOf(post.contentHash))) throw Error("Fingerprint mismatch");
    const load = ctx.chain && "contracts" in ctx.chain ? (ctx.chain as ProtocolClient).contracts.contentLoader : undefined;
    if (!load) return { error: { status: "error", message: "Connect to content hosting to load this post." } };
    return { bytes: await load(reference) };
  } catch { return { error: { status: "error", message: "This post's hosted content is unavailable or does not match its fingerprint. Try again later." } }; }
}

/** Decrypts or decodes a post for display. Never throws. */
export async function openPost(post: PostView, ctx: OpenContext): Promise<PostContent> {
  if (post.audience === 2 && !ctx.chain) return {status:"error",message:"Connect to the network to verify private sharing."};
  // Download immutable source bytes while RPC checks run. No decoding,
  // decryption, text follow-up, or display happens until checks below succeed.
  const body = post.state === LIFECYCLE.ACTIVE ? envelopeBytes(post, ctx) : undefined;
  if (ctx.chain) {
    try {
      const publications = ctx.chain.reads.publications;
      const record = (await verifyTogether(publications, `post:${post.postId}`, () => publications.get_post({ post_id: bytesOf(post.postId) })))?.value;
      if (!record) return { status: "error", message: "This post is awaiting network confirmation. Checking again automatically." };
      if(record.media_parent?.length && record.media_follow_parent){
        const parent=(await verifyTogether(publications,`post:${toBase64url(record.media_parent)}`,()=>publications.get_post({post_id:record.media_parent!})))?.value;
        if(!parent || parent.state!==LIFECYCLE.ACTIVE || parent.author!==record.author || parent.audience!==record.audience || !parent.media_items?.some(id=>bytesEqual(id,bytesOf(post.postId))))
          return {status:"no-key",message:"This media follows a collection that is unavailable or has changed access."};
      }
      const collectionId = record.collection_id?.length ? record.collection_id : undefined;
      if (collectionId) {
        const collection = (await verifyTogether(publications, `group:${toBase64url(collectionId)}`, () => publications.get_collection({ id: collectionId })))?.value;
        if (!collection || collection.closed || !ctx.me || (collection.owner !== ctx.me.account && !collection.members.includes(ctx.me.account))) return {status:"no-key",message:"You no longer have access to this group."};
      }
      if (record.state === LIFECYCLE.DELETED) return { status: "tombstone" };
      if (record.state === LIFECYCLE.AUTHOR_HIDDEN) return { status: "hidden" };
      if (record.state === LIFECYCLE.UNAVAILABLE) return { status: "unavailable" };
      if (!bytesEqual(record.media_parent ?? new Uint8Array(), bytesOf(post.mediaParent ?? "")) ||
        (record.media_items?.length ?? 0) !== (post.mediaItems?.length ?? 0) || (record.media_items ?? []).some((id,index) => !bytesEqual(id,bytesOf(post.mediaItems![index]!))))
        return {status:"error",message:"This collection's media references could not be verified."};
      if (!bytesEqual(record.quote_post_id ?? new Uint8Array(), bytesOf(post.quotePostId ?? "")) || !bytesEqual(record.quote_version ?? new Uint8Array(), bytesOf(post.quoteVersion ?? "")) || record.author !== post.author || !bytesEqual(record.reply_to ?? new Uint8Array(), bytesOf(post.replyTo)) || !bytesEqual(record.collection_id ?? new Uint8Array(), bytesOf(post.collectionId ?? "")) || record.audience !== post.audience || record.version_count !== post.versionNumber || !bytesEqual(record.latest_version, bytesOf(post.contentHash))) {
        return { status: "error", message: "The feed has not supplied the current verified version of this post. Refresh the feed to check again." };
      }
    } catch {
      return { status: "error", message: "This post could not be verified while the network is unavailable. Checking again automatically." };
    }
  }
  if (post.state === LIFECYCLE.DELETED) return { status: "tombstone", ...(post.stateReason && { reason: post.stateReason }) };
  if (post.state === LIFECYCLE.AUTHOR_HIDDEN) return { status: "hidden", ...(post.stateReason && { reason: post.stateReason }) };
  if (post.state === LIFECYCLE.UNAVAILABLE) return { status: "unavailable", ...(post.stateReason && { reason: post.stateReason }) };
  return openEnvelope(post, ctx, body);
}

/** Only call after verifying the source post and checking its current visibility. */
async function openEnvelope(post: PostView, ctx: OpenContext, pending?: Promise<EnvelopeBytes>): Promise<PostContent> {
  const loaded = await (pending ?? envelopeBytes(post, ctx));
  if ("error" in loaded) return loaded.error;
  const bytes = loaded.bytes;
  if (bytes.length === 0) return { status: "error", message: "The indexer did not provide this post's content." };
  if (!bytesEqual(contentHash(bytes), bytesOf(post.contentHash))) return { status: "error", message: "This post's content does not match its published fingerprint." };
  let envelope;
  try {
    envelope = decodeEnvelope(bytes);
  } catch {
    return { status: "error", message: "This post is not readable by this client version." };
  }
  if (envelope.suite === SUITE.PLAINTEXT) {
    try {
      return fullContent("plain", decryptContent({ envelope }) as OpenedContent);
    } catch {
      return { status: "error", message: "This post is not readable by this client version." };
    }
  }
  if (envelope.suite !== SUITE.XCHACHA20POLY1305_X25519) {
    return { status: "error", message: "This post uses an encryption suite this client does not support." };
  }
  if (!ctx.keys || !ctx.me) return { status: "locked", message: "Unlock your account to read private posts." };
  const audienceId = bytesOf(post.audienceId);
  const ref = { author: post.author, audienceId, epoch: post.epoch };
  const entry = ctx.keySource ? await ctx.keys.resolve(ref, ctx.me, ctx.keySource, { ...(ctx.verify && { verify: ctx.verify }) }) : ctx.keys.entry(ref);
  if (!entry) {
    if (post.audience === 2) return {status:"no-key",message:"This private post has not been shared with your account."};
    const who = post.author === ctx.me.account ? "this device has not received the key for this post yet" : "you do not have the key for this post yet";
    return { status: "no-key", message: `Friends-only post: ${who}. Friends receive access to older posts too when the author opens the app to finish sharing. This post will check again automatically.` };
  }
  const aad: AadInput = {
    chainId: ctx.chainId,
    author: post.author,
    postId: bytesOf(post.postId),
    audience: post.audience,
    audienceId,
    epoch: post.epoch,
    versionNumber: post.versionNumber,
  };
  const content = tryDecrypt(envelope, entry.key, aad);
  if (content) return fullContent("decrypted", content);
  // The cached key does not fit this envelope: try the other sealed copies addressed to us.
  if (ctx.keySource) {
    let candidates: Awaited<ReturnType<KeyStore["candidates"]>> = [];
    try {
      candidates = await ctx.keys.candidates(ref, ctx.me, ctx.keySource);
    } catch {
      // indexer unreachable: report with what we have
    }
    for (const candidate of candidates) {
      if (bytesEqual(candidate.key, entry.key)) continue;
      const opened = tryDecrypt(envelope, candidate.key, aad);
      if (!opened) continue;
      // Replace an unverified cache entry with the key that actually opens the author's posts.
      if (!entry.trusted) await ctx.keys.adopt(ref, candidate, ctx.verify);
      return fullContent("decrypted", opened);
    }
  }
  // Never keep an unverified key that does not open the author's posts.
  if (!entry.trusted) await ctx.keys.forget(ref);
  return { status: "error", message: "This post could not be decrypted with the key you have." };
}

/** History is available only while the current post is readable. Each revision then
 * needs its own verified envelope and, for private posts, its original reading key. */
export async function openPostRevision(
  post: PostView,
  version: PostVersionView,
  ctx: OpenContext,
  protocol?: ProtocolClient,
): Promise<PostContent> {
  if (!protocol) return { status: "error", message: "Connect to the network to read revision history." };
  try {
    const current = await openPost(post, { ...ctx, chain: protocol });
    if (version.versionNumber === post.versionNumber || !("content" in current)) return current;
    return await openEnvelope(await readPostRevision(protocol, post, version), { ...ctx, chain: protocol });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The revision could not be loaded." };
  }
}
