// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { ProtocolClient, Provider, TransactionOutcomeUnknownError, type TransactionJson } from "@osp/sdk";
import { fakeProvider, fixtureDeployment } from "../testing/fixtures";
import { useToasts } from "../stores/toasts";
import { checkActionConfirmation, unknownActionTransaction } from "./confirmation";

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); useToasts.getState().clear(); });
const txId = "0x1220" + "42".repeat(32);
const transaction: TransactionJson = { id: txId, header: { chain_id: fixtureDeployment().chainId } };
function fixture(receipt: Record<string, unknown> = { id: txId, reverted: false }) {
  const provider = fakeProvider(), client = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
  provider.wait = vi.fn().mockResolvedValue({ blockId: "included", blockNumber: 101 });
  provider.getBlocksById = vi.fn().mockResolvedValue({ block_items: [{ block_id: "included", receipt: { transaction_receipts: [receipt] } }] });
  return { client, provider };
}

it("finds the original unknown transaction through wrapped and cyclic error causes", () => {
  const unknown = new TransactionOutcomeUnknownError(transaction, { id: txId, rpc_error: "timeout" } as never);
  const outer = new Error("Action is pending", { cause: new Error("Wrapper", { cause: unknown }) });
  expect(unknownActionTransaction(outer)).toBe(transaction);
  expect(unknownActionTransaction({ name: "TransactionOutcomeUnknownError", transaction })).toBe(transaction);
  const cyclic = new Error("cycle"); cyclic.cause = cyclic;
  expect(unknownActionTransaction(cyclic)).toBeUndefined();
  expect(unknownActionTransaction(new Error("network error"))).toBeUndefined();
  expect(unknownActionTransaction({ name: "TransactionOutcomeUnknownError", transaction: {} })).toBeUndefined();
  expect(unknownActionTransaction({ get name() { throw Error("accessor failed"); } })).toBeUndefined();
});

it.each([false, true])("reads the existing canonical receipt and reports reverted=%s without sending anything", async reverted => {
  const f = fixture({ id: txId, reverted });
  expect(await checkActionConfirmation(f, transaction)).toBe(reverted ? "reverted" : "confirmed");
  expect(f.provider.wait).toHaveBeenCalledWith(txId, "byTransactionId", 1500);
  expect(f.provider.getBlocksById).toHaveBeenCalledWith(["included"], { returnBlock: false, returnReceipt: true });
  expect(f.provider.sent).toHaveLength(0);
});

it.each([undefined, null, "", "timeout", false, 0])("keeps non-null rpc_error=%j receipts pending", async rpc_error => {
  const f = fixture({ id: txId, reverted: false, rpc_error });
  expect(await checkActionConfirmation(f, transaction)).toBe(rpc_error == null ? "confirmed" : "pending");
  expect(f.provider.sent).toHaveLength(0);
});

it.each([false, true])("reconciles only pending notices for the checked transaction when reverted=%s", async reverted => {
  const f = fixture({ id: txId, reverted });
  const notices = useToasts.getState();
  notices.push({ id: "matching-info", transactionId: txId, kind: "info", title: "Vote: confirmation pending", details: [txId], sticky: true });
  notices.push({ id: "matching-pending", transactionId: txId, kind: "pending", title: "Vote: sent", details: [txId], sticky: true });
  notices.push({ id: "unrelated", transactionId: "other", kind: "info", title: "Other: confirmation pending", sticky: true });
  notices.push({ id: "already-done", transactionId: txId, kind: "success", title: "Vote: confirmed" });
  const unchanged = useToasts.getState().toasts.slice(2);
  expect(await checkActionConfirmation(f, transaction)).toBe(reverted ? "reverted" : "confirmed");
  const current = useToasts.getState().toasts;
  for (const notice of current.slice(0, 2)) {
    expect(notice).toMatchObject({ transactionId: txId, details: [txId], ...(reverted
      ? { kind: "error", title: "Vote: rejected by the network", message: "The network rejected this action.", sticky: true }
      : { kind: "success", title: "Vote: confirmed", message: "Confirmed on the network.", sticky: false }) });
  }
  expect(current.slice(2)).toEqual(unchanged);
  expect(f.provider.sent).toHaveLength(0);
});

it("leaves the pending notice untouched while its receipt is unavailable", async () => {
  const f = fixture({ id: txId, rpc_error: "" });
  useToasts.getState().push({ id: "pending", transactionId: txId, kind: "info", title: "Vote: confirmation pending", sticky: true });
  const before = useToasts.getState().toasts;
  expect(await checkActionConfirmation(f, transaction)).toBe("pending");
  expect(useToasts.getState().toasts).toBe(before);
  expect(f.provider.sent).toHaveLength(0);
});

it("keeps inclusion timeouts and missing or mismatched receipts pending", async () => {
  const f = fixture();
  f.provider.wait = vi.fn().mockRejectedValue(new Error("still pending"));
  expect(await checkActionConfirmation(f, transaction)).toBe("pending");
  expect(f.provider.getBlocksById).not.toHaveBeenCalled();
  f.provider.wait = vi.fn().mockResolvedValue({ blockId: "included", blockNumber: 101 });
  for (const block of [
    { block_id: "other-block", receipt: { transaction_receipts: [{ id: txId }] } },
    { block_id: "included", receipt: { transaction_receipts: [{ id: "other-transaction" }] } },
    { block_id: "included" },
    { block_id: "included", receipt: { transaction_receipts: [{ id: txId, reverted: "false" }] } },
  ]) {
    f.provider.getBlocksById = vi.fn().mockResolvedValue({ block_items: [block] });
    expect(await checkActionConfirmation(f, transaction)).toBe("pending");
  }
  expect(f.provider.sent).toHaveLength(0);
});

it("rejects the wrong transaction network or RPC network before confirmation lookup", async () => {
  const f = fixture();
  await expect(checkActionConfirmation(f, { ...transaction, header: { chain_id: "other-network" } })).rejects.toThrow("different network");
  expect(f.provider.wait).not.toHaveBeenCalled();
  f.provider.getChainId = vi.fn().mockResolvedValue("other-network");
  await expect(checkActionConfirmation(f, transaction)).rejects.toThrow("does not match");
  await expect(checkActionConfirmation(f, {})).rejects.toThrow("no transaction ID");
  expect(f.provider.wait).not.toHaveBeenCalled();
  expect(f.provider.sent).toHaveLength(0);
});

it("uses metadata-only canonical inclusion for a real Provider before fetching its receipt", async () => {
  const provider = new Provider(["https://rpc.invalid"]), deployment = fixtureDeployment();
  const client = new ProtocolClient({ rpc: provider, deployment });
  vi.spyOn(provider, "getChainId").mockResolvedValue(deployment.chainId);
  const send = vi.spyOn(provider, "sendTransaction");
  const wait = vi.spyOn(provider, "wait");
  vi.spyOn(provider, "getTransactionsById").mockResolvedValue({ transactions: [{ transaction: { id: txId }, containing_blocks: ["included"] }] } as never);
  const blocks = vi.spyOn(provider, "getBlocksById").mockImplementation(async (_ids, options) => ({
    block_items: [{ block_id: "included", block_height: "101", ...(options?.returnReceipt && { receipt: { transaction_receipts: [{ id: txId, reverted: false }] } }) }],
  }) as never);
  vi.spyOn(provider, "getHeadInfo").mockResolvedValue({ head_topology: { id: "head", height: "102" } } as never);
  vi.spyOn(provider, "getBlocks").mockResolvedValue([{ block_id: "included", block_height: "101" }] as never);
  expect(await checkActionConfirmation({ client }, transaction)).toBe("confirmed");
  expect(blocks.mock.calls.map(([, options]) => options)).toEqual([
    { returnBlock: false, returnReceipt: false }, { returnBlock: false, returnReceipt: true },
  ]);
  expect(wait).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
});
