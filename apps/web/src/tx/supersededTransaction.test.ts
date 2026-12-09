// @vitest-environment node
import { expect, it, vi } from "vitest";
import { toBase64url, type ProtocolClient, type TransactionJson } from "@osp/sdk";
import { findSupersededTransaction, transactionNonce } from "./supersededTransaction";

function fixture() {
  const signer = "wallet", chain = "fixture-chain";
  const transaction = { id: "original", header: { chain_id: chain, payee: signer, nonce: "KBI=" } } as TransactionJson;
  const replacement = { ...transaction, header: { ...transaction.header! }, id: "replacement" };
  const block = { block_id: "final-block", block_height: "100", block: { id: "final-block", header: { height: "100" }, transactions: [replacement] },
    receipt: { transaction_receipts: [{ id: replacement.id, reverted: false }] } };
  const provider = { getChainId: vi.fn().mockResolvedValue(chain), call: vi.fn(async (method: string) => method === "chain.get_account_nonce" ? { nonce: "KBM=" } : { values: [{ trx: { transaction: replacement } }] }),
    getTransactionsById: vi.fn().mockResolvedValue({ transactions: [{ transaction: replacement, containing_blocks: [block.block_id] }] }),
    getHeadInfo: vi.fn().mockResolvedValue({ head_topology: { id: "head", height: "120" }, last_irreversible_block: "110" }),
    getBlocksById: vi.fn().mockResolvedValue({ block_items: [block] }),
    getBlocks: vi.fn().mockResolvedValue([{ block_id: block.block_id, block_height: block.block_height }]),
    sendTransaction: vi.fn(), prepareTransaction: vi.fn() };
  const client = { chainId: chain, provider } as unknown as ProtocolClient;
  return { client, provider, transaction, replacement, block, signer };
}

it("requires a different finalized canonical transaction using the exact payee and nonce, without broadcasting", async () => {
  const f = fixture();
  expect(await findSupersededTransaction(f.client, f.transaction, f.signer)).toEqual({ replacementId: "replacement", blockId: "final-block", blockNumber: 100 });
  expect(f.provider.getBlocks).toHaveBeenCalledExactlyOnceWith(100, 1, "head", { returnBlock: false, returnReceipt: false });
  expect(f.provider.sendTransaction).not.toHaveBeenCalled(); expect(f.provider.prepareTransaction).not.toHaveBeenCalled();
});

it.each(["unspent nonce", "missing history", "same transaction", "other nonce", "other payee", "other chain", "wrong endpoint", "not irreversible", "fork", "missing receipt", "RPC error receipt", "reverted replacement", "unverified body", "missing block", "mismatched block", "RPC failure"])("keeps the journal unresolved for %s", async kind => {
  const f = fixture();
  if (kind === "unspent nonce") f.provider.call.mockResolvedValue({ nonce: "KBE=" } as never);
  if (kind === "missing history") f.provider.call.mockImplementation(async method => method === "chain.get_account_nonce" ? { nonce: "KBM=" } : { values: [] });
  if (kind === "same transaction") f.replacement.id = f.transaction.id!;
  if (kind === "other nonce") f.replacement.header!.nonce = "KBQ=";
  if (kind === "other payee") f.replacement.header!.payee = "someone-else";
  if (kind === "other chain") f.replacement.header!.chain_id = "other-chain";
  if (kind === "wrong endpoint") f.provider.getChainId.mockResolvedValue("other-chain");
  if (kind === "not irreversible") f.provider.getHeadInfo.mockResolvedValue({ head_topology: { id: "head", height: "120" }, last_irreversible_block: "99" });
  if (kind === "fork") f.provider.getBlocks.mockResolvedValue([{ block_id: "other-fork", block_height: "100" }]);
  if (kind === "missing receipt") f.block.receipt.transaction_receipts = [];
  if (kind === "RPC error receipt") Object.assign(f.block.receipt.transaction_receipts[0]!, { rpc_error: "timeout" });
  if (kind === "reverted replacement") f.block.receipt.transaction_receipts[0]!.reverted = true;
  if (kind === "unverified body") f.block.block.transactions = [{ ...f.replacement, header: { ...f.replacement.header!, nonce: "KBQ=" } }];
  if (kind === "missing block") f.provider.getBlocksById.mockResolvedValue({ block_items: [] });
  if (kind === "mismatched block") f.block.block.id = "different-body";
  if (kind === "RPC failure") f.provider.getHeadInfo.mockRejectedValue(Error("Offline"));
  expect(await findSupersededTransaction(f.client, f.transaction, f.signer)).toBeUndefined();
  expect(f.provider.sendTransaction).not.toHaveBeenCalled();
});

it("coalesces status polls and throttles repeated optional history reads", async () => {
  const f = fixture(); f.provider.getBlocks.mockResolvedValue([]);
  const [one, two] = await Promise.all([findSupersededTransaction(f.client, f.transaction, f.signer), findSupersededTransaction(f.client, f.transaction, f.signer)]);
  expect(one).toBeUndefined(); expect(two).toBeUndefined();
  await findSupersededTransaction(f.client, f.transaction, f.signer);
  expect(f.provider.call.mock.calls.filter(call => call[0] === "account_history.get_account_history")).toHaveLength(1);
});

it("finds a replacement beyond a page of incoming activity", async () => {
  const f = fixture();
  f.provider.call.mockResolvedValueOnce({ nonce: "KBM=" })
    .mockResolvedValueOnce({ values: Array.from({ length: 40 }, (_, index) => ({ seq_num: String(200 - index) })) } as never)
    .mockResolvedValueOnce({ values: [{ seq_num: "160", trx: { transaction: f.replacement } }] } as never);
  expect(await findSupersededTransaction(f.client, f.transaction, f.signer)).toMatchObject({ replacementId: "replacement" });
  expect(f.provider.call).toHaveBeenLastCalledWith("account_history.get_account_history", { address: f.signer, limit: 40, ascending: false, irreversible: true, seq_num: "160" });
});

it("bounds an unsuccessful history search and leaves the outcome unresolved", async () => {
  const f = fixture();
  f.provider.call.mockImplementation(async method => method === "chain.get_account_nonce" ? { nonce: "KBM=" } :
    { values: Array.from({ length: 40 }, (_, index) => ({ seq_num: String(1000 - f.provider.call.mock.calls.length * 40 - index) })) } as never);
  expect(await findSupersededTransaction(f.client, f.transaction, f.signer)).toBeUndefined();
  expect(f.provider.call.mock.calls.filter(call => call[0] === "account_history.get_account_history")).toHaveLength(5);
  expect(f.provider.getBlocksById).not.toHaveBeenCalled();
});

it("accepts uint64 nonces and rejects malformed, overlong or overflowing encodings", () => {
  expect(transactionNonce("KAA=")).toBe(0n); expect(transactionNonce("KBI=")).toBe(18n); expect(transactionNonce("KOEB")).toBe(225n);
  expect(transactionNonce(toBase64url(Uint8Array.from([40, ...Array(9).fill(255), 1])))).toBe(0xffffffffffffffffn);
  for (const bytes of [[], [40], [8, 18], [40, 128], [40, 128, 0], [40, 1, 1], [40, ...Array(9).fill(255), 2]])
    expect(transactionNonce(toBase64url(Uint8Array.from(bytes)))).toBeUndefined();
});
