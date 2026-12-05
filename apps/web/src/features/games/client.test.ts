import { beforeEach, expect, it, vi } from "vitest";
import { Signer } from "koilib";
import { claimsAbi } from "@osp/proto";
import { encode, toBase64url, contentReference, contentReferenceUri, utf8, GAME_DAY, type ProtocolClient } from "@osp/sdk";
import { ClaimsClient, submitGame, pendingGameAction, clearPendingGameAction } from "./client";
const transport = vi.hoisted(() => ({ submit: vi.fn() }));
vi.mock("../../tx/submit", async original => ({ ...await original<typeof import("../../tx/submit")>(), submitAction: transport.submit }));
const actor = Signer.fromSeed("claims-client-test"), publication = Signer.fromSeed("claims-publication-test").getAddress(), registry = Signer.fromSeed("claims-registry-test").getAddress(), now = 1800000000000;
const input = { statement: "Candidate A will win the election.", argument: "The data supports this.", sourceUrl: "https://example.org/results", sourceName: "Official results", votingDays: 7, confirmsAt: now + 15 * GAME_DAY };
const bytes = utf8(JSON.stringify({ version: 1, question: input.statement, options: ["Agree", "Disagree"], claim: input })), reference = contentReferenceUri(contentReference(bytes));
function fixture() {
  const state = { lib: 20, resultBlock: "0", outcome: 0, corrupt: false };
  const raw = { post_id: toBase64url(new Uint8Array(32).fill(1)), author: actor.getAddress(), resolver: actor.getAddress(), snapshot_ref: reference, content_hash: new Uint8Array(32), created_at: String(now), closes_at: String(now + 7 * GAME_DAY), confirms_at: String(input.confirmsAt), expires_at: String(now + 45 * GAME_DAY), created_block: "10", voting_days: 7, agrees: 1 };
  const readContract = vi.fn(async (call: { entry_point: number }) => {
    const method = Object.entries(claimsAbi.methods).find(([, def]) => def.entry_point === call.entry_point)?.[0]!;
    const value = method === "get_status" ? { version: 1, publications: publication } : method === "get_claim" ? { value: { ...raw, post_id: new Uint8Array(32).fill(1), outcome: state.outcome, resolved_block: state.resultBlock, resolved_at: state.outcome ? String(input.confirmsAt) : "0" }, answer: { post_id: new Uint8Array(32).fill(1), actor: actor.getAddress(), option: 0 }, now: String(now + 16 * GAME_DAY) } : { values: [], next_cursor: "0", now: String(now) };
    return { result: toBase64url(encode(`claims.${method}_result`, value)) };
  });
  const protocol = { chainId: "test-chain", deployment: { contracts: { publications: { address: publication } } }, reads: { publications: { get_claims_contract: vi.fn().mockResolvedValue({ version: 1, address: registry }) } }, provider: { readContract, getHeadInfo: vi.fn(async () => ({ head_block_time: String(now + 16 * GAME_DAY), last_irreversible_block: String(state.lib) })) }, contracts: { contentLoader: async () => state.corrupt ? utf8("tampered") : bytes } } as unknown as ProtocolClient;
  return { state, game: new ClaimsClient(protocol), protocol, raw, readContract };
}
beforeEach(() => { localStorage.clear(); transport.submit.mockReset(); });
it("preserves option zero, zero counts, and an empty terminal page from actual Protobuf bytes", async () => { const f = fixture(), c = await f.game.get(f.raw.post_id, actor.getAddress()); expect(c.viewerChoice).toBe("agree"); expect(c.disagrees).toBe(0); const page = await f.game.list(); expect(page.items).toEqual([]); expect(page.nextCursor).toBeNull(); });
it("verifies immutable text against the on-chain digest and never substitutes a mutable post", async () => { const f = fixture(); f.state.corrupt = true; const c = await f.game.get(f.raw.post_id); expect(c.textUnavailable).toBe(true); expect(c.statement).not.toBe(input.statement); });
it("keeps result scoring pending until its block is actually irreversible", async () => { const f = fixture(); f.state.resultBlock = "21"; f.state.outcome = 2; const pending = await f.game.get(f.raw.post_id); expect(pending.resultConfirming).toBe(true); expect(pending.resolution).toBeUndefined(); f.state.lib = 21; expect((await f.game.get(f.raw.post_id)).resolution?.outcome).toBe("no"); });
it("uses sponsor-only submission and retains uncertain transactions instead of permitting a duplicate", async () => { const f = fixture(), ctx = { client: f.protocol, signer: actor, payment: "sponsor-then-self" as const }, transaction = { id: "same-original-transaction" }; transport.submit.mockImplementation(async (_ctx, _ops, options) => { await options.beforeBroadcast(transaction); return { transaction }; }); await expect(submitGame(ctx, f.raw.post_id, [], "Test call")).rejects.toThrow("awaiting confirmation"); expect(transport.submit.mock.calls[0]![0].payment).toBe("sponsor-only"); expect(pendingGameAction(actor.getAddress(), "test-chain")?.transaction.id).toBe(transaction.id); await expect(submitGame(ctx, f.raw.post_id, [], "Test call")).rejects.toThrow("previous game action"); expect(transport.submit).toHaveBeenCalledTimes(1); clearPendingGameAction(actor.getAddress(), "test-chain"); expect(pendingGameAction(actor.getAddress(), "test-chain")).toBeUndefined(); });
