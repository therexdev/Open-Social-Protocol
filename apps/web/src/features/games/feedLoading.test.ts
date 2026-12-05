import { afterEach, expect, it, vi } from "vitest";
import { ABIS, claimsAbi } from "@osp/proto";
import { ProtocolClient, Signer, GAME_DAY, contentHash, contentReference, contentReferenceUri, encode, toBase64url, utf8 } from "@osp/sdk";
import { ClaimsClient } from "./client";
import { fakeProvider, fixtureDeployment } from "../../testing/fixtures";
import type { PostView } from "../../api/indexer";
const alice = Signer.fromSeed("feed-alice").getAddress(), bob = Signer.fromSeed("feed-bob").getAddress();
afterEach(() => vi.restoreAllMocks());
function fixture() {
  const deployment = fixtureDeployment(), address = Signer.fromSeed("claims-loading").getAddress(), now = Date.now();
  const input = { statement: "A verified prediction.", confirmsAt: now + 20 * GAME_DAY };
  const bytes = utf8(JSON.stringify({ version: 2, question: input.statement, options: ["Agree", "Disagree"], claim: input }));
  const ref = contentReferenceUri(contentReference(bytes)), hash = contentHash(utf8("publication")), id = new Uint8Array(32).fill(12);
  const state = { agrees: 2, state: 0, audience: 0, fail: false, version: hash, actor: alice, claims: 0, wrongContract: false };
  const raw = { post_id: id, content_hash: hash, snapshot_ref: ref, author: address, resolver: address, rules_version: 2,
    created_at: String(now), closes_at: String(now + 13 * GAME_DAY), confirms_at: String(input.confirmsAt), expires_at: String(now + 34 * GAME_DAY), created_block: "10" };
  const provider = fakeProvider({ onRead: op => {
    if (state.fail) throw Error("offline");
    const abi = op.contract_id === address ? claimsAbi : ABIS.publications;
    const [method, definition] = Object.entries(abi.methods).find(([, method]) => method.entry_point === op.entry_point)!;
    let result: unknown;
    if (method === "get_claims_contract") result = { version: 1, address };
    if (method === "get_status") result = { version: 2, publications: state.wrongContract ? bob : deployment.contracts.publications.address };
    if (method === "get_claim") { state.claims++; result = { value: { ...raw, agrees: state.agrees }, answer: { post_id: id, actor: state.actor, option: state.actor === alice ? 0 : 1 }, now: String(now) }; }
    if (method === "get_post") result = { value: { author: address, state: state.state, audience: state.audience, latest_version: state.version, version_count: 1 } };
    return encode(definition.return, result as never);
  } });
  provider.getHeadInfo = vi.fn(async () => ({ head_block_time: String(now), last_irreversible_block: "20" }) as never);
  const protocol = new ProtocolClient({ deployment, rpc: provider }), loader = vi.fn(async () => bytes); protocol.contracts.contentLoader = loader;
  const game = new ClaimsClient(protocol);
  const post = { postId: toBase64url(id), contentHash: toBase64url(hash), author: address, state: 0, audience: 0, versionNumber: 1, poll: { definition: { question: ref, forecast: {} } } } as PostView;
  return { game, state, provider, loader, post, input };
}
it("loads a verified full card with counts and shares duplicate reads", async () => {
  const f = fixture(), read = f.game.feed(f.post, alice); expect(f.game.feed(f.post, alice)).toBe(read);
  expect(await read).toMatchObject({ statement: f.input.statement, agrees: 2, viewerChoice: "agree", confirming: false });
  expect(f.loader).toHaveBeenCalledOnce(); expect(f.state.claims).toBe(1);
  expect(f.game.peekFeed(f.post, bob)).toBeUndefined();
  f.state.actor = bob; expect((await f.game.feed(f.post, bob)).viewerChoice).toBe("disagree");
});
it("reads data while head verification is pending but cannot display before it finishes", async () => {
  const f = fixture(); let finish!: (head: never) => void;
  vi.mocked(f.provider.getHeadInfo).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const pending = f.game.feed(f.post); let displayed = false; void pending.then(() => { displayed = true; });
  await vi.waitFor(() => expect(f.state.claims).toBe(1)); expect(f.loader).toHaveBeenCalledOnce(); expect(displayed).toBe(false);
  finish({ last_irreversible_block: "20", head_block_time: String(Date.now()) } as never); await pending;
});
it("uses fresh chain data for writes and forced refreshes despite display caching", async () => {
  const f = fixture(); await f.game.feed(f.post, alice); f.state.agrees = 9;
  expect((await f.game.get(f.post.postId, alice)).agrees).toBe(9);
  expect((await f.game.feed(f.post, alice, true)).agrees).toBe(9);
});
it.each(["hidden", "private", "changed"])("rejects a %s publication and evicts its cached card", async kind => {
  const f = fixture(); await f.game.feed(f.post, alice);
  if (kind === "hidden") f.state.state = 1;
  if (kind === "private") f.state.audience = 2;
  if (kind === "changed") f.state.version = new Uint8Array(32).fill(8);
  await expect(f.game.feed(f.post, alice, true)).rejects.toThrow("unavailable"); expect(f.game.peekFeed(f.post, alice)).toBeUndefined();
});
it("does not use data from a Claims contract with the wrong Publications link", async () => {
  const f = fixture(); f.state.wrongContract = true;
  await expect(f.game.feed(f.post)).rejects.toThrow("does not match"); expect(f.game.peekFeed(f.post)).toBeUndefined();
});
