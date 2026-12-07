import { describe, expect, it, vi } from "vitest";
import {
  AUDIENCE,
  RELATIONSHIP_STATUS,
  ProtocolClient,
  buildKeyPackageSet,
  decode,
  decryptContent,
  encode,
  identityFromSeed,
  idempotencyKey,
  newEpochKey,
  openEpochKeyFromSet,
  parseKeyPackageSet,
  postId,
  sealEpochKey,
  toBase58,
  toBase64url,
  toHex,
  type Identity,
  encryptMedia,
  openMedia,
  unwrapMediaKey,
  unwrapContentKey,
  decodeEnvelope,
  utf8,
  storePostText,
  createPostTextResolver,
  LONG_POST_FALLBACK,
  contentHash as hashStoredText,
} from "@osp/sdk";
import { KeyStore } from "../../api/keystore";
import { chainKeyVerifier } from "../../api/keyProvenance";
import { IndexerClient, type SealedKeyView } from "../../api/indexer";
import { decodeCallArgs, fakeBlockReceipt, fakeIndexerFetch, fakeProvider, fixtureDeployment, readResult, type FakeProviderOptions } from "../../testing/fixtures";
import { bytesOf } from "../../util/bytes";
import { buildCollectionPlan, buildPublishPlan, findExistingPost } from "./publish";
import { openPost } from "../../api/decrypt";
import { prepareClip } from "../media/clipArchive";
import type { PostView } from "../../api/indexer";

const seed = (label: string) => new Uint8Array(32).map((_, i) => (label.charCodeAt(i % label.length) * 7 + i) & 0xff);
const me = identityFromSeed(seed("me"));
const alice = identityFromSeed(seed("alice"));
const bob = identityFromSeed(seed("bob"));
const mallory = identityFromSeed(seed("mallory"));
const deployment = fixtureDeployment();

interface SetupOptions {
  epoch?: number;
  nextSequence?: string;
  existingPost?: Uint8Array;
  /** Accounts the chain records as active friends of `me` (default alice and bob). */
  friends?: string[];
  /** Registered identities the chain serves (default alice and bob). */
  identities?: Identity[];
  /** Candidate friends the indexer lists (default: the chain's friends). */
  indexerFriends?: string[];
  /** Extra indexer routes (profiles, sealed keys, ...). */
  routes?: Record<string, unknown>;
  chainDown?: boolean;
  provider?: Pick<FakeProviderOptions, "transactions" | "blocks">;
}

function setup(options: SetupOptions = {}) {
  const client = new ProtocolClient({ rpc: fakeProvider(), deployment });
  const entry = (contract: "relationships" | "publications" | "identity", method: string) => client.contracts.method(contract, method).entry_point;
  const friends = options.friends ?? [alice.account, bob.account];
  const identities = new Map((options.identities ?? [alice, bob]).map((i) => [i.account, i]));
  const provider = fakeProvider({
    ...options.provider,
    onRead: (op) => {
      const args = bytesOf(op.args);
      if (op.entry_point === entry("relationships", "get_audience")) return readResult("relationships.get_audience_result", { value: { epoch: options.epoch ?? 0, updated_at: "1" } });
      if (options.chainDown && (op.entry_point === entry("relationships", "get_relationship") || op.entry_point === entry("identity", "get_identity"))) throw new Error("ECONNREFUSED");
      if (op.entry_point === entry("relationships", "get_relationship")) {
        const { a, b } = decode<{ a: string; b: string }>("relationships.get_relationship_arguments", args);
        const peer = a === me.account ? b : a;
        if (!friends.includes(peer)) return undefined;
        return readResult("relationships.get_relationship_result", { value: { a, b, status: RELATIONSHIP_STATUS.ACTIVE, requester: peer, nonce: "2", updated_at: "1" } });
      }
      if (op.entry_point === entry("publications", "get_library_version")) return readResult("publications.get_library_version_result", {media_collection_version:1,max_collection_items:50});
      if (op.entry_point === entry("publications", "get_author_state")) return readResult("publications.get_author_state_result", { value: { next_sequence: options.nextSequence ?? "1", post_count: "0" } });
      if (op.entry_point === entry("publications", "get_post_by_idempotency_key")) {
        return options.existingPost ? readResult("publications.get_post_by_idempotency_key_result", { value: { post_id: options.existingPost } }) : undefined;
      }
      if (op.entry_point === entry("identity", "get_identity")) {
        const { account } = decode<{ account: string }>("identity.get_identity_arguments", args);
        const identity = identities.get(account);
        if (!identity) return undefined;
        return readResult("identity.get_identity_result", { value: { account, owner: account, encryption_key: identity.encryption.publicKey, key_version: 1 } });
      }
      return undefined;
    },
  });
  const chain = new ProtocolClient({ rpc: provider, deployment });
  const calls: string[] = [];
  const listed = options.indexerFriends ?? friends;
  const indexer = new IndexerClient({
    baseUrl: "https://indexer.test",
    fetch: fakeIndexerFetch(
      {
        [`/v1/graph/${me.account}`]: {
          account: me.account,
          friends: listed.map((account, i) => ({ account, since: String(i + 1), nonce: "1" })),
          pendingIncoming: [],
          pendingOutgoing: [],
          followers: [],
          following: [],
          blocked: [],
          audienceEpoch: options.epoch ?? 0,
        },
        [`/v1/keys/${me.account}`]: { items: [] },
        ...options.routes,
      },
      calls,
    ),
  });
  return { chain, indexer, calls, provider, verify: chainKeyVerifier(chain) };
}

const ref = (epoch: number) => ({ author: me.account, audienceId: new Uint8Array(0), epoch });

/** A `/v1/keys/:me` item: `epochKey` sealed to `me` by `sealer` (the attacker or the author). */
function sealedItem(epochKey: Uint8Array, epoch: number, txId: string): SealedKeyView {
  const sealed = sealEpochKey({ author: me.account, epoch, epochKey, recipient: me.account, recipientPublicKey: me.encryption.publicKey, recipientKeyVersion: 1 });
  return { author: me.account, audienceId: "", epoch, recipient: me.account, recipientKeyVersion: 1, sealedKey: toBase64url(encode("osp.envelope.sealed_key", sealed as unknown as Record<string, unknown>)), blockHeight: "120", txId };
}

describe("buildPublishPlan", () => {
  it.each([AUDIENCE.EVERYONE, AUDIENCE.FRIENDS, AUDIENCE.CUSTOM])("publishes a complete long post with a small reference for audience %s, including edits", async audience => {
    const { chain, indexer } = setup(), text = "A chapter with room to breathe.\n".repeat(2500);
    const bodies = new Map<string, Uint8Array>();
    const hostText = vi.fn((body: string, encrypted: boolean) => storePostText(body, encrypted, async bytes => {
      const url = `https://media.example/osp/test/identity/${toBase64url(hashStoredText(bytes))}`;
      bodies.set(url, new Uint8Array(bytes)); return url;
    }));
    const resolve = createPostTextResolver(async url => new Response(new Uint8Array(bodies.get(String(url))!)));
    const input = { chain, indexer, me, keys: new KeyStore(), text, audience, selectedAccounts: [alice.account], attemptId: new Uint8Array(16).fill(31), hostText };
    const first = await buildPublishPlan(input);
    const open = async (plan: typeof first, revision: number) => {
      const args = chain.contracts.decodeOperation(plan.operations.at(-1)!)!.args, envelope = args.envelope as Uint8Array;
      expect(envelope.length).toBeLessThan(4096);
      const body = decryptContent({ envelope, ...(audience !== AUDIENCE.EVERYONE && { epochKey: plan.epochKey, aad: {
        chainId: chain.chainId, author: me.account, postId: plan.postId, audience, audienceId: plan.audienceId, epoch: plan.epoch, versionNumber: revision,
      } }) });
      expect(body.text).toBe(LONG_POST_FALLBACK);
      return resolve(body, audience !== AUDIENCE.EVERYONE);
    };
    expect((await open(first, 1)).text).toBe(text);
    const second = await buildPublishPlan({ ...input, text: `${text}The end.`, edit: { postId: toBase64url(first.postId), previousVersion: toBase64url(first.contentHash), versionNumber: 2 } });
    expect(second.postId).toEqual(first.postId); expect((await open(second, 2)).text).toBe(`${text}The end.`);
    expect(hostText).toHaveBeenCalledTimes(2);
  });
  it("does not expose public attachment references in a friends-only post", async () => {
    const { chain, indexer } = setup();
    await expect(buildPublishPlan({ chain, indexer, me, keys: new KeyStore(), text: "private", audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(8), media: [{ url: "https://example.com/photo.jpg", mime: "image/jpeg", size: 10, contentHash: new Uint8Array(32) }] })).rejects.toThrow(/public at their original host/);
  });

  it("refuses to generate a competing key when historical key lookup is unavailable", async () => {
    const { chain, indexer } = setup();
    indexer.keys = async () => { throw new Error("indexer offline"); };
    await expect(buildPublishPlan({ chain, indexer, me, keys: new KeyStore(), text: "private", audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(7) })).rejects.toThrow(/could not be verified/);
  });

  it("builds [distribute_keys, publish] for a friends-only post with the current epoch", async () => {
    const { chain, indexer } = setup({ epoch: 3, nextSequence: "5" });
    const keys = new KeyStore();
    const attemptId = new Uint8Array(16).fill(7);
    const plan = await buildPublishPlan({ chain, indexer, me, keys, text: "secret hello", audience: AUDIENCE.FRIENDS, attemptId, createdAt: 1700000000000 });

    expect(plan.operations).toHaveLength(2);
    expect(plan.epoch).toBe(3);
    expect(plan.sequence).toBe("5");
    expect(plan.epochKey).toBeDefined();
    expect(plan.recipients).toEqual([alice.account, bob.account]);
    expect(plan.skipped).toEqual([]);

    const distribute = chain.contracts.decodeOperation(plan.operations[0]!);
    expect(distribute?.contract).toBe("publications");
    expect(distribute?.method).toBe("distribute_keys");
    expect(distribute?.args.author).toBe(me.account);
    expect(distribute?.args.epoch).toBe(3);
    const set = parseKeyPackageSet(distribute!.args.packages as Uint8Array);
    expect(set.epoch).toBe(3);
    expect(set.keys).toHaveLength(3);
    // alice, bob and the author can all open the epoch key
    for (const member of [me, alice, bob]) {
      const opened = openEpochKeyFromSet(set, member.account, member.encryption.secretKey);
      expect(opened && toHex(opened)).toBe(toHex(plan.epochKey!));
    }

    const publish = chain.contracts.decodeOperation(plan.operations[1]!);
    expect(publish?.method).toBe("publish");
    const args = publish!.args as { author: string; post_id: Uint8Array; sequence: string; audience: number; epoch: number; envelope: Uint8Array; content_hash: Uint8Array; idempotency_key: Uint8Array; previous_version: Uint8Array };
    expect(args.author).toBe(me.account);
    expect(args.sequence).toBe("5");
    expect(args.audience).toBe(AUDIENCE.FRIENDS);
    expect(args.epoch).toBe(3);
    expect(toHex(args.idempotency_key)).toBe(toHex(idempotencyKey(me.account, attemptId)));
    expect(toHex(args.post_id)).toBe(toHex(postId({ chainId: chain.chainId, author: me.account, sequence: "5", contentHash: args.content_hash })));
    expect(toHex(args.post_id)).toBe(toHex(plan.postId));
    expect(args.previous_version.length).toBe(0);
    // the envelope decrypts with the distributed key under the AAD the reader will rebuild
    const content = decryptContent({ envelope: args.envelope, epochKey: plan.epochKey, aad: { chainId: chain.chainId, author: me.account, audience: AUDIENCE.FRIENDS, epoch: 3, versionNumber: 1 } });
    expect(content.text).toBe("secret hello");
  });

  it("reuses a cached epoch key and hands it to the friend who does not hold it yet, in the same transaction", async () => {
    const { chain, indexer } = setup({ epoch: 2 });
    const keys = new KeyStore();
    const existing = new Uint8Array(32).fill(9);
    // bob became a friend after the key was distributed (accept_friend does not rotate the epoch)
    await keys.put(ref(2), existing, { recipients: [me.account, alice.account] });
    const plan = await buildPublishPlan({ chain, indexer, me, keys, text: "again", audience: AUDIENCE.FRIENDS, attemptId: toHex(new Uint8Array(16).fill(1)) });
    expect(plan.operations).toHaveLength(2);
    expect(plan.epochKey).toBeUndefined();
    expect(plan.recipients).toEqual([bob.account]);
    const distribute = chain.contracts.decodeOperation(plan.operations[0]!)!;
    expect(distribute.method).toBe("distribute_keys");
    const set = parseKeyPackageSet(distribute.args.packages as Uint8Array);
    expect(set.epoch).toBe(2);
    expect(set.keys).toHaveLength(1);
    expect(toBase58(set.keys[0]!.recipient)).toBe(bob.account);
    expect(toHex(openEpochKeyFromSet(set, bob.account, bob.encryption.secretKey)!)).toBe(toHex(existing));
    expect(openEpochKeyFromSet(set, alice.account, alice.encryption.secretKey)).toBeUndefined();
    const publish = chain.contracts.decodeOperation(plan.operations[1]!)!;
    expect(publish.method).toBe("publish");
    const content = decryptContent({ envelope: (publish.args as { envelope: Uint8Array }).envelope, epochKey: existing, aad: { chainId: chain.chainId, author: me.account, audience: AUDIENCE.FRIENDS, epoch: 2, versionNumber: 1 } });
    expect(content.text).toBe("again");
  });

  it("skips key distribution when every friend already holds the cached key", async () => {
    const { chain, indexer } = setup({ epoch: 2 });
    const keys = new KeyStore();
    const existing = new Uint8Array(32).fill(9);
    await keys.put(ref(2), existing, { recipients: [me.account, alice.account, bob.account] });
    const plan = await buildPublishPlan({ chain, indexer, me, keys, text: "again", audience: AUDIENCE.FRIENDS, attemptId: toHex(new Uint8Array(16).fill(1)) });
    expect(plan.operations).toHaveLength(1);
    expect(plan.epochKey).toBeUndefined();
    expect(plan.recipients).toEqual([]);
    expect(chain.contracts.decodeOperation(plan.operations[0]!)!.method).toBe("publish");
  });

  it("never reuses a legacy cached key without provenance for publishing", async () => {
    const { chain, indexer } = setup({ epoch: 2 });
    const keys = new KeyStore();
    keys.remember(ref(2), new Uint8Array(32).fill(9));
    const plan = await buildPublishPlan({ chain, indexer, me, keys, text: "again", audience: AUDIENCE.FRIENDS, attemptId: toHex(new Uint8Array(16).fill(1)) });
    expect(plan.epochKey).toBeDefined();
    expect(toHex(plan.epochKey!)).not.toBe(toHex(new Uint8Array(32).fill(9)));
    expect(plan.operations).toHaveLength(2);
  });

  it("takes friends and their encryption keys from the chain, never from the indexer", async () => {
    // The indexer lists mallory as a friend and serves a wrong key for alice; the chain knows better.
    const { chain, indexer } = setup({
      epoch: 1,
      indexerFriends: [alice.account, mallory.account, bob.account],
      routes: {
        [`/v1/profiles/${alice.account}`]: { account: alice.account, owner: alice.account, encryptionKey: toBase64url(mallory.encryption.publicKey), keyVersion: 1, profileHash: "", profileUri: "", protocolVersion: 1, deviceEpoch: 0, registeredAt: "1", updatedAt: "1", counts: { posts: 0, friends: 1, followers: 0, following: 0 } },
      },
    });
    const keys = new KeyStore();
    const plan = await buildPublishPlan({ chain, indexer, me, keys, text: "trusted", audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(4) });
    expect(plan.recipients).toEqual([alice.account, bob.account]);
    const set = parseKeyPackageSet(chain.contracts.decodeOperation(plan.operations[0]!)!.args.packages as Uint8Array);
    expect(set.keys.map((k) => toBase58(k.recipient)).sort()).toEqual([me.account, alice.account, bob.account].sort());
    // alice's real secret opens her copy: it was sealed to the key the chain records, not the indexer's
    expect(toHex(openEpochKeyFromSet(set, alice.account, alice.encryption.secretKey)!)).toBe(toHex(plan.epochKey!));
    expect(openEpochKeyFromSet(set, mallory.account, mallory.encryption.secretKey)).toBeUndefined();
  });

  it("reports friends without a registered key instead of sealing to them", async () => {
    const { chain, indexer } = setup({ epoch: 1, identities: [alice] });
    const plan = await buildPublishPlan({ chain, indexer, me, keys: new KeyStore(), text: "x", audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(4) });
    expect(plan.recipients).toEqual([alice.account]);
    expect(plan.skipped).toEqual([bob.account]);
  });

  it("fails closed when the chain cannot confirm the friends list", async () => {
    const { chain, indexer } = setup({ epoch: 1, chainDown: true });
    await expect(buildPublishPlan({ chain, indexer, me, keys: new KeyStore(), text: "x", audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(4) })).rejects.toThrow(/could not confirm/);
  });

  it("does not reuse a sealed key from the indexer whose transaction is not on chain", async () => {
    const planted = new Uint8Array(32).fill(0x42);
    const txId = "0x1220" + "ab".repeat(32);
    const { chain, indexer, verify } = setup({ epoch: 4, routes: { [`/v1/keys/${me.account}`]: { items: [sealedItem(planted, 4, txId)] } }, provider: { transactions: {}, blocks: {} } });
    const keys = new KeyStore();
    const plan = await buildPublishPlan({ chain, indexer, me, keys, text: "fresh", audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(5), verify });
    expect(plan.epochKey).toBeDefined();
    expect(toHex(plan.epochKey!)).not.toBe(toHex(planted));
    expect(keys.trusted(ref(4))).toBeUndefined();
  });

  it("refuses to publish when an existing sealed key cannot be verified because the chain is unreachable", async () => {
    const planted = new Uint8Array(32).fill(0x42);
    const txId = "0x1220" + "ab".repeat(32);
    // no `transactions` option: getTransactionsById rejects -> provenance unavailable
    const { chain, indexer, verify } = setup({ epoch: 4, routes: { [`/v1/keys/${me.account}`]: { items: [sealedItem(planted, 4, txId)] } } });
    await expect(buildPublishPlan({ chain, indexer, me, keys: new KeyStore(), text: "fresh", audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(5), verify })).rejects.toThrow(/could not be verified/);
  });

  it("reuses the key verified from chain history and distributes it to friends the chain record does not name", async () => {
    const epochKey = newEpochKey();
    const txId = "0x1220" + "cd".repeat(32);
    const blockId = "0x1220" + "ef".repeat(32);
    // the author distributed the key (to itself and alice) from another device
    const { bytes: packages, set } = buildKeyPackageSet({
      author: me.account,
      epoch: 4,
      epochKey,
      recipients: [
        { address: me.account, publicKey: me.encryption.publicKey, keyVersion: 1 },
        { address: alice.account, publicKey: alice.encryption.publicKey, keyVersion: 1 },
      ],
    });
    const mine = set.keys.find((k) => toBase58(k.recipient) === me.account)!;
    const item: SealedKeyView = { author: me.account, audienceId: "", epoch: 4, recipient: me.account, recipientKeyVersion: 1, sealedKey: toBase64url(encode("osp.envelope.sealed_key", mine as unknown as Record<string, unknown>)), blockHeight: "120", txId };
    const event = encode("publications.keys_distributed_event", { author: me.account, audience_id: new Uint8Array(0), epoch: 4, packages, timestamp: "1" });
    const { chain, indexer, verify } = setup({
      epoch: 4,
      routes: { [`/v1/keys/${me.account}`]: { items: [item] } },
      provider: {
        transactions: { [txId]: { transaction: { id: txId }, containing_blocks: [blockId] } },
        blocks: { [blockId]: { block_id: blockId, block_height: "120", receipt: fakeBlockReceipt(txId, [{ source: deployment.contracts.publications.address, name: "osp.publications.keys_distributed", data: event }]) } },
      },
    });
    const keys = new KeyStore();
    const plan = await buildPublishPlan({ chain, indexer, me, keys, text: "same key", audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(6), verify });
    expect(plan.epochKey).toBeUndefined();
    expect(plan.recipients).toEqual([bob.account]);
    const trusted = keys.trusted(ref(4));
    expect(trusted && toHex(trusted.key)).toBe(toHex(epochKey));
    expect(trusted?.recipients.sort()).toEqual([me.account, alice.account].sort());
    const publish = chain.contracts.decodeOperation(plan.operations[1]!)!;
    const content = decryptContent({ envelope: (publish.args as { envelope: Uint8Array }).envelope, epochKey, aad: { chainId: chain.chainId, author: me.account, audience: AUDIENCE.FRIENDS, epoch: 4, versionNumber: 1 } });
    expect(content.text).toBe("same key");
  });

  it("builds a plaintext publish for everyone and media refs", async () => {
    const { chain, indexer, calls } = setup();
    const keys = new KeyStore();
    const plan = await buildPublishPlan({
      chain,
      indexer,
      me,
      keys,
      text: "public post",
      audience: AUDIENCE.EVERYONE,
      attemptId: new Uint8Array(16).fill(2),
      media: [{ url: "https://cdn.example.org/a.png", mime: "image/png", size: 1234, contentHash: new Uint8Array(32).fill(4) }],
    });
    expect(plan.operations).toHaveLength(1);
    expect(calls).toEqual([]);
    const args = chain.contracts.decodeOperation(plan.operations[0]!)!.args as { epoch: number; media: Array<{ mime: string; locations: string[] }>; envelope: Uint8Array };
    // absent audience (everyone = 0): read without default filling, see decodeCallArgs
    expect(decodeCallArgs("publications.publish_arguments", plan.operations[0]!).audience ?? AUDIENCE.EVERYONE).toBe(AUDIENCE.EVERYONE);
    expect(args.media[0]?.mime).toBe("image/png");
    expect(args.media[0]?.locations).toEqual(["https://cdn.example.org/a.png"]);
    expect(decryptContent({ envelope: args.envelope }).text).toBe("public post");
  });

  it("edits publish a new version under the same post id with previous_version", async () => {
    const { chain, indexer } = setup();
    const keys = new KeyStore();
    const id = new Uint8Array(32).fill(5);
    const prev = new Uint8Array(32).fill(6);
    const plan = await buildPublishPlan({
      chain,
      indexer,
      me,
      keys,
      text: "edited",
      audience: AUDIENCE.EVERYONE,
      attemptId: new Uint8Array(16).fill(3),
      edit: { postId: toBase64url(id), previousVersion: toBase64url(prev), versionNumber: 2 },
    });
    const args = chain.contracts.decodeOperation(plan.operations[0]!)!.args as { post_id: Uint8Array; previous_version: Uint8Array; sequence: string };
    expect(toHex(args.post_id)).toBe(toHex(id));
    expect(toHex(args.previous_version)).toBe(toHex(prev));
    expect(args.sequence).toBe("0");
    expect(plan.versionNumber).toBe(2);
  });

  it("finds an existing post by idempotency key before any retry", async () => {
    const existing = new Uint8Array(32).fill(8);
    const { chain } = setup({ existingPost: existing });
    const found = await findExistingPost(chain, me.account, new Uint8Array(16).fill(7));
    expect(found && toHex(found)).toBe(toHex(existing));
    const { chain: fresh } = setup();
    expect(await findExistingPost(fresh, me.account, new Uint8Array(16).fill(7))).toBeUndefined();
  });

  it("rejects posts above the envelope limit", async () => {
    const { chain, indexer } = setup();
    await expect(buildPublishPlan({ chain, indexer, me, keys: new KeyStore(), text: "x".repeat(5000), audience: AUDIENCE.EVERYONE, attemptId: new Uint8Array(16) })).rejects.toThrow(/limit/);
  });
});

it("publishes a photo-only encrypted post: only authorized friends can locate and decrypt the image", async () => {
  const { chain,indexer } = setup({ epoch: 4 });
  const source = utf8("private photo pixels"), encrypted = encryptMedia(source);
  const attachment = { url: "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm",mime: "image/jpeg",size: encrypted.ciphertext.length,contentHash: encrypted.contentHash,altText: "Private caption",encryption: { key: toBase64url(encrypted.key),nonce: toBase64url(encrypted.nonce) } };
  const input = { chain,indexer,me,keys: new KeyStore(),text: "",audience: AUDIENCE.FRIENDS,attemptId: new Uint8Array(16).fill(19),media: [attachment] } as const;
  const plan = await buildPublishPlan({ ...input,media: [...input.media] });
  const args = chain.contracts.decodeOperation(plan.operations.at(-1)!)!.args;
  expect(args.media).toEqual([]);
  const wire = args.envelope as Uint8Array;
  expect(new TextDecoder().decode(wire)).not.toContain(attachment.url);
  expect(new TextDecoder().decode(wire)).not.toContain(attachment.altText);
  const set = parseKeyPackageSet(chain.contracts.decodeOperation(plan.operations[0]!)!.args.packages as Uint8Array);
  const epochKey = openEpochKeyFromSet(set,alice.account,alice.encryption.secretKey)!;
  expect(openEpochKeyFromSet(set,mallory.account,mallory.encryption.secretKey)).toBeUndefined();
  const post = { postId: toBase64url(plan.postId),contentHash: toBase64url(plan.contentHash),envelope: toBase64url(wire),author: me.account,audience: 1,audienceId: "",epoch: 4,versionNumber: 1,state: 0 } as PostView;
  const friendKeys = new KeyStore(); await friendKeys.put(ref(4),epochKey);
  const opened = await openPost(post,{ chainId: chain.chainId,keys: friendKeys,me: alice });
  expect(opened.status).toBe("decrypted");
  if (opened.status !== "decrypted") throw new Error("Could not decrypt");
  const photo = opened.content.media[0]!;
  expect(photo.locations).toEqual([attachment.url]);
  expect(openMedia(encrypted.ciphertext,photo.content_hash,{ key: photo.mediaKey!,nonce: photo.nonce })).toEqual(source);
  expect((await openPost(post,{ chainId: chain.chainId,keys: new KeyStore(),me: mallory })).status).toBe("no-key");
  // The same stored ciphertext can survive an edit, with a new content key and wrapped image key.
  const edited = await buildPublishPlan({ ...input,media: [...input.media],text: "Updated caption",edit: { postId: post.postId,previousVersion: post.contentHash,versionNumber: 2 } });
  const envelope = decodeEnvelope(chain.contracts.decodeOperation(edited.operations.at(-1)!)!.args.envelope as Uint8Array);
  const aad = { chainId: chain.chainId,author: me.account,audience: 1,epoch: 4,versionNumber: 2,postId: plan.postId };
  const body = decryptContent({ envelope,epochKey: edited.epochKey,aad });
  const key = unwrapMediaKey(body.media[0]!.wrapped_key,unwrapContentKey(envelope,edited.epochKey!,aad),body.media[0]!.content_hash);
  expect(openMedia(encrypted.ciphertext,body.media[0]!.content_hash,{ key,nonce: body.media[0]!.nonce })).toEqual(source);
  await expect(buildPublishPlan({ ...input,media: [...input.media],audience: AUDIENCE.EVERYONE })).rejects.toThrow(/private attachments/);
});


describe("native poll publishing", () => {
  const poll = () => ({ question: "Which?", options: ["A", "B"], closes_at: String(Date.now() + 3600000) });
  it("includes the poll in the signed publication without a reaction or reward vote", async () => {
    const { chain, indexer } = setup();
    vi.spyOn(chain.reads.publications, "get_poll").mockResolvedValue({ now: String(Date.now()) });
    const definition = poll();
    const plan = await buildPublishPlan({ chain, indexer, me, keys: new KeyStore(), text: definition.question, poll: definition, audience: AUDIENCE.EVERYONE, attemptId: new Uint8Array(16).fill(9) });
    expect(plan.operations).toHaveLength(1);
    const operation = chain.contracts.decodeOperation(plan.operations[0]!);
    expect(operation?.method).toBe("publish");
    expect(operation?.args.poll).toEqual(definition);
  });
  it("refuses an older contract instead of losing poll fields silently", async () => {
    const { chain, indexer } = setup();
    vi.spyOn(chain.reads.publications, "get_poll").mockResolvedValue({ now: "0" });
    await expect(buildPublishPlan({ chain, indexer, me, keys: new KeyStore(), text: "Which?", poll: poll(), audience: AUDIENCE.EVERYONE, attemptId: new Uint8Array(16).fill(9) })).rejects.toThrow("not enabled polls");
  });
  it("rejects private polls and duplicate answers before submitting", async () => {
    const { chain, indexer } = setup();
    const input = { chain, indexer, me, keys: new KeyStore(), text: "Which?", poll: poll(), audience: AUDIENCE.FRIENDS, attemptId: new Uint8Array(16).fill(9) } as const;
    await expect(buildPublishPlan(input)).rejects.toThrow("new public post");
    await expect(buildPublishPlan({ ...input, poll: { ...poll(), options: ["Yes", " yes "] } })).rejects.toThrow("different");
  });
});

describe('selected people',()=>{
 it('shares with a non-friend, authenticates the recipient list and isolates other private posts',async()=>{
  const {chain,indexer}=setup({friends:[],identities:[alice,bob]});
  const plan=await buildPublishPlan({chain,indexer,me,keys:new KeyStore(),text:'three people only',audience:AUDIENCE.CUSTOM,selectedAccounts:[alice.account],attemptId:new Uint8Array(16).fill(70)});
  const calls=plan.operations.map(o=>chain.contracts.decodeOperation(o)!);
  const packages=parseKeyPackageSet(calls[0]!.args.packages as Uint8Array);
  const key=openEpochKeyFromSet(packages,alice.account,alice.encryption.secretKey)!;
  expect(openEpochKeyFromSet(packages,bob.account,bob.encryption.secretKey)).toBeUndefined();
  const args=calls.at(-1)!.args;
  const content=decryptContent({envelope:decodeEnvelope(args.envelope as Uint8Array),epochKey:key,aad:{chainId:chain.chainId,author:me.account,audience:AUDIENCE.CUSTOM,audienceId:plan.audienceId,epoch:plan.epoch,versionNumber:1}}) as {text:string;share_with:string[]};
  expect(content.text).toBe('three people only');expect(content.share_with).toEqual([alice.account]);
  const second=await buildPublishPlan({chain,indexer,me,keys:new KeyStore(),text:'different people',audience:AUDIENCE.CUSTOM,selectedAccounts:[bob.account],attemptId:new Uint8Array(16).fill(71)});
  expect(toBase64url(second.audienceId!)).not.toBe(toBase64url(plan.audienceId!));
  expect(toBase64url(second.epochKey!)).not.toBe(toBase64url(key));
 });
 it('fails closed for unregistered people and permits only-me private posts',async()=>{
  const {chain,indexer}=setup({identities:[]});
  const input={chain,indexer,me,keys:new KeyStore(),text:'private',audience:AUDIENCE.CUSTOM,attemptId:new Uint8Array(16).fill(80)};
  await expect(buildPublishPlan({...input,selectedAccounts:[alice.account]})).rejects.toThrow('no registered encryption key');
  const plan=await buildPublishPlan(input);expect(plan.recipients).toEqual([]);expect(plan.epochKey).toHaveLength(32);
 });
});

it('revokes a selected reader by encrypting the edited version with a fresh key',async()=>{
  const {chain,indexer}=setup({friends:[],identities:[alice,bob]});
  const base={chain,indexer,me,keys:new KeyStore(),text:'private version',audience:AUDIENCE.CUSTOM};
  const first=await buildPublishPlan({...base,selectedAccounts:[alice.account],attemptId:new Uint8Array(16).fill(91)});
  const edited=await buildPublishPlan({...base,selectedAccounts:[bob.account],attemptId:new Uint8Array(16).fill(92),edit:{postId:toBase64url(first.postId),previousVersion:toBase64url(first.contentHash),versionNumber:2}});
  const calls=edited.operations.map(op=>chain.contracts.decodeOperation(op)!);
  const set=parseKeyPackageSet(calls[0]!.args.packages as Uint8Array);
  expect(openEpochKeyFromSet(set,alice.account,alice.encryption.secretKey)).toBeUndefined();
  const key=openEpochKeyFromSet(set,bob.account,bob.encryption.secretKey)!;
  const envelope=decodeEnvelope(calls.at(-1)!.args.envelope as Uint8Array);
  const aad={chainId:chain.chainId,author:me.account,postId:first.postId,audience:2,audienceId:edited.audienceId,epoch:edited.epoch,versionNumber:2};
  expect(()=>decryptContent({envelope,epochKey:first.epochKey,aad})).toThrow();
  expect(decryptContent({envelope,epochKey:key,aad}).share_with).toEqual([bob.account]);
});

it.each(["voice", "video"] as const)("publishes private %s with only a sealed reference and retains playback across edits", async kind => {
  const { chain, indexer } = setup({ epoch: 4 });
  const source = utf8("binary audio/video fixture");
  const media = prepareClip({ bytes: source, mime: kind === "voice" ? "audio/webm" : "video/mp4", durationMs: 15000 }, kind, chain, true);
  const input = { chain, indexer, me, keys: new KeyStore(), text: "", audience: AUDIENCE.FRIENDS,
    media: [media], attemptId: new Uint8Array(16).fill(34) } as const;
  const first = await buildPublishPlan({ ...input, media: [media] });
  const edit = await buildPublishPlan({ ...input, media: [{ ...media, archiveBytes: undefined }], text: "Updated",
    edit: { postId: toBase64url(first.postId), previousVersion: toBase64url(first.contentHash), versionNumber: 2 } });
  for (const plan of [first, edit]) {
    const fields = chain.contracts.decodeOperation(plan.operations.at(-1)!)!.args;
    expect(fields.media).toEqual([]);
    const envelope = fields.envelope as Uint8Array;
    expect(new TextDecoder().decode(envelope)).not.toContain(media.url);
    const packages = parseKeyPackageSet(chain.contracts.decodeOperation(plan.operations[0]!)!.args.packages as Uint8Array);
    const readerKey = openEpochKeyFromSet(packages, alice.account, alice.encryption.secretKey)!;
    expect(openEpochKeyFromSet(packages, mallory.account, mallory.encryption.secretKey)).toBeUndefined();
    const keys = new KeyStore();
    await keys.put(ref(plan.epoch), readerKey);
    const post = { postId: toBase64url(first.postId), author: me.account, envelope: toBase64url(envelope),
      audience: AUDIENCE.FRIENDS, audienceId: "", contentHash: toBase64url(plan.contentHash), epoch: plan.epoch,
      versionNumber: plan.versionNumber, state: 0 } as PostView;
    const result = await openPost(post, { chainId: chain.chainId, keys, me: alice });
    if (result.status !== "decrypted") throw new Error("Authorized friend could not open the post.");
    const reference = result.content.media[0]!;
    expect(reference.locations).toEqual([media.url]);
    expect(openMedia(bytesOf(media.archiveBytes), reference.content_hash, { key: reference.mediaKey!, nonce: reference.nonce })).toEqual(source);
  }
});

it("builds a quote-only top-level publication with no copied source content or media", async () => {
  const {chain,indexer}=setup();
  const quote={postId:toBase64url(new Uint8Array(32).fill(61)),version:toBase64url(new Uint8Array(32).fill(62))};
  const plan=await buildPublishPlan({chain,indexer,me,keys:new KeyStore(),text:'',audience:AUDIENCE.EVERYONE,quote,attemptId:new Uint8Array(16).fill(63)});
  expect(plan.operations).toHaveLength(1);
  const args=chain.contracts.decodeOperation(plan.operations[0]!)!.args;
  expect(args.quote_post_id).toEqual(bytesOf(quote.postId)); expect(args.quote_version).toEqual(bytesOf(quote.version));
  expect((args.reply_to as Uint8Array)?.length??0).toBe(0);
  expect(decryptContent({envelope:args.envelope as Uint8Array}).text).toBe('');
  expect(args.media).toEqual([]);
});

describe("media collections", () => {
  const attachment = (index: number, encrypted = false) => {
    const bytes = utf8(`image ${index}`), protectedMedia = encrypted ? encryptMedia(bytes) : undefined;
    return {id:index.toString(16).padStart(32,"0"),caption:`Caption ${index}`,mime:"image/jpeg",size:protectedMedia?.ciphertext.length ?? bytes.length,
      url:`osp-photo://${deployment.contracts.publications.address}/${toBase64url(new Uint8Array(32).fill(index))}`,contentHash:hashStoredText(protectedMedia?.ciphertext ?? bytes),
      ...(protectedMedia && {encryption:{key:toBase64url(protectedMedia.key),nonce:toBase64url(protectedMedia.nonce)}})};
  };
  it("atomically groups 50 independent media records under a parent with no media upload", async () => {
    const {chain,indexer}=setup({nextSequence:"17"});
    const media=Array.from({length:50},(_,index)=>attachment(index+1));
    const plan=await buildCollectionPlan({chain,indexer,me,keys:new KeyStore(),text:`An exhibition\n\n[[osp-media:${media[2]!.id}]]`,audience:0,attemptId:new Uint8Array(16).fill(9),media});
    const ops=plan.operations.map(op=>chain.contracts.decodeOperation(op)).filter(op=>op?.method==="publish");
    expect(ops).toHaveLength(51);const parent=ops[0]!.args;
    expect(parent.media).toEqual([]);expect(parent.media_items).toHaveLength(50);expect(parent.sequence).toBe("17");
    const ids=parent.media_items as Uint8Array[];
    for(let i=0;i<50;i++){
      expect(ops[i+1]!.args.post_id).toEqual(ids[i]);expect(ops[i+1]!.args.media_parent).toEqual(plan.postId);
      expect(ops[i+1]!.args.sequence).toBe(String(i+18));
      expect(ops[i+1]!.args.media_follow_parent).toBe(true);
      expect(decryptContent({envelope:decodeEnvelope(ops[i+1]!.args.envelope as Uint8Array),aad:{chainId:chain.chainId,author:me.account,audience:0,epoch:0,versionNumber:1}}).text).toBe(`Caption ${i+1}`);
    }
    const root=decryptContent({envelope:decodeEnvelope(parent.envelope as Uint8Array),aad:{chainId:chain.chainId,author:me.account,audience:0,epoch:0,versionNumber:1}});
    expect(root.text).toContain(toHex(ids[2]!));expect(root.text).not.toContain(media[2]!.id);
  });
  it("uses one friends epoch key for every following item, rather than overwriting earlier reading keys", async () => {
    const {chain,indexer}=setup();
    const plan=await buildCollectionPlan({chain,indexer,me,keys:new KeyStore(),text:"Private exhibition",audience:1,attemptId:new Uint8Array(16).fill(8),media:[attachment(1,true),attachment(2,true)]});
    const keys=plan.operations.map(op=>chain.contracts.decodeOperation(op)).filter(op=>op?.method==="distribute_keys");
    expect(keys).toHaveLength(1);expect(plan.children?.filter(child=>child.epochKey)).toHaveLength(1);
    const key=plan.children![0]!.epochKey!;
    for(const publication of plan.operations.map(op=>chain.contracts.decodeOperation(op)).filter(op=>op?.method==="publish")){
      const args=publication!.args;
      const opened=decryptContent({envelope:decodeEnvelope(args.envelope as Uint8Array),epochKey:key,aad:{chainId:chain.chainId,author:me.account,audience:1,epoch:0,versionNumber:1}});
      expect(opened.text).toBeTruthy();expect(args.media).toEqual([]);
    }
  });
  it("rejects item 51 before producing operations",async()=>{
    const {chain,indexer}=setup();
    await expect(buildCollectionPlan({chain,indexer,me,keys:new KeyStore(),text:"Too many",audience:0,attemptId:new Uint8Array(16),media:Array.from({length:51},(_,i)=>attachment(i+1))})).rejects.toThrow("50");
  });
});

it("edits only changed collection captions and retains the original media ids and engagement targets",async()=>{
 const {chain,indexer}=setup();const media=Array.from({length:2},(_,index)=>({id:(index+1).toString(16).padStart(32,"0"),url:`https://media.test/${index}.jpg`,mime:"image/jpeg",size:100,contentHash:new Uint8Array(32).fill(index+7),caption:`Caption ${index}`}));
 const original=await buildCollectionPlan({chain,indexer,me,keys:new KeyStore(),text:"Collection",audience:0,attemptId:new Uint8Array(16).fill(5),media});
 const edited=media.map((item,index)=>({...item,child:{postId:toBase64url(original.children![index]!.postId),previousVersion:toBase64url(original.children![index]!.contentHash),versionNumber:2,audience:0,caption:item.caption,selectedAccounts:[],followParent:true,mediaKind:1,mediaHash:toBase64url(item.contentHash)}}));
 edited[1]!.caption="Updated caption";
 const plan=await buildCollectionPlan({chain,indexer,me,keys:new KeyStore(),text:"Updated collection",audience:0,attemptId:new Uint8Array(16).fill(6),media:edited,mediaItems:original.children!.map(child=>child.postId),edit:{postId:toBase64url(original.postId),previousVersion:toBase64url(original.contentHash),versionNumber:2}});
 const ops=plan.operations.map(op=>chain.contracts.decodeOperation(op)).filter(op=>op?.method==="publish");
 expect(ops).toHaveLength(2);expect(ops[0]!.args.post_id).toEqual(original.postId);expect(ops[1]!.args.post_id).toEqual(original.children![1]!.postId);expect(ops[1]!.args.media_parent).toEqual(original.postId);
});
