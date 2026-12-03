import { describe, expect, it, vi } from "vitest";
import { AUDIENCE, LIFECYCLE, LONG_POST_FALLBACK, storePostText, contentHash, buildKeyPackageSet, encode, encryptContent, identityFromSeed, newEpochKey, postId, toBase58, toBase64url, ProtocolClient, openMedia, fromBase64url } from "@osp/sdk";
import { KeyStore } from "./keystore";
import { openPost } from "./decrypt";
import type { PostView, SealedKeyView } from "./indexer";
import { HARBINGER_CHAIN_ID, fakeProvider, fixtureDeployment } from "../testing/fixtures";
import { prepareClip } from "../features/media/clipArchive";
import { prepareArchivedPhoto } from "../features/composer/archivePhoto";
import { buildContent } from "../features/composer/publish";
import { posterReference } from "../features/media/posterReference";

const seed = (label: string) => new Uint8Array(32).map((_, i) => (label.charCodeAt(i % label.length) + i) & 0xff);
const author = identityFromSeed(seed("author"));
const friend = identityFromSeed(seed("friend"));
const stranger = identityFromSeed(seed("stranger"));
const chainId = HARBINGER_CHAIN_ID;

function makePost(overrides: Partial<PostView> & { envelope: string; audience: number; epoch: number; contentHash: string; postId: string }): PostView {
  return {
    author: author.account,
    sequence: "1",
    versionNumber: 1,
    previousVersion: "",
    audienceId: "",
    media: [],
    replyTo: "",
    state: LIFECYCLE.ACTIVE,
    stateReason: "",
    replacementId: "",
    createdAt: "1700000000000",
    updatedAt: "1700000000000",
    txId: "0x1220" + "11".repeat(32),
    blockHeight: "120",
    reactions: { total: 0, byType: {} },
    replyCount: 0,
    versions: [],
    labels: [],
    ...overrides,
  };
}

function friendsPost(epoch: number) {
  const epochKey = newEpochKey();
  const aad = { chainId, author: author.account, audience: AUDIENCE.FRIENDS, epoch, versionNumber: 1 };
  const { bytes, contentHash } = encryptContent({ content: { version: 1, text: "only for friends" }, aad, epochKey });
  const id = postId({ chainId, author: author.account, sequence: 1, contentHash });
  const { set } = buildKeyPackageSet({
    author: author.account,
    epoch,
    epochKey,
    recipients: [
      { address: author.account, publicKey: author.encryption.publicKey, keyVersion: 1 },
      { address: friend.account, publicKey: friend.encryption.publicKey, keyVersion: 1 },
    ],
  });
  const items: SealedKeyView[] = set.keys.map((key) => ({
    author: author.account,
    audienceId: "",
    epoch,
    recipient: toBase58(key.recipient),
    recipientKeyVersion: 1,
    sealedKey: toBase64url(encode("osp.envelope.sealed_key", key as unknown as Record<string, unknown>)),
    blockHeight: "110",
    txId: "0x1220" + "22".repeat(32),
  }));
  const post = makePost({ envelope: toBase64url(bytes), audience: AUDIENCE.FRIENDS, epoch, contentHash: toBase64url(contentHash), postId: toBase64url(id) });
  return { post, items, epochKey };
}

function source(items: SealedKeyView[]) {
  return {
    async keys(account: string, filter: { author?: string; epoch?: number }) {
      return items.filter((i) => i.recipient === account && (filter.author === undefined || i.author === filter.author) && (filter.epoch === undefined || i.epoch === filter.epoch));
    },
  };
}

describe("post decryption pipeline", () => {
  it.each([false, true])("loads the complete hosted story only after opening its authenticated envelope (private=%s)", async encrypted => {
    const text = "The complete story, including its ending.\n".repeat(1800), original = friendsPost(4);
    let stored = new Uint8Array();
    const ref = await storePostText(text, encrypted, async bytes => {
      stored = new Uint8Array(bytes); return `https://media.example/osp/test/identity/${toBase64url(contentHash(bytes))}`;
    });
    const aad = { chainId, author: author.account, audience: 1, epoch: 4, versionNumber: 1 };
    const sealed = encryptContent({ content: { version: 1, mime: "text/plain", text: LONG_POST_FALLBACK, text_ref: ref }, ...(encrypted && { aad, epochKey: original.epochKey }) });
    const value = makePost({ audience: encrypted ? 1 : 0, epoch: encrypted ? 4 : 0, envelope: toBase64url(sealed.bytes), contentHash: toBase64url(sealed.contentHash), postId: toBase64url(new Uint8Array(32).fill(97)) });
    const fetch = vi.fn(async () => new Response(new Uint8Array(stored))); vi.stubGlobal("fetch", fetch);
    try {
      if (encrypted) { expect((await openPost(value, { chainId })).status).toBe("locked"); expect(fetch).not.toHaveBeenCalled(); }
      const opened = await openPost(value, { chainId, ...(encrypted && { keys: new KeyStore(), me: friend, keySource: source(original.items) }) });
      expect(opened.status).toBe(encrypted ? "decrypted" : "plain");
      if (!("content" in opened)) throw Error("The story did not open");
      expect(opened.content.text).toBe(text); expect(fetch).toHaveBeenCalledOnce();
      const invalid = await openPost({ ...value, contentHash: toBase64url(new Uint8Array(32)) }, { chainId });
      expect(invalid.status).toBe("error");
    } finally { vi.unstubAllGlobals(); }
  });
  it("round-trips a private video's poster through its encrypted envelope without exposing a public preview", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    const clip = prepareClip({ bytes: new Uint8Array(100), mime: "video/mp4", durationMs: 15000 }, "video", client, true);
    const pixels = Uint8Array.of(255,216,255,217), photo = prepareArchivedPhoto(pixels, client, true);
    clip.videoPoster = { ...photo, contentHash: toBase64url(photo.contentHash) };
    const epochKey = newEpochKey(), ck = newEpochKey();
    const content = buildContent({ text: "Private video", media: [clip] }, ck);
    const result = encryptContent({ content, contentKey: ck, epochKey, aad: { chainId, author: author.account, audience: 1, epoch: 8, versionNumber: 1 } });
    const post = makePost({ envelope: toBase64url(result.bytes), audience: 1, epoch: 8, contentHash: toBase64url(result.contentHash), postId: toBase64url(new Uint8Array(32)) });
    const keys = new KeyStore(); await keys.put({ author: author.account, audienceId: new Uint8Array(), epoch: 8 }, epochKey);
    const opened = await openPost(post, { chainId, keys, me: author });
    expect(opened.status).toBe("decrypted");
    if (opened.status !== "decrypted") throw Error("Private video did not open");
    const poster = posterReference(opened.content.media[0]!)!;
    expect(poster.encryption).toEqual(photo.encryption);
    expect(openMedia(fromBase64url(photo.archiveBytes!), fromBase64url(poster.contentHash), { key: fromBase64url(poster.encryption!.key), nonce: fromBase64url(poster.encryption!.nonce) })).toEqual(pixels);
    expect((await openPost(post, { chainId })).status).toBe("locked");
    expect(posterReference({ ...opened.content.media[0]!, poster: { ...opened.content.media[0]!.poster!, mediaKey: undefined, wrapped_key: new Uint8Array() } })).toBeUndefined();
    const edited = buildContent({ text: "Edited video", media: [{ ...clip, videoPoster: poster }] }, newEpochKey());
    expect(edited.media![0]!.poster!.content_hash).toEqual(photo.contentHash);
  });
  it("shows everyone posts to anyone, even without a session", async () => {
    const { bytes, contentHash } = encryptContent({ content: { version: 1, text: "hello world" } });
    const post = makePost({ envelope: toBase64url(bytes), audience: AUDIENCE.EVERYONE, epoch: 0, contentHash: toBase64url(contentHash), postId: toBase64url(postId({ chainId, author: author.account, sequence: 1, contentHash })) });
    const opened = await openPost(post, { chainId });
    expect(opened.status).toBe("plain");
    if (opened.status === "plain") expect(opened.content.text).toBe("hello world");
  });

  it("decrypts a friends-only post for a recipient of the sealed key", async () => {
    const { post, items } = friendsPost(3);
    const keys = new KeyStore();
    const me = { account: friend.account, seed: friend.seed, encryption: friend.encryption };
    const opened = await openPost(post, { chainId, keys, me, keySource: source(items) });
    expect(opened.status).toBe("decrypted");
    if (opened.status === "decrypted") expect(opened.content.text).toBe("only for friends");
    // cached afterwards: no key source needed
    const again = await openPost(post, { chainId, keys, me });
    expect(again.status).toBe("decrypted");
    expect(keys.size).toBe(1);
  });

  it("decrypts for the author from the self-addressed sealed key", async () => {
    const { post, items } = friendsPost(1);
    const keys = new KeyStore();
    const opened = await openPost(post, { chainId, keys, me: { account: author.account, seed: author.seed, encryption: author.encryption }, keySource: source(items) });
    expect(opened.status).toBe("decrypted");
  });

  it("rejects modified envelope bytes before decrypting", async () => {
    const { post } = friendsPost(2);
    post.envelope = toBase64url(new Uint8Array([1, 2, 3]));
    const opened = await openPost(post, { chainId });
    expect(opened.status).toBe("error");
    if (opened.status === "error") expect(opened.message).toContain("fingerprint");
  });

  it("rejects an indexer impersonating another author even with self-consistent plaintext", async () => {
    const { post } = friendsPost(2);
    const chain = { reads: { publications: { get_post: async () => ({ value: { author: stranger.account, audience: post.audience, version_count: 1, latest_version: new Uint8Array(32), state: 0 } }) } } } as unknown as NonNullable<Parameters<typeof openPost>[1]["chain"]>;
    const opened = await openPost(post, { chainId, chain });
    expect(opened.status).toBe("error");
    if (opened.status === "error") expect(opened.message).toContain("verified version");
  });

  it("reports a no-key state for accounts without a sealed key and locked without a session", async () => {
    const { post, items } = friendsPost(2);
    const keys = new KeyStore();
    const opened = await openPost(post, { chainId, keys, me: { account: stranger.account, seed: stranger.seed, encryption: stranger.encryption }, keySource: source(items) });
    expect(opened.status).toBe("no-key");
    if (opened.status === "no-key") expect(opened.message).toMatch(/do not have the key/);
    const locked = await openPost(post, { chainId });
    expect(locked.status).toBe("locked");
  });

  it("fails cleanly when the epoch key does not match the envelope", async () => {
    const { post } = friendsPost(4);
    const keys = new KeyStore();
    await keys.put({ author: author.account, audienceId: new Uint8Array(0), epoch: 4 }, newEpochKey());
    const opened = await openPost(post, { chainId, keys, me: { account: friend.account, seed: friend.seed, encryption: friend.encryption } });
    expect(opened.status).toBe("error");
  });

  it("renders tombstones without touching the envelope", async () => {
    const { post } = friendsPost(5);
    const opened = await openPost({ ...post, state: LIFECYCLE.DELETED, stateReason: "deleted by author" }, { chainId });
    expect(opened.status).toBe("tombstone");
  });
});

describe("sealed keys served by the indexer are untrusted until the chain confirms them", () => {
  const friendId = { account: friend.account, seed: friend.seed, encryption: friend.encryption };
  const ref = (epoch: number) => ({ author: author.account, audienceId: new Uint8Array(0), epoch });

  it("keeps a key in memory only when its provenance cannot be checked", async () => {
    const { post, items } = friendsPost(6);
    const keys = new KeyStore();
    const opened = await openPost(post, { chainId, keys, me: friendId, keySource: source(items), verify: async () => ({ status: "unavailable", reason: "rpc down" }) });
    expect(opened.status).toBe("decrypted");
    expect(keys.entry(ref(6))?.trusted).toBe(false);
    expect(keys.trusted(ref(6))).toBeUndefined();
  });

  it("persists a key with the recipients the chain names once verified", async () => {
    const { post, items } = friendsPost(7);
    const keys = new KeyStore();
    const opened = await openPost(post, { chainId, keys, me: friendId, keySource: source(items), verify: async () => ({ status: "verified", recipients: [author.account, friend.account] }) });
    expect(opened.status).toBe("decrypted");
    expect(keys.trusted(ref(7))?.recipients).toEqual([author.account, friend.account]);
  });

  it("never adopts a sealed key the chain rejects", async () => {
    const { post, items } = friendsPost(8);
    const keys = new KeyStore();
    const opened = await openPost(post, { chainId, keys, me: friendId, keySource: source(items), verify: async () => ({ status: "rejected", reason: "not on chain" }) });
    expect(opened.status).toBe("no-key");
    expect(keys.has(ref(8))).toBe(false);
  });

  it("recovers from a poisoned cache by trying the other sealed copies and drops the bad one", async () => {
    const { post, items, epochKey } = friendsPost(9);
    const keys = new KeyStore();
    keys.remember(ref(9), newEpochKey()); // an unverified key that does not open the author's posts
    const opened = await openPost(post, { chainId, keys, me: friendId, keySource: source(items) });
    expect(opened.status).toBe("decrypted");
    expect(keys.get(ref(9)) && Buffer.from(keys.get(ref(9))!).toString("hex")).toBe(Buffer.from(epochKey).toString("hex"));
  });

  it("forgets an unverified key that does not open the post and keeps a trusted one", async () => {
    const { post } = friendsPost(10);
    const keys = new KeyStore();
    keys.remember(ref(10), newEpochKey());
    expect((await openPost(post, { chainId, keys, me: friendId })).status).toBe("error");
    expect(keys.has(ref(10))).toBe(false);
    await keys.put(ref(10), newEpochKey(), { recipients: [author.account] });
    expect((await openPost(post, { chainId, keys, me: friendId })).status).toBe("error");
    expect(keys.trusted(ref(10))).toBeDefined();
  });
});

it("verifies quote metadata against the ledger before opening an otherwise valid public envelope", async () => {
  const {bytes,contentHash}=encryptContent({content:{version:1,text:'My share'}});
  const quoteId=new Uint8Array(32).fill(81),quoteVersion=new Uint8Array(32).fill(82);
  const post=makePost({envelope:toBase64url(bytes),audience:0,epoch:0,postId:toBase64url(new Uint8Array(32).fill(83)),contentHash:toBase64url(contentHash),quotePostId:toBase64url(quoteId),quoteVersion:toBase64url(quoteVersion)});
  const chain={reads:{publications:{get_post:vi.fn().mockResolvedValue({value:{author:post.author,reply_to:new Uint8Array(),audience:0,version_count:1,latest_version:contentHash,state:0,quote_post_id:quoteId,quote_version:quoteVersion}})}}} as unknown as ProtocolClient;
  expect((await openPost(post,{chainId,chain})).status).toBe('plain');
  expect((await openPost({...post,quotePostId:toBase64url(new Uint8Array(32).fill(84))},{chainId,chain})).status).toBe('error');
  expect((await openPost({...post,quoteVersion:''},{chainId,chain})).status).toBe('error');
});

describe("verified post work scheduling", () => {
  function publicFixture() {
    const sealed = encryptContent({ content: { version: 1, text: "parallel verified text" } });
    const post = makePost({ audience: 0, epoch: 0, envelope: toBase64url(sealed.bytes), contentHash: toBase64url(sealed.contentHash), postId: toBase64url(new Uint8Array(32).fill(73)) });
    const record = { author: post.author, audience: 0, version_count: 1, latest_version: sealed.contentHash, state: LIFECYCLE.ACTIVE as number, reply_to: new Uint8Array(), collection_id: new Uint8Array() };
    return { sealed, post, record };
  }
  it("overlaps immutable envelope fetching with chain verification, but never displays unverified content", async () => {
    const { contentReference, encodeContentReference } = await import("@osp/sdk");
    const { sealed, post, record } = publicFixture();
    let completeRead!: (value: { value: typeof record }) => void;
    const get_post = vi.fn(() => new Promise<{ value: typeof record }>(resolve => { completeRead = resolve; }));
    const load = vi.fn(async () => sealed.bytes);
    const chain = { reads: { publications: { get_post } }, contracts: { contentLoader: load } } as unknown as ProtocolClient;
    const finished = vi.fn();
    const opened = openPost({ ...post, envelope: toBase64url(encodeContentReference(contentReference(sealed.bytes))) }, { chainId, chain }).then(value => { finished(); return value; });
    await Promise.resolve(); await Promise.resolve();
    expect(load).toHaveBeenCalledOnce(); expect(get_post).toHaveBeenCalledOnce(); expect(finished).not.toHaveBeenCalled();
    completeRead({ value: { ...record, state: LIFECYCLE.AUTHOR_HIDDEN } });
    expect((await opened).status).toBe("hidden");
  });
  it("shares concurrent chain reads but checks mutable visibility again on a later open", async () => {
    const { post, record } = publicFixture();
    let completeRead!: (value: { value: typeof record }) => void;
    const get_post = vi.fn(() => new Promise<{ value: typeof record }>(resolve => { completeRead = resolve; }));
    const chain = { reads: { publications: { get_post } } } as unknown as ProtocolClient;
    const first = openPost(post, { chainId, chain }), second = openPost(post, { chainId, chain });
    await Promise.resolve(); expect(get_post).toHaveBeenCalledOnce();
    completeRead({ value: record }); expect((await Promise.all([first, second])).map(value => value.status)).toEqual(["plain", "plain"]);
    const later = openPost(post, { chainId, chain }); await Promise.resolve(); expect(get_post).toHaveBeenCalledTimes(2);
    completeRead({ value: { ...record, state: LIFECYCLE.DELETED } }); expect((await later).status).toBe("tombstone");
  });
});
