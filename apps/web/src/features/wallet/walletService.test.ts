// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { encode, toBase64url, ProtocolClient, identityFromSeed, TransactionOutcomeUnknownError, SponsorError, type TransactionJson } from "@osp/sdk";
import { fakeProvider, fakeReceipt, fixtureDeployment } from "../../testing/fixtures";
import { ActionError, submitAction, type SubmitContext } from "../../tx/submit";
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
    expect(context.payment).toBe("sponsor-only");
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    return { transaction, sponsored: true } as never;
  });
});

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
it("uses sponsor-only payment, persists before submission and clears after confirmation", async () => {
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

it("retains an uncertain reaction tip and prevents paying it again after a reload", async () => {
  client.deployment.appreciation = true;
  vi.spyOn(client.reads.token, "get_appreciation_balance").mockResolvedValue({ value: "100000000" });
  review = { ...review, amount: "25000000", balance: { ...review.balance, decimals: 8, balance: "100000000", available: "100000000", locked: "0" } };
  vi.mocked(submitAction).mockImplementationOnce(async (_ctx, _ops, options) => {
    await options.beforeSubmit?.(); await options.beforeBroadcast?.(transaction);
    throw new ActionError("Pending", new TransactionOutcomeUnknownError(transaction, fakeReceipt(transaction, { rpc_error: "timeout" })));
  });
  await expect(sendReactionAppreciation(ctx, [], review, store)).rejects.toThrow("Pending");
  expect(pending?.transaction.id).toBe(transaction.id);
  await expect(sendReactionAppreciation(ctx, [], review, store)).rejects.toThrow("awaiting confirmation");
  expect(pending?.transaction.id).toBe(transaction.id);
});
