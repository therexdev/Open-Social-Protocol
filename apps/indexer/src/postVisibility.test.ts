import { expect, it } from "vitest";
import { toBase64url } from "@osp/sdk";
import { IndexerDb, KoinosChain, createIndexer, loadConfig, replayProjections } from "./index.js";
import { ChainBuilder, FakeProvider, ospEvent, testDeployment, tx } from "./testing/fake-chain.js";

it("moves an edited post out of the public feed and back again without changing its identity or losing history", async () => {
  const deployment = testDeployment(), builder = new ChainBuilder(deployment), id = new Uint8Array(32).fill(61);
  const author = deployment.contracts.identity.address;
  let index = 0;
  const publish = (audience: number) => { builder.block([tx([ospEvent(deployment, "osp.publications.published", {
    author, post_id: id, sequence: "1", version_number: index + 1, content_hash: new Uint8Array(32).fill(index + 2),
    previous_version: index ? new Uint8Array(32).fill(index + 1) : new Uint8Array(), envelope: Uint8Array.of(index + 1),
    audience, timestamp: String(1000 + index), protocol_version: 1,
  }, [author])])]); index++; };
  publish(0);
  const provider = new FakeProvider(builder), indexer = createIndexer({ config: loadConfig({ OSP_NETWORK: "test", OSP_INDEXER_DB: ":memory:" }, { deployment }), db: IndexerDb.memory(), chain: new KoinosChain(provider, deployment) });
  try {
    await indexer.syncer!.syncToHead();
    const publicPosts = async () => (await indexer.api.inject("/v1/feed?scope=public")).json().items;
    expect(await publicPosts()).toHaveLength(1);
    publish(1); await indexer.syncer!.syncToHead();
    expect((await indexer.api.inject(`/v1/posts/${toBase64url(id)}`)).json().audience).toBe(1);
    expect(await publicPosts()).toHaveLength(0);
    publish(0); await indexer.syncer!.syncToHead();
    expect(await publicPosts()).toHaveLength(1);
    const post = (await indexer.api.inject(`/v1/posts/${toBase64url(id)}`)).json();
    expect(post).toMatchObject({ postId: toBase64url(id), audience: 0, versionNumber: 3 });
    expect(post.versions).toHaveLength(3);
    replayProjections(indexer.db);
    expect((await indexer.api.inject(`/v1/posts/${toBase64url(id)}`)).json()).toEqual(post);
  } finally { await indexer.close(); }
});
