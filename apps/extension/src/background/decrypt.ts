import { parseContentReference } from "@osp/sdk";
/**
 * Opening PostViews: plaintext (everyone) directly, friends-only through the key store.
 * Decryption happens in the service worker; a missing key is a normal state, not an error.
 */
import { AUDIENCE, LIFECYCLE, SUITE, bytesEqual, contentHash, decodeEnvelope, decryptContent, resolvePostText, unwrapContentKey, unwrapMediaKey, toBase64url, type Content, type MediaItem, type ProtocolClient } from "@osp/sdk";
import { bytesOf } from "../shared/bytes";
import type { PostView } from "../shared/indexer";
import type { FeedItem, PostContentStatus } from "../shared/protocol";
import type { KeyResolverIdentity, KeySource, KeyStore } from "./keystore";

export interface OpenContext {
  chainId: string;
  chain?: Pick<ProtocolClient, "reads">;
  keys?: KeyStore;
  me?: KeyResolverIdentity;
  keySource?: KeySource;
}

export type OpenedMedia = MediaItem & { mediaKey?: Uint8Array; poster?: MediaItem["poster"] & { mediaKey?: Uint8Array } };
export interface OpenedPost {
  status: PostContentStatus;
  content?: Omit<Content, "media"> & { media?: OpenedMedia[] };
  message?: string;
}

/** Decrypts or decodes a post for display. Never throws. */
export async function openPost(post: PostView, ctx: OpenContext): Promise<OpenedPost> {
  if (post.audience === AUDIENCE.CUSTOM && !ctx.chain) return {status:"error",message:"Connect to the network to verify private sharing."};
  if (ctx.chain) {
    try {
      const record = (await ctx.chain.reads.publications.get_post({ post_id: bytesOf(post.postId) }))?.value;
      if (!record) return { status: "error", message: "This post is awaiting network confirmation. Refresh to check again." };
      if (record.collection_id?.length) {
        const collection=(await ctx.chain.reads.publications.get_collection({id:record.collection_id}))?.value;
        if(!collection || collection.closed || !ctx.me || (collection.owner!==ctx.me.account && !collection.members.includes(ctx.me.account))) return {status:"no-key",message:"You no longer have access to this group."};
      }
      if (record.state === LIFECYCLE.DELETED) return { status: "tombstone" };
      if (record.state === LIFECYCLE.AUTHOR_HIDDEN) return { status: "hidden" };
      if (record.state === LIFECYCLE.UNAVAILABLE) return { status: "unavailable" };
      if (!bytesEqual(record.quote_post_id ?? new Uint8Array(), bytesOf(post.quotePostId ?? "")) || !bytesEqual(record.quote_version ?? new Uint8Array(), bytesOf(post.quoteVersion ?? "")) || record.author !== post.author || !bytesEqual(record.reply_to ?? new Uint8Array(),bytesOf(post.replyTo ?? "")) || !bytesEqual(record.collection_id ?? new Uint8Array(),bytesOf(post.collectionId ?? "")) || record.audience !== post.audience || record.version_count !== post.versionNumber || !bytesEqual(record.latest_version, bytesOf(post.contentHash))) {
        return { status: "error", message: "The feed has not supplied the current verified version of this post. Refresh the feed to check again." };
      }
    } catch {
      return { status: "error", message: "This post could not be verified while the network is unavailable. Refresh to check again." };
    }
  }
  if (post.state === LIFECYCLE.DELETED) return { status: "tombstone", message: post.stateReason || "This post was deleted by its author." };
  if (post.state === LIFECYCLE.AUTHOR_HIDDEN) return { status: "hidden", message: post.stateReason || "The author hid this post." };
  if (post.state === LIFECYCLE.UNAVAILABLE) return { status: "unavailable", message: post.stateReason || "This post is unavailable." };
  let bytes = bytesOf(post.envelope);
  try {
    const reference = parseContentReference(bytes);
    if (reference) {
      const load = ctx.chain && "contracts" in ctx.chain ? (ctx.chain as ProtocolClient).contracts.contentLoader : undefined;
      if (!load) throw Error("Content hosting is unavailable.");
      bytes = await load(reference);
    }
  } catch { return { status: "error", message: "This post's hosted content is unavailable or does not match its fingerprint." }; }
  if (bytes.length === 0) return { status: "error", message: "The indexer did not provide this post's content." };
  if (!bytesEqual(contentHash(bytes), bytesOf(post.contentHash))) return { status: "error", message: "This post does not match its published fingerprint." };
  let envelope;
  try {
    envelope = decodeEnvelope(bytes);
  } catch {
    return { status: "error", message: "This post is not readable by this client version." };
  }
  if (envelope.suite === SUITE.PLAINTEXT) {
    try {
      return { status: "plain", content: await resolvePostText(decryptContent({ envelope }), false) };
    } catch {
      return { status: "error", message: "This post's content could not be decoded." };
    }
  }
  if (!ctx.keys || !ctx.me || !ctx.keySource) return { status: "locked", message: "Unlock your account to read friends-only posts." };
  if (post.audience !== AUDIENCE.FRIENDS && post.audience !== AUDIENCE.CUSTOM) return { status: "error", message: "Unknown audience." };
  const ref = { author: post.author, audienceId: bytesOf(post.audienceId), epoch: post.epoch };
  const epochKey = await ctx.keys.resolve(ref, ctx.me, ctx.keySource);
  if (!epochKey) return { status: "no-key", message: "You do not have the key for this post (not shared with you, or not indexed yet)." };
  try {
    const aad = {
      chainId: ctx.chainId,
      author: post.author,
      postId: bytesOf(post.postId),
      audience: post.audience,
      audienceId: ref.audienceId,
      epoch: post.epoch,
      versionNumber: post.versionNumber,
    };
    const content = decryptContent({ envelope, aad, epochKey });
    if (content.media?.some(m => m.wrapped_key?.length || m.poster?.wrapped_key?.length)) {
      const key = unwrapContentKey(envelope, epochKey, aad);
      try {
        content.media = content.media.map(m => ({ ...m,
          ...(m.wrapped_key?.length && { mediaKey: unwrapMediaKey(m.wrapped_key, key, m.content_hash!) }),
          ...(m.poster?.wrapped_key?.length && { poster: { ...m.poster, mediaKey: unwrapMediaKey(m.poster.wrapped_key, key, m.poster.content_hash!) } }),
        }));
      } finally { key.fill(0); }
    }
    return { status: "decrypted", content: await resolvePostText(content, true) };
  } catch {
    return { status: "error", message: "The post could not be decrypted with the key you hold." };
  }
}

export function toFeedItem(post: PostView, opened: OpenedPost): FeedItem {
  const media = (m: OpenedMedia): NonNullable<FeedItem["media"]>[number] => ({
    mime: m.mime, locations: m.locations, alt_text: m.alt_text, size: String(m.size ?? 0),
    contentHash: toBase64url(m.content_hash ?? new Uint8Array()), encrypted: !!m.wrapped_key?.length,
    ...(m.poster && { poster: media(m.poster) }),
  });
  return {
    quotePostId: post.quotePostId, quoteVersion: post.quoteVersion,
    replyTo: post.replyTo, collectionId: post.collectionId, shareWith: opened.content?.share_with,
    postId: post.postId,
    contentHash: post.contentHash,
    economy: post.economy,
    poll: post.poll,
    promoted: post.promoted,
    author: post.author,
    audience: post.audience,
    epoch: post.epoch,
    createdAt: post.createdAt,
    versionNumber: post.versionNumber,
    status: opened.status,
    ...(opened.content?.text !== undefined && { text: opened.content.text }),
    ...(opened.content?.media && { media: opened.content.media.map(media) }),
    ...(opened.content?.external_ref && { externalRef: opened.content.external_ref }),
    ...(opened.message && { message: opened.message }),
    reactions: post.reactions?.total ?? 0,
    hearts: post.reactions?.byType?.["1"] ?? 0,
    appreciationEarned: post.appreciationEarned ?? "0",
    liked: (post.reactions?.viewer ?? []).includes(1),
    viewerReaction: post.reactions?.viewer?.includes(1) ? 1 : 0,
    replyCount: post.replyCount ?? 0,
    labels: (post.labels ?? []).map((label) => ({ communityId: label.communityId, label: label.label, reason: label.reason })),
  };
}
