// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { encode, toBase64url, ProtocolClient, identityFromSeed, TransactionOutcomeUnknownError, SponsorError, type TransactionJson } from "@osp/sdk";
import { fakeProvider, fakeReceipt, fixtureDeployment } from "../../testing/fixtures";
import { ActionError, SubmissionDeferredError, submitAction, type SubmitContext } from "../../tx/submit";
import { checkWalletTransfer, sendAppreciationExchange, sendReactionAppreciation, sendWalletTransfer, useWalletActivity, walletActivityKey, type PendingWalletTransfer, type TransferStore, type WalletReview } from "./walletService";
vi.mock("../../tx/submit", async original => ({ ...await original<typeof import("../../tx/submit")>(), submitAction: vi.fn() }));
const me = identityFromSeed(new Uint8Array(32).fill(4)), other = identityFromSeed(new Uint8Array(32).fill(5));
let client: ProtocolClient, ctx: SubmitContext, review: WalletReview, store: TransferStore, pending: PendingWalletTransfer | undefined;
const transaction = { id: "0x1220" + "1".repeat(64), header: {}, operations: [], signatures: [] } as TransactionJson;
beforeEach(() => {
  vi.restoreAllMocks(); pending = undefined;
  useWalletActivity.setState({ activities: {} });
  client = new ProtocolClient({ deployment: fixtureDeployment(), rpc: fakeProvider() });
  ctx = { client, signer: me.signer, payment: "self-only" };
  review = { balance: { token: "osat", address: me.account, contract: client.deployment.contracts.token.address, symbol: "OSAT", decimals: 0, balance: "100", available: "7", locked: "93" }, account: me.account, to: other.account, amount: "7", all: true };
  store = { load: vi.fn(async () => pending), save: vi.fn(async p => { pending = p; }), clear: vi.fn(async () => { pending = undefined; }) };
  vi.spyOn(client.reads.token, "get_account").mockResolvedValue({ value: { balance: "100", transferable: "7", resource_version: 2 } } as never);
  vi.spyOn(client.reads.identity, "get_identity").mockResolvedValue({ value: { account: other.account } } as never);
  vi.mocked(submitAction).mockImplementation(async (context, _ops, options) => {
    expect(context.payment).toBe(ctx.payment);
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    return { transaction, sponsored: true } as never;
  });
});
afterEach(() => { vi.useRealTimers(); });

function purchase() {
  client.deployment.appreciation = true;
  const native = other.account;
  client.provider.invokeGetContractAddress = vi.fn(async () => ({ value: { address: native } })) as never;
  client.provider.readContract = vi.fn(async () => ({ result: toBase64url(encode("token.get_appreciation_balance_result", { value: "10000000000" })), logs: "" }));
  vi.spyOn(client.reads.token, "get_appreciation_config").mockResolvedValue({ value: { version: 1 } } as never);
  review = { ...review, to: me.signer.getAddress(), exchange: "buy", amount: "100000000", balance: { token: "native", address: me.signer.getAddress(), contract: native, symbol: "KOIN", decimals: 8, balance: "10000000000", available: "10000000000", locked: "0" } };
  return walletActivityKey(client, me.account, me.signer.getAddress());
}
it("tracks purchase progress outside the page and prevents a second purchase while confirmation runs", async () => {
  const key = purchase();
  let finish!: () => void;
  const confirmed = new Promise<void>(resolve => { finish = resolve; });
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    await confirmed;
    return { transaction, sponsored: true } as never;
  });
  const purchasing = sendAppreciationExchange(ctx, review, store);
  expect(useWalletActivity.getState().activities[key]?.phase).toBe("preparing");
  await vi.waitFor(() => expect(store.save).toHaveBeenCalled());
  expect(useWalletActivity.getState().activities[key]).toMatchObject({ phase: "confirming", exchange: "buy", transactionId: transaction.id });
  await expect(sendAppreciationExchange(ctx, review, store)).rejects.toThrow("already in progress");
  finish(); await purchasing;
  expect(useWalletActivity.getState().activities[key]).toMatchObject({ phase: "confirmed", message: "Bought 1 OSAT." });
  expect(pending).toBeUndefined();
});
it("keeps an uncertain OSAT purchase for reconciliation and updates its saved progress after confirmation", async () => {
  const key = purchase();
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    throw new ActionError("Pending", new TransactionOutcomeUnknownError(transaction, fakeReceipt(transaction, { rpc_error: "timeout" })));
  });
  await expect(sendAppreciationExchange(ctx, review, store)).rejects.toThrow("Pending");
  expect(useWalletActivity.getState().activities[key]?.phase).toBe("pending");
  expect(pending?.transaction.id).toBe(transaction.id);
  client.provider.wait = vi.fn(async () => ({ blockId: "block", blockNumber: 101 }));
  client.provider.getBlocksById = vi.fn(async () => ({ block_items: [{ block_id: "block", receipt: { transaction_receipts: [{ id: transaction.id, reverted: false }] } }] })) as never;
  expect(await checkWalletTransfer(ctx, pending!, store)).toBe("confirmed");
  expect(useWalletActivity.getState().activities[key]).toMatchObject({ phase: "confirmed", message: "Bought 1 OSAT." });
  expect(pending).toBeUndefined();
  expect(submitAction).toHaveBeenCalledTimes(1);
});
it("honors the payment preference, persists before submission and clears after confirmation", async () => {
  expect(await sendWalletTransfer(ctx, review, store)).toBe(transaction.id);
  expect(store.save).toHaveBeenCalledWith(expect.objectContaining({ transaction, amount: "7" }));
  expect(pending).toBeUndefined();
});
it("requires a fresh review when available tokens decrease while another action is queued", async () => {
  vi.mocked(client.reads.token.get_account).mockResolvedValue({ value: { balance: "100", transferable: "6", resource_version: 2 } } as never);
  await expect(sendWalletTransfer(ctx, review, store)).rejects.toThrow("balance changed");
  expect(store.save).not.toHaveBeenCalled();
});
it("never increases the approved amount as tokens recharge after a Send all review", async () => {
  vi.mocked(client.reads.token.get_account).mockResolvedValue({ value: { balance: "100", transferable: "8", resource_version: 2 } } as never);
  await sendWalletTransfer(ctx, review, store);
  expect(store.save).toHaveBeenCalledWith(expect.objectContaining({ amount: "7" }));
});
it("keeps unknown outcomes across reloads and blocks another transfer", async () => {
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    throw new ActionError("Pending", new TransactionOutcomeUnknownError(transaction, fakeReceipt(transaction, { rpc_error: "timeout" })));
  });
  await expect(sendWalletTransfer(ctx, review, store)).rejects.toThrow("Pending");
  expect(pending?.transaction.id).toBe(transaction.id);
  await expect(sendWalletTransfer(ctx, review, store)).rejects.toThrow("pending wallet transfer");
  expect(pending?.transaction.id).toBe(transaction.id);
});
it("allows review again after an explicit sponsor refusal", async () => {
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    throw new ActionError("Refused", new SponsorError("quota_exceeded", "daily limit"));
  });
  await expect(sendWalletTransfer(ctx, review, store)).rejects.toThrow("Refused");
  expect(pending).toBeUndefined();
});
it("never submits when the recovery record cannot be saved", async () => {
  vi.mocked(store.save).mockRejectedValue(new Error("Storage unavailable"));
  await expect(sendWalletTransfer(ctx, review, store)).rejects.toThrow("Storage unavailable");
});
it("clears a pending transfer only after its canonical block receipt is available", async () => {
  pending = { ...review, transaction, createdAt: Date.now() };
  client.provider.wait = vi.fn(async () => { throw new Error("not mined"); });
  expect(await checkWalletTransfer(ctx, pending, store)).toBe("pending");
  expect(store.clear).not.toHaveBeenCalled();
  client.provider.wait = vi.fn(async () => ({ blockId: "block", blockNumber: 101 }));
  client.provider.getBlocksById = vi.fn(async () => ({ block_items: [{ block_id: "block", receipt: { transaction_receipts: [{ id: transaction.id, reverted: false }] } }] })) as never;
  expect(await checkWalletTransfer(ctx, pending, store)).toBe("confirmed");
  expect(pending).toBeUndefined();
});

function replacedPayment() {
  const original = { ...transaction, header: { chain_id: client.chainId, nonce: "KAE=", payee: me.account, payer: other.account } } as TransactionJson;
  const replacement = { ...original, header: { ...original.header! }, id: "replacement" };
  client.provider.wait = vi.fn().mockRejectedValue(Error("Original not included"));
  client.provider.call = vi.fn(async method => method === "chain.get_account_nonce" ? { nonce: "KAI=" } : { values: [{ trx: { transaction: replacement } }] }) as never;
  client.provider.getTransactionsById = vi.fn(async () => ({ transactions: [{ transaction: replacement, containing_blocks: ["final"] }] })) as never;
  client.provider.getHeadInfo = vi.fn(async () => ({ head_topology: { id: "head", height: "120" }, last_irreversible_block: "110" })) as never;
  client.provider.getBlocksById = vi.fn(async () => ({ block_items: [{ block_id: "final", block_height: "100", block: { id: "final", header: { height: "100" }, transactions: [replacement] }, receipt: { transaction_receipts: [{ id: "replacement", reverted: false }] } }] })) as never;
  client.provider.getBlocks = vi.fn(async () => [{ block_id: "final", block_height: "100" }]) as never;
  return original;
}

it("releases a provably replaced transfer without reporting it paid or submitting anything", async () => {
  pending = { ...review, transaction: replacedPayment(), createdAt: Date.now() };
  expect(await checkWalletTransfer(ctx, pending, store)).toBe("superseded");
  expect(pending).toBeUndefined(); expect(submitAction).not.toHaveBeenCalled();
  const activity = useWalletActivity.getState().activities[walletActivityKey(client, me.account, me.signer.getAddress())];
  expect(activity).toMatchObject({ phase: "failed" }); expect(activity?.message).toContain("Nothing was resent");
});

it("does not clear a newer journal record when an old replaced transfer finishes checking", async () => {
  const old = { ...review, transaction: replacedPayment(), createdAt: Date.now() };
  pending = { ...old, transaction: { ...old.transaction, id: "new-payment" } };
  expect(await checkWalletTransfer(ctx, old, store)).toBe("superseded");
  expect(pending?.transaction.id).toBe("new-payment"); expect(store.clear).not.toHaveBeenCalled();
});

async function tipping(post = 1) {
  client.deployment.appreciation = true;
  vi.spyOn(client.reads.token, "get_appreciation_balance").mockResolvedValue({ value: "100000000" });
  review = { ...review, amount: "25000000", balance: { ...review.balance, decimals: 8, balance: "100000000", available: "100000000", locked: "0" } };
  return [
    await client.ops.publications.react({ actor: me.account, post_id: new Uint8Array(32).fill(post), reaction: 1 }),
    await client.ops.token.tip_reaction({ account: me.account, post_id: new Uint8Array(32).fill(post), reaction: 1, value: review.amount, nonce: new Uint8Array(16).fill(post) }),
  ];
}
function canonicalTip() {
  client.provider.wait = vi.fn(async () => ({ blockId: "block", blockNumber: 101 }));
  client.provider.getBlocksById = vi.fn(async () => ({ block_items: [{ block_id: "block", receipt: { transaction_receipts: [fakeReceipt(transaction)] } }] })) as never;
}
it("queues rapid tips across clients until the preceding payment and journal cleanup both finish", async () => {
  const first = await tipping(), second = await tipping(2);
  const nextClient = new ProtocolClient({ deployment: client.deployment, rpc: client.provider });
  vi.spyOn(nextClient.reads.token, "get_appreciation_balance").mockResolvedValue({ value: "100000000" });
  let finishSend!: () => void, finishClear!: () => void;
  const sent = new Promise<void>(resolve => { finishSend = resolve; });
  const cleared = new Promise<void>(resolve => { finishClear = resolve; });
  vi.mocked(store.clear).mockImplementationOnce(async () => { await cleared; pending = undefined; });
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    await sent;
    return { transaction, events: [], sponsored: true } as never;
  });
  const progress = vi.fn();
  const one = sendReactionAppreciation(ctx, first, review, store);
  const two = sendReactionAppreciation({ ...ctx, client: nextClient }, second, review, store, progress);
  await vi.waitFor(() => expect(store.save).toHaveBeenCalledTimes(1));
  expect(submitAction).toHaveBeenCalledTimes(1);
  expect(progress).toHaveBeenCalledWith("queued");
  finishSend();
  await vi.waitFor(() => expect(store.clear).toHaveBeenCalledTimes(1));
  expect(submitAction).toHaveBeenCalledTimes(1);
  finishClear(); await Promise.all([one, two]);
  expect(submitAction).toHaveBeenCalledTimes(2);
  expect(store.save).toHaveBeenCalledTimes(2);
  expect(pending).toBeUndefined();
});
it("shares an in-flight reaction across mounted copies instead of sending a second tip", async () => {
  const operations = await tipping();
  let finish!: () => void;
  const confirmed = new Promise<void>(resolve => { finish = resolve; });
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction); await confirmed;
    return { transaction, events: [], sponsored: true } as never;
  });
  const one = sendReactionAppreciation(ctx, operations, review, store);
  const two = sendReactionAppreciation(ctx, [...operations], review, store);
  expect(two).toBe(one);
  await vi.waitFor(() => expect(store.save).toHaveBeenCalled());
  finish(); await Promise.all([one, two]);
  expect(submitAction).toHaveBeenCalledTimes(1);
  expect(store.save).toHaveBeenCalledTimes(1);
});
it("reconciles an uncertain tip at block intervals without paying it again before the next queued tip", async () => {
  const first = await tipping(), second = await tipping(2);
  canonicalTip();
  vi.mocked(client.provider.wait).mockRejectedValueOnce(new Error("not mined yet"));
  vi.useFakeTimers();
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    throw new ActionError("Pending", new TransactionOutcomeUnknownError(transaction, fakeReceipt(transaction, { rpc_error: "timeout" })));
  });
  const one = sendReactionAppreciation(ctx, first, review, store);
  const two = sendReactionAppreciation(ctx, second, review, store);
  await vi.advanceTimersByTimeAsync(0);
  expect(pending?.transaction.id).toBe(transaction.id);
  expect(submitAction).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2999);
  expect(submitAction).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  const results = await Promise.all([one, two]);
  expect(results[0]!.transaction.id).toBe(transaction.id);
  expect(submitAction).toHaveBeenCalledTimes(2);
  expect(vi.mocked(submitAction).mock.calls[1]![1]).toEqual(second);
  expect(store.save).toHaveBeenCalledTimes(2);
  expect(pending).toBeUndefined();
});
it("checks an existing saved wallet payment automatically before sending a new tip", async () => {
  const operations = await tipping();
  pending = { ...review, transaction, createdAt: Date.now() };
  canonicalTip(); vi.mocked(client.provider.wait).mockRejectedValueOnce(new Error("still pending"));
  vi.useFakeTimers();
  const job = sendReactionAppreciation(ctx, operations, review, store);
  await vi.advanceTimersByTimeAsync(0);
  expect(submitAction).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3000); await job;
  expect(submitAction).toHaveBeenCalledTimes(1);
  expect(pending).toBeUndefined();
});

it("unblocks a new heart behind a provably replaced wallet payment without replaying the old payment", async () => {
  const operations = await tipping(); pending = { ...review, transaction: replacedPayment(), createdAt: Date.now() };
  await sendReactionAppreciation(ctx, operations, review, store);
  expect(submitAction).toHaveBeenCalledOnce(); expect(vi.mocked(submitAction).mock.calls[0]![1]).toEqual(operations);
  expect(pending).toBeUndefined();
});

it("ends an uncertain tip after proof of replacement and releases the next queued intent", async () => {
  const first = await tipping(), second = await tipping(2), original = replacedPayment();
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(original);
    throw new ActionError("Pending", new TransactionOutcomeUnknownError(original, fakeReceipt(original, { rpc_error: "timeout" })));
  });
  const one = expect(sendReactionAppreciation(ctx, first, review, store)).rejects.toThrow("Nothing was resent");
  const two = sendReactionAppreciation(ctx, second, review, store);
  await one; await two;
  expect(submitAction).toHaveBeenCalledTimes(2);
  expect(vi.mocked(submitAction).mock.calls.map(call => call[1])).toEqual([first, second]);
  expect(pending).toBeUndefined();
});
it("saves later queued reactions for free if earlier tips spend the remaining OSAT", async () => {
  const operations = await tipping();
  vi.mocked(client.reads.token.get_appreciation_balance).mockResolvedValue({ value: "0" });
  const result = await sendReactionAppreciation(ctx, operations, review, store);
  expect(result.tipSkipped).toContain("Reaction saved without a tip");
  expect(vi.mocked(submitAction).mock.calls[0]![1]).toEqual([operations[0]]);
  expect(operations).toHaveLength(2);
  expect(store.save).not.toHaveBeenCalled();
});
it("releases the next queued tip after a definite rejection without retaining an unsent payment", async () => {
  const first = await tipping(), second = await tipping(2);
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    throw new ActionError("Refused", new SponsorError("quota_exceeded", "daily limit"));
  });
  const rejected = expect(sendReactionAppreciation(ctx, first, review, store)).rejects.toThrow("Refused");
  const next = sendReactionAppreciation(ctx, second, review, store);
  await rejected; await next;
  expect(submitAction).toHaveBeenCalledTimes(2);
  expect(pending).toBeUndefined();
});
it("waits and retries only a preflight pause when a different wallet payment wins the nonce lock", async () => {
  const operations = await tipping();
  const earlier = { ...review, transaction, createdAt: Date.now() };
  vi.mocked(store.load).mockResolvedValueOnce(undefined).mockImplementationOnce(async () => { pending = earlier; return pending; });
  canonicalTip();
  vi.useFakeTimers();
  const job = sendReactionAppreciation(ctx, operations, review, store);
  await vi.advanceTimersByTimeAsync(0);
  expect(submitAction).toHaveBeenCalledTimes(1);
  expect(store.save).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3000); await job;
  expect(submitAction).toHaveBeenCalledTimes(2);
  expect(store.save).toHaveBeenCalledTimes(1);
});
it("clears an explicitly unsent tip journal before retrying its nonce pause", async () => {
  const operations = await tipping();
  vi.useFakeTimers();
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    throw new SubmissionDeferredError("Invalid account nonce");
  });
  const job = sendReactionAppreciation(ctx, operations, review, store);
  await vi.advanceTimersByTimeAsync(0);
  expect(pending).toBeUndefined();
  expect(submitAction).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3000); await job;
  expect(submitAction).toHaveBeenCalledTimes(2);
  expect(pending).toBeUndefined();
});
