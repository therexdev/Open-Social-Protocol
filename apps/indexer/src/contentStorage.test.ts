import { afterEach, expect, it, vi } from "vitest";
import { contentHash, contentReference, contentReferenceUri, encodeContentReference, encodeProfile, identityFromSeed, toBase64url, utf8 } from "@osp/sdk";
import { IndexerDb, KoinosChain, createIndexer, loadConfig, replayProjections } from "./index.js";
import { ChainBuilder, FakeProvider, testDeployment, ospEvent, tx } from "./testing/fake-chain.js";
afterEach(() => vi.unstubAllGlobals());

it("syncs and replays during a hosting outage, then hydrates posts and searchable profiles without changing the ledger checkpoint", async () => {
  const deployment = testDeployment(), builder = new ChainBuilder(deployment);
  const me = identityFromSeed(new Uint8Array(32).fill(81)), bytes = utf8("post envelope bytes"), ref = contentReference(bytes), profile = encodeProfile({ display_name: "Hosted Alice", bio: "Hello" }), profileRef = contentReference(profile), id = new Uint8Array(32).fill(6);
  builder.block([tx([
    ospEvent(deployment, "osp.identity.registered", { account: me.account, encryption_key: me.encryption.publicKey, key_version: 1, profile_hash: contentHash(profile), profile_uri: contentReferenceUri(profileRef), protocol_version: 1, timestamp: String(builder.baseTimestamp) }, [me.account]),
    ospEvent(deployment, "osp.publications.published", { author: me.account, post_id: id, sequence: "1", version_number: 1, content_hash: ref.digest, envelope: encodeContentReference(ref), audience: 0, timestamp: String(builder.baseTimestamp), protocol_version: 1 }, [me.account]),
  ])]);
  const fetchFn = vi.fn().mockRejectedValue(Error("hosting offline")); vi.stubGlobal("fetch", fetchFn);
  const config = loadConfig({ OSP_NETWORK: "test", OSP_INDEXER_DB: ":memory:", OSP_CONTENT_PUBLIC_URL: "https://media.example" }, { deployment });
  const indexer = createIndexer({ config, db: IndexerDb.memory(), chain: new KoinosChain(new FakeProvider(builder), deployment) });
  try {
    await indexer.syncer!.syncToHead();
    const checkpoint = indexer.db.lastCheckpoint();
    expect(fetchFn).not.toHaveBeenCalled();
    for (const route of ["/v1/feed", "/v2/feed", `/v1/accounts/${me.account}/posts`]) {
      const response = await indexer.api.inject({ method: "GET", url: `${route}?limit=5&content=deferred` });
      const feed = response.json();
      expect(feed.items[0].envelope).toBe(toBase64url(encodeContentReference(ref)));
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.headers["server-timing"]).toMatch(/^app;dur=\d+\.\d$/);
    }
    const profiles = await indexer.api.inject("/v1/profiles?content=deferred");
    expect(profiles.json().items[0].profileUri).toBe(contentReferenceUri(profileRef));
    expect(fetchFn).not.toHaveBeenCalled();
    const path = `/v1/posts/${toBase64url(id)}`;
    expect((await indexer.api.inject({ method: "GET", url: path })).json().envelope).toBe(toBase64url(encodeContentReference(ref)));
    replayProjections(indexer.db);
    expect(indexer.db.lastCheckpoint()).toEqual(checkpoint);
    fetchFn.mockImplementation(async (url: string) => new Response(new Uint8Array(url.endsWith(toBase64url(ref.digest)) ? bytes : profile)));
    const hydrated = await indexer.api.inject({ method: "GET", url: path });
    expect(hydrated.json()).toMatchObject({ envelope: toBase64url(bytes), contentHash: toBase64url(ref.digest) });
    expect(hydrated.headers["server-timing"]).toMatch(/^app;dur=\d+\.\d, content;dur=\d+\.\d$/);
    const people = (await indexer.api.inject({ method: "GET", url: "/v1/people?query=Hosted" })).json();
    expect(people.items).toHaveLength(1);
    expect(people.items[0].profileUri).toBe(`data:application/x-osp-profile;base64,${toBase64url(profile)}`);
    for (const route of [`/v1/messages/${me.account}/${me.account}`, `/v1/keys/${me.account}`, `/v1/notifications/${me.account}`]) {
      expect((await indexer.api.inject(route)).headers["cache-control"]).toBe("no-store");
    }
    expect(indexer.db.lastCheckpoint()).toEqual(checkpoint);
  } finally { await indexer.close(); }
});

it("fetches only the requested People page for an empty search, while retaining hosted nickname matches", async () => {
  const deployment = testDeployment(), builder = new ChainBuilder(deployment);
  const profiles = Array.from({ length: 3 }, (_, i) => {
    const identity = identityFromSeed(new Uint8Array(32).fill(90 + i));
    const bytes = encodeProfile({ display_name: `Person ${i}`, bio: "Hello" });
    return { identity, bytes, ref: contentReference(bytes) };
  });
  builder.block([tx(profiles.map(({ identity, ref }) => ospEvent(deployment, "osp.identity.registered", { account: identity.account, encryption_key: identity.encryption.publicKey, key_version: 1, profile_hash: ref.digest, profile_uri: contentReferenceUri(ref), protocol_version: 1, timestamp: String(builder.baseTimestamp) }, [identity.account])))]);
  const fetchFn = vi.fn(async (url: string) => {
    const profile = profiles.find(p => url.endsWith(toBase64url(p.ref.digest)));
    return new Response(profile ? new Uint8Array(profile.bytes) : null, { status: profile ? 200 : 404 });
  });
  vi.stubGlobal("fetch", fetchFn);
  const config = loadConfig({ OSP_NETWORK: "test", OSP_INDEXER_DB: ":memory:", OSP_CONTENT_PUBLIC_URL: "https://media.example" }, { deployment });
  const indexer = createIndexer({ config, db: IndexerDb.memory(), chain: new KoinosChain(new FakeProvider(builder), deployment) });
  try {
    await indexer.syncer!.syncToHead();
    const page = (await indexer.api.inject("/v1/people?limit=1")).json();
    expect(page.items).toHaveLength(1);
    expect(page.items[0].profileUri).toMatch(/^data:application\/x-osp-profile;base64,/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const matched = (await indexer.api.inject("/v1/people?query=Person%202")).json();
    expect(matched.items.map((item: { account: string }) => item.account)).toEqual([profiles[2]!.identity.account]);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  } finally { await indexer.close(); }
});
