import { beforeEach, expect, it, vi } from "vitest";
import { Signer } from "koilib";
import { claimsAbi } from "@osp/proto";
import { encode, toBase64url, contentReference, contentReferenceUri, utf8, GAME_DAY, ProtocolClient, SponsorClient, SponsorPool, signSponsorDiscovery } from "@osp/sdk";
import { ClaimsClient, createGameClaim, predictionTiming, retryPendingGame, retryGameWithHigherAllowance, checkPendingGame, submitGame, pendingGameAction, clearPendingGameAction } from "./client";
const transport = vi.hoisted(() => ({ submit: vi.fn(), check: vi.fn() }));
vi.mock("../../tx/submit", async original => ({ ...await original<typeof import("../../tx/submit")>(), submitAction: transport.submit }));
vi.mock("../../tx/confirmation", async original => ({ ...await original<typeof import("../../tx/confirmation")>(), checkActionConfirmation: transport.check }));
import { fakeProvider, fakeReceipt, fixtureDeployment } from "../../testing/fixtures";
const actor = Signer.fromSeed("claims-client-test"), publication = Signer.fromSeed("claims-publication-test").getAddress(), registry = Signer.fromSeed("claims-registry-test").getAddress(), now = 1800000000000;
const input = { statement: "Candidate A will win the election.", argument: "The data supports this.", sourceUrl: "https://example.org/results", sourceName: "Official results", votingDays: 7, confirmsAt: now + 15 * GAME_DAY };
const bytes = utf8(JSON.stringify({ version: 1, question: input.statement, options: ["Agree", "Disagree"], claim: input })), reference = contentReferenceUri(contentReference(bytes));
function fixture(version = 1) {
  const snapshotBytes = version === 2 ? utf8(JSON.stringify({ version: 2, question: input.statement, options: ["Agree", "Disagree"], claim: { statement: input.statement, confirmsAt: input.confirmsAt } })) : bytes;
  const state = { lib: 20, resultBlock: "0", outcome: 0, corrupt: false };
  const raw = { post_id: toBase64url(new Uint8Array(32).fill(1)), author: actor.getAddress(), resolver: actor.getAddress(), snapshot_ref: contentReferenceUri(contentReference(snapshotBytes)), rules_version: version === 2 ? 2 : 0, content_hash: new Uint8Array(32), created_at: String(now), closes_at: String(now + (version === 2 ? 8 : 7) * GAME_DAY), confirms_at: String(input.confirmsAt), expires_at: String(now + (version === 2 ? 29 : 45) * GAME_DAY), created_block: "10", voting_days: version === 2 ? 0 : 7, agrees: 1 };
  const readContract = vi.fn(async (call: { entry_point: number }) => {
    const method = Object.entries(claimsAbi.methods).find(([, def]) => def.entry_point === call.entry_point)?.[0]!;
    const value = method === "get_status" ? { version, publications: publication } : method === "get_claim" ? { value: { ...raw, post_id: new Uint8Array(32).fill(1), outcome: state.outcome, resolved_block: state.resultBlock, resolved_at: state.outcome ? String(input.confirmsAt) : "0" }, answer: { post_id: new Uint8Array(32).fill(1), actor: actor.getAddress(), option: 0 }, now: String(now + 16 * GAME_DAY) } : { values: [], next_cursor: "0", now: String(now) };
    return { result: toBase64url(encode(`claims.${method}_result`, value)) };
  });
  const protocol = { chainId: "test-chain", deployment: { contracts: { publications: { address: publication } } }, reads: { publications: { get_claims_contract: vi.fn().mockResolvedValue({ version: 1, address: registry }) } }, provider: { readContract, getHeadInfo: vi.fn(async () => ({ head_block_time: String(now + 16 * GAME_DAY), last_irreversible_block: String(state.lib) })) }, contracts: { contentLoader: async () => state.corrupt ? utf8("tampered") : snapshotBytes } } as unknown as ProtocolClient;
  return { state, game: new ClaimsClient(protocol), protocol, raw, readContract };
}
beforeEach(() => { localStorage.clear(); transport.submit.mockReset(); transport.check.mockReset().mockResolvedValue("pending"); });
it("preserves option zero, zero counts, and an empty terminal page from actual Protobuf bytes", async () => { const f = fixture(), c = await f.game.get(f.raw.post_id, actor.getAddress()); expect(c.viewerChoice).toBe("agree"); expect(c.disagrees).toBe(0); const page = await f.game.list(); expect(page.items).toEqual([]); expect(page.nextCursor).toBeNull(); });
it("verifies immutable text against the on-chain digest and never substitutes a mutable post", async () => { const f = fixture(); f.state.corrupt = true; const c = await f.game.get(f.raw.post_id); expect(c.textUnavailable).toBe(true); expect(c.statement).not.toBe(input.statement); });
it("keeps result scoring pending until its block is actually irreversible", async () => { const f = fixture(); f.state.resultBlock = "21"; f.state.outcome = 2; const pending = await f.game.get(f.raw.post_id); expect(pending.resultConfirming).toBe(true); expect(pending.resolution).toBeUndefined(); f.state.lib = 21; expect((await f.game.get(f.raw.post_id)).resolution?.outcome).toBe("no"); });
it("uses sponsor-only submission and retains uncertain transactions instead of permitting a duplicate", async () => { const f = fixture(), ctx = { client: f.protocol, signer: actor, payment: "sponsor-then-self" as const }, transaction = { id: "same-original-transaction" }; transport.submit.mockImplementation(async (_ctx, _ops, options) => { await options.beforeBroadcast(transaction); return { transaction }; }); await expect(submitGame(ctx, f.raw.post_id, [], "Test call")).rejects.toThrow("awaiting confirmation"); expect(transport.submit.mock.calls[0]![0].payment).toBe("sponsor-only"); expect(pendingGameAction(actor.getAddress(), "test-chain")?.transaction.id).toBe(transaction.id); await expect(submitGame(ctx, f.raw.post_id, [], "Test call")).rejects.toThrow("previous game action"); expect(transport.submit).toHaveBeenCalledTimes(1); clearPendingGameAction(actor.getAddress(), "test-chain"); expect(pendingGameAction(actor.getAddress(), "test-chain")).toBeUndefined(); });

it("reads simplified prediction snapshots without legacy source fields", async () => {
  const f = fixture(2), c = await f.game.get(f.raw.post_id);
  expect(f.game.rulesVersion).toBe(2); expect(c.textUnavailable).toBe(false);
  expect(c).toMatchObject({ statement: input.statement, rulesVersion: 2, closesAt: now + 8 * GAME_DAY, expiresAt: now + 29 * GAME_DAY });
  expect(c.sourceUrl).toBeUndefined(); expect(c.votingDays).toBeUndefined();
});
it("reads automatic Unconfirmed from the ledger", async () => {
  const f = fixture(2); f.state.outcome = 4;
  const c = await f.game.get(f.raw.post_id);
  expect(c.resolution?.outcome).toBe("unconfirmed");
});
it("blocks new predictions on the old contract before uploading or signing", async () => {
  const f = fixture();
  await expect(createGameClaim({ game: f.game, indexer: {} as never, me: {} as never, keys: {} as never, input, attemptId: new Uint8Array(16) })).rejects.toThrow("contract update is not installed");
  expect(transport.submit).not.toHaveBeenCalled();
});

it("uses chain time for the 30-day cap when the browser is ahead", () => {
  for (const skew of [1, 12000, 90000]) {
    const confirms = now + 90 * GAME_DAY;
    expect(predictionTiming(confirms, now, now + skew).closesAt).toBe(now + 30 * GAME_DAY);
  }
  expect(predictionTiming(now + 15 * GAME_DAY, now, now + 12000).closesAt).toBe(now + 8 * GAME_DAY);
  expect(() => predictionTiming(now + 90 * GAME_DAY, now, now + 180001)).toThrow("network clock");
});
async function savedSignedAction(cosign = true) {
  const provider = fakeProvider(), client = new ProtocolClient({ deployment: fixtureDeployment(), rpc: provider });
  const sponsor = Signer.fromSeed("prediction-retry-test-sponsor");
  let transaction = await client.sign(await client.prepare([await client.ops.publications.answer_poll({ actor: actor.getAddress(), post_id: new Uint8Array(32).fill(1), option: 0 })], { payer: sponsor.getAddress(), payee: actor.getAddress(), rcLimit: "100", nonce: "KAE=" }), actor);
  if (cosign) transaction = await sponsor.signTransaction(transaction);
  localStorage.setItem(`osp.games.pending.v1:${client.chainId}:${actor.getAddress()}`, JSON.stringify({ account: actor.getAddress(), chainId: client.chainId, claimId: "claim", transaction }));
  return { ctx: { client, signer: actor, payment: "sponsor-only" as const }, provider, transaction };
}
it("retries the original cosigned transaction without a new signature, sponsor request or nonce", async () => {
  const f = await savedSignedAction(), original = JSON.parse(JSON.stringify(f.transaction));
  const sign = vi.spyOn(actor, "signTransaction");
  transport.check.mockResolvedValueOnce("pending").mockResolvedValueOnce("confirmed");
  expect(await retryPendingGame(f.ctx)).toBe("confirmed");
  expect(f.provider.sent).toHaveLength(1);
  expect(f.provider.sent[0]?.transaction).toMatchObject(original);
  expect(f.provider.sent[0]?.broadcast).toBe(true);
  expect(sign).not.toHaveBeenCalled();
  expect(transport.submit).not.toHaveBeenCalled();
  expect(pendingGameAction(actor.getAddress(), f.ctx.client.chainId)).toBeUndefined();
});
it("does not resend an action that is already confirmed", async () => {
  const f = await savedSignedAction(); transport.check.mockResolvedValue("confirmed");
  expect(await retryPendingGame(f.ctx)).toBe("confirmed"); expect(f.provider.sent).toHaveLength(0);
});
it("retains pending actions on missing sponsor signatures or an uncertain retry", async () => {
  const missing = await savedSignedAction(false);
  await expect(retryPendingGame(missing.ctx)).rejects.toThrow("missing the sponsor signature");
  expect(missing.provider.sent).toHaveLength(0);
  const f = await savedSignedAction();
  vi.spyOn(f.provider, "sendTransaction").mockRejectedValue(new Error("connection lost"));
  await expect(retryPendingGame(f.ctx)).rejects.toThrow("connection lost");
  expect(pendingGameAction(actor.getAddress(), f.ctx.client.chainId)?.transaction.id).toBe(f.transaction.id);
});
it("does not clear a newer saved action when an older status check completes", async () => {
  const f = await savedSignedAction();
  transport.check.mockImplementation(async () => {
    const key = `osp.games.pending.v1:${f.ctx.client.chainId}:${actor.getAddress()}`;
    const old = JSON.parse(localStorage.getItem(key)!); old.transaction.id = "newer"; localStorage.setItem(key, JSON.stringify(old));
    return "confirmed";
  });
  await checkPendingGame(f.ctx);
  expect(pendingGameAction(actor.getAddress(), f.ctx.client.chainId)?.transaction.id).toBe("newer");
});
it("does not resend or report confirmation if the saved action changes during a retry check", async () => {
  const f = await savedSignedAction();
  transport.check.mockImplementation(async () => {
    const key = `osp.games.pending.v1:${f.ctx.client.chainId}:${actor.getAddress()}`;
    const saved = JSON.parse(localStorage.getItem(key)!); saved.transaction.id = "newer";
    localStorage.setItem(key, JSON.stringify(saved));
    return "pending";
  });
  expect(await retryPendingGame(f.ctx)).toBe("pending");
  expect(f.provider.sent).toHaveLength(0);
});

it("recognizes the exact RC rejection without discarding the saved transaction", async () => {
  const f = await savedSignedAction();
  vi.spyOn(f.provider, "sendTransaction").mockRejectedValue(new Error(JSON.stringify({ error: "insufficient rc", code: 104, logs: ["transaction reverted: insufficient rc"] })));
  await expect(retryPendingGame(f.ctx)).rejects.toThrow("Mana limit is too low");
  expect(pendingGameAction(actor.getAddress(), f.ctx.client.chainId)).toMatchObject({ insufficientRc: true, transaction: { id: f.transaction.id } });
});

async function allowanceRecovery(limit = "1000", fail = false) {
  const f = await savedSignedAction(), payer = Signer.fromSeed("prediction-retry-test-sponsor");
  const key = `osp.games.pending.v1:${f.ctx.client.chainId}:${actor.getAddress()}`;
  const old = JSON.parse(localStorage.getItem(key)!); old.insufficientRc = true; localStorage.setItem(key, JSON.stringify(old));
  vi.spyOn(f.provider, "getNextNonce").mockResolvedValue(f.transaction.header!.nonce!);
  const discovery = await signSponsorDiscovery({ version: 1, sponsor: payer.getAddress(), network: { chainId: f.ctx.client.chainId, rpc: [] },
    policy: { version: 5, allowed: [], maxBytesPerOp: 65536, maxRcPerOp: limit, perUser: { dailyOps: 100, burstOps: 10, burstWindowSec: 60 } } }, payer);
  const posted: any[] = [];
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "GET") return new Response(JSON.stringify(discovery));
    const { transaction } = JSON.parse(String(init?.body));
    posted.push(transaction);
    expect(pendingGameAction(actor.getAddress(), f.ctx.client.chainId)?.transaction.id).toBe(transaction.id);
    if (fail) throw Error("response lost after possible submission");
    const signed = await payer.signTransaction(transaction);
    return new Response(JSON.stringify({ transaction: signed, receipt: fakeReceipt(signed) }));
  });
  f.ctx.client.sponsors.sponsors.push(new SponsorClient({ endpoint: "https://sponsor.test", fetch }));
  return { ...f, key, posted, fetch };
}
it("increases only the RC limit, keeping the same nonce and operations and tracking both IDs", async () => {
  const f = await allowanceRecovery();
  expect(await retryGameWithHigherAllowance(f.ctx)).toBe("pending");
  expect(f.posted).toHaveLength(1);
  const replacement = f.posted[0];
  expect(replacement.header).toEqual({ ...f.transaction.header, rc_limit: "1000" });
  expect(replacement.operations).toEqual(f.transaction.operations);
  expect(replacement.id).not.toBe(f.transaction.id);
  const saved = pendingGameAction(actor.getAddress(), f.ctx.client.chainId)!;
  expect(saved.previousTransactions).toEqual([f.transaction]);
  expect(await Signer.recoverAddresses(saved.transaction)).toContain(f.transaction.header!.payer);
  expect(f.provider.sent).toHaveLength(0); // Only the selected sponsor sends the replacement.
  transport.check.mockImplementation(async (_ctx, tx) => tx.id === f.transaction.id ? "confirmed" : "pending");
  expect(await checkPendingGame(f.ctx)).toBe("confirmed");
  expect(localStorage.getItem(f.key)).toBeNull();
});
it("retains both IDs if the higher-limit sponsor response is lost", async () => {
  const f = await allowanceRecovery("1000", true);
  await expect(retryGameWithHigherAllowance(f.ctx)).rejects.toThrow("response lost");
  const saved = pendingGameAction(actor.getAddress(), f.ctx.client.chainId)!;
  expect(saved.transaction.id).toBe(f.posted[0].id);
  expect(saved.previousTransactions?.[0]?.id).toBe(f.transaction.id);
  expect(f.posted).toHaveLength(1);
});
it("does not replace without an increased policy, an RC rejection, or the original unused nonce", async () => {
  const unchanged = await allowanceRecovery("100");
  await expect(retryGameWithHigherAllowance(unchanged.ctx)).rejects.toThrow("has not increased");
  expect(unchanged.posted).toHaveLength(0);
  const f = await allowanceRecovery();
  const saved = JSON.parse(localStorage.getItem(f.key)!); saved.insufficientRc = false; localStorage.setItem(f.key, JSON.stringify(saved));
  await expect(retryGameWithHigherAllowance(f.ctx)).rejects.toThrow("original transaction's rejection");
  saved.insufficientRc = true; localStorage.setItem(f.key, JSON.stringify(saved));
  vi.mocked(f.provider.getNextNonce).mockResolvedValue("KAI=");
  await expect(retryGameWithHigherAllowance(f.ctx)).rejects.toThrow("advanced past");
  expect(f.posted).toHaveLength(0);
  expect(pendingGameAction(actor.getAddress(), f.ctx.client.chainId)?.transaction.id).toBe(f.transaction.id);
});
