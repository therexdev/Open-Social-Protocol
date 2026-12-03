import { Provider, waitForInclusion, type TransactionJson } from "@osp/sdk";
import { useToasts } from "../stores/toasts";
import type { SubmitContext } from "./submit";

/** Recover the existing signed request from wrapped failures; never construct a
 * replacement or treat an ordinary network error as a submitted transaction. */
export function unknownActionTransaction(error: unknown): TransactionJson | undefined {
  let current = error;
  const seen = new Set<object>();
  for (let depth = 0; depth < 16 && current && typeof current === "object"; depth++) {
    if (seen.has(current)) return;
    seen.add(current);
    try {
      const value = current as { name?: unknown; transaction?: unknown; cause?: unknown };
      if (value.name === "TransactionOutcomeUnknownError" && value.transaction && typeof value.transaction === "object" && !Array.isArray(value.transaction)) {
        const transaction = value.transaction as TransactionJson;
        if (typeof transaction.id === "string" && transaction.id.trim()) return transaction;
      }
      current = value.cause;
    } catch { return; } // Error-like objects can contain accessors from other code.
  }
  return;
}

/** Reconcile only the original ID using a receipt from its current canonical
 * block. This is block inclusion, not irreversible finality. Never broadcasts. */
export async function checkActionConfirmation(ctx: Pick<SubmitContext, "client">, transaction: TransactionJson): Promise<"confirmed" | "reverted" | "pending"> {
  const { client } = ctx, id = transaction.id;
  if (!id) throw new Error("The saved action has no transaction ID.");
  if (transaction.header?.chain_id && transaction.header.chain_id !== client.chainId)
    throw new Error("This action belongs to a different network. Switch back to its network to check confirmation.");
  if (await client.provider.getChainId() !== client.chainId)
    throw new Error("The network endpoint does not match this action's network.");
  let included;
  try {
    included = client.provider instanceof Provider
      ? await waitForInclusion(client.provider, id, 1500)
      : await client.provider.wait(id, "byTransactionId", 1500);
  } catch { return "pending"; }
  if (!included?.blockId) return "pending";
  const blocks = await client.provider.getBlocksById([included.blockId], { returnBlock: false, returnReceipt: true });
  const receipt = blocks.block_items?.find(block => block.block_id === included.blockId)?.receipt?.transaction_receipts?.find(value => value.id === id);
  if (!receipt || receipt.rpc_error !== undefined && receipt.rpc_error !== null) return "pending";
  if (receipt.reverted !== undefined && typeof receipt.reverted !== "boolean") return "pending";
  const status = receipt.reverted ? "reverted" : "confirmed";
  const notices = useToasts.getState();
  for (const notice of notices.toasts) {
    if (notice.transactionId !== id || notice.kind !== "info" && notice.kind !== "pending") continue;
    const title = notice.title.replace(/: (?:confirmation pending|sent)$/, "");
    notices.update(notice.id, status === "confirmed"
      ? { kind: "success", title: `${title}: confirmed`, message: "Confirmed on the network.", sticky: false }
      : { kind: "error", title: `${title}: rejected by the network`, message: "The network rejected this action.", sticky: true });
  }
  return status;
}
