import { expect, it } from "vitest";
import { toBase64url } from "@osp/sdk";
import { IndexerDb, KoinosChain, createIndexer, loadConfig, replayProjections } from "./index.js";
import { ChainBuilder, FakeProvider, ospEvent, testDeployment, tx } from "./testing/fake-chain.js";

it("indexes exact earned totals, combines the paid reaction notification, and replays deterministically", async () => {
  const deployment = { ...testDeployment(), appreciation: true }, builder = new ChainBuilder(deployment);
  const id = new Uint8Array(32).fill(31), author = deployment.contracts.identity.address, actor = deployment.contracts.relationships.address;
  builder.block([tx([ospEvent(deployment, "osp.publications.published", { author, post_id: id, sequence: "1", version_number: 1, content_hash: new Uint8Array(32).fill(2), envelope: new Uint8Array([1]), audience: 0, timestamp: "1000", protocol_version: 1 }, [author])])]);
  builder.block([tx([
    ospEvent(deployment, "osp.publications.reaction", { actor, post_id: id, post_author: author, reaction: 1, removed: false, exclusive: true, timestamp: "2000" }, [actor, author]),
    ospEvent(deployment, "osp.token.appreciation_tipped", { account: actor, recipient: author, post_id: id, reaction: 1, value: "25000000", total: "25000000", nonce: new Uint8Array(16), comment: false }, [actor, author]),
  ])]);
  const indexer = createIndexer({ config: loadConfig({ OSP_NETWORK: "test", OSP_INDEXER_DB: ":memory:" }, { deployment }), db: IndexerDb.memory(), chain: new KoinosChain(new FakeProvider(builder), deployment) });
  try {
    await indexer.syncer!.syncToHead();
    const post = () => indexer.api.inject(`/v1/posts/${toBase64url(id)}`);
    expect((await post()).json().appreciationEarned).toBe("25000000");
    const notices = (await indexer.api.inject(`/v1/notifications/${author}`)).json().items;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ kind: "appreciation", actor, data: { value: "25000000", comment: false } });
    expect((await indexer.api.inject(`/v1/token/${actor}/activity`)).json().items).toEqual([expect.objectContaining({ kind: "osp.token.appreciation_tipped", value: "25000000" })]);
    const before = (await post()).json(); replayProjections(indexer.db);
    expect((await post()).json()).toEqual(before);
    expect((await indexer.api.inject(`/v1/notifications/${author}`)).json().items).toEqual(notices);
  } finally { await indexer.close(); }
});
