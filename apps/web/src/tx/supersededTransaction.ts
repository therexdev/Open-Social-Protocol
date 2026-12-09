import type { ProtocolClient, TransactionJson } from "@osp/sdk";
import { bytesOf } from "../util/bytes";

export interface SupersededTransaction { replacementId: string; blockId: string; blockNumber: number }
interface AccountHistory { values?: Array<{ seq_num?: string; trx?: { transaction?: TransactionJson } }> }
const checks = new WeakMap<object, Map<string, { retryAt: number; result: Promise<SupersededTransaction | undefined> }>>();

/** Koinos value_type.uint64_value (field 5). Reject malformed/overlong nonces. */
export function transactionNonce(encoded: string | undefined): bigint | undefined {
  const bytes = bytesOf(encoded);
  if (bytes.length < 2 || bytes.length > 11 || bytes[0] !== 40) return;
  let value = 0n;
  for (let index = 1; index < bytes.length; index++) {
    const byte = bytes[index]!;
    if (index === 10 && byte > 1) return;
    value |= BigInt(byte & 127) << BigInt((index - 1) * 7);
    if (!(byte & 128)) return index === bytes.length - 1 && (index === 1 || byte !== 0) ? value : undefined;
  }
  return;
}

/** History is only a hint. Another transaction must use this exact payee/nonce
 * in a verified canonical, irreversible block before the old request is released. */
async function probe(client: ProtocolClient, transaction: TransactionJson, signer: string): Promise<SupersededTransaction | undefined> {
  const header = transaction.header, nonce = transactionNonce(header?.nonce), payee = header?.payee || header?.payer;
  if (!transaction.id || nonce === undefined || !payee || payee !== signer || header?.chain_id !== client.chainId) return;
  const provider = client.provider;
  if (await provider.getChainId() !== client.chainId) return;
  const current = await provider.call<{ nonce?: string }>("chain.get_account_nonce", { account: payee });
  const latest = transactionNonce(current.nonce);
  if (latest === undefined || latest < nonce) return;
  const matches = (candidate: TransactionJson | undefined) => candidate?.id && candidate.id !== transaction.id &&
    candidate.header?.chain_id === client.chainId && (candidate.header.payee || candidate.header.payer) === payee && transactionNonce(candidate.header.nonce) === nonce;
  // Bounded, optional history. Incoming activity can fill a page without spending
  // this account's nonce, so continue through older pages when necessary.
  let candidate: TransactionJson | undefined, sequence: string | undefined;
  for (let page = 0; page < 5; page++) {
    const history = await provider.call<AccountHistory>("account_history.get_account_history", { address: payee, limit: 40, ascending: false, irreversible: true, ...(sequence !== undefined && { seq_num: sequence }) });
    const values = history.values ?? [];
    candidate = values.map(value => value.trx?.transaction).find(matches);
    if (candidate) break;
    if (values.length < 40) return;
    const last = values[values.length - 1]?.seq_num;
    if (!last || !/^\d{1,20}$/.test(last) || BigInt(last) === 0n || BigInt(last) > 0xffffffffffffffffn) return;
    const next = BigInt(last) - 1n;
    if (sequence !== undefined && next >= BigInt(sequence)) return;
    sequence = next.toString();
  }
  if (!candidate?.id) return;
  const result = await provider.getTransactionsById([candidate.id]);
  const blocks = result.transactions?.find(value => value.transaction?.id === candidate.id)?.containing_blocks;
  if (!blocks?.length) return;
  const head = await provider.getHeadInfo(), irreversible = Number(head.last_irreversible_block);
  if (!head.head_topology?.id || !Number.isSafeInteger(irreversible) || irreversible < 1 || irreversible > Number(head.head_topology.height)) return;
  const bodies = await provider.getBlocksById([...new Set(blocks)].slice(0, 4), { returnBlock: true, returnReceipt: true });
  for (const block of bodies.block_items ?? []) {
    const height = Number(block.block_height);
    if (!blocks.includes(block.block_id) || block.block?.id !== block.block_id || Number(block.block.header?.height) !== height || !Number.isSafeInteger(height) || height < 1 || height > irreversible) continue;
    const included = block.block?.transactions?.find(value => value.id === candidate.id);
    const receipt = block.receipt?.transaction_receipts?.find(value => value.id === candidate.id);
    if (!matches(included) || !receipt || receipt.reverted || receipt.rpc_error !== undefined && receipt.rpc_error !== null) continue;
    if (receipt.reverted !== undefined && typeof receipt.reverted !== "boolean") continue;
    const canonical = await provider.getBlocks(height, 1, head.head_topology.id, { returnBlock: false, returnReceipt: false });
    if (canonical.some(value => value.block_id === block.block_id && Number(value.block_height) === height))
      return { replacementId: candidate.id, blockId: block.block_id, blockNumber: height };
  }
  return;
}

/** Coalesce wallet/tip polls and throttle history reads. Never signs or submits. */
export function findSupersededTransaction(client: ProtocolClient, transaction: TransactionJson, signer: string): Promise<SupersededTransaction | undefined> {
  if (!transaction.id || transactionNonce(transaction.header?.nonce) === undefined) return Promise.resolve(undefined);
  let cache = checks.get(client.provider);
  if (!cache) { cache = new Map(); checks.set(client.provider, cache); }
  const key = `${client.chainId}:${signer}:${transaction.id}`, existing = cache.get(key);
  if (existing && existing.retryAt > Date.now()) return existing.result;
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  const entry = { retryAt: Infinity, result: Promise.resolve(undefined) as Promise<SupersededTransaction | undefined> };
  entry.result = probe(client, transaction, signer).catch(() => undefined).finally(() => { entry.retryAt = Date.now() + 15_000; });
  cache.set(key, entry);
  return entry.result;
}

export const SUPERSEDED_PAYMENT_MESSAGE = "The saved payment request was replaced by another confirmed transaction. Nothing was resent. Check your balance before making a new payment.";
