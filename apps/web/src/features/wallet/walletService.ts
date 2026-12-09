import { appreciationAvailable, appreciationPurchaseOperations, assertNotReverted, decodeReceiptEvents, formatWalletAmount, Provider, randomBytes, waitForInclusion, walletBalance, walletTransferOperation, type OperationJson, type SubmitResult, type TransactionJson, type TransactionReceipt, type WalletBalance, type ProtocolClient } from "@osp/sdk";
import { create } from "zustand";
import { humanizeError, SubmissionDeferredError, submitAction, withAccountSubmission, type SubmitContext } from "../../tx/submit";
import { deriveAesKey, EncryptedStore } from "../../vault/encryptedStore";
import { defaultStorage } from "../../vault/storage";
import type { Session } from "../../vault/store";
import { findSupersededTransaction, SUPERSEDED_PAYMENT_MESSAGE, type SupersededTransaction } from "../../tx/supersededTransaction";

export interface WalletReview { balance: WalletBalance; to: string; amount: string; all: boolean; account: string; exchange?: "buy" | "redeem" }
export interface PendingWalletTransfer extends WalletReview { transaction: TransactionJson; createdAt: number; kind?: "reaction-tip" }
export type TransferStore = Pick<EncryptedStore<PendingWalletTransfer>, "load" | "save" | "clear">;
export interface WalletActivity {
  phase: "preparing" | "submitting" | "confirming" | "pending" | "confirmed" | "failed";
  message: string;
  transactionId?: string;
  exchange?: "buy" | "redeem";
}
/** Survives SPA navigation; the encrypted journal handles browser reloads. */
export const useWalletActivity = create<{ activities: Record<string, WalletActivity> }>(() => ({ activities: {} }));
export function walletActivityKey(client: ProtocolClient, account: string, signer: string): string {
  return `${client.chainId}:${client.deployment.contracts.token.address}:${account}:${signer}`;
}
export function walletActivityBusy(activity: WalletActivity | undefined): boolean {
  return Boolean(activity && ["preparing", "submitting", "confirming"].includes(activity.phase));
}
function reportWalletActivity(ctx: SubmitContext, review: WalletReview, activity: WalletActivity) {
  const key = walletActivityKey(ctx.client, review.account, ctx.signer.getAddress());
  useWalletActivity.setState(state => ({ activities: { ...state.activities, [key]: { ...activity, exchange: review.exchange } } }));
}
function startWalletActivity(ctx: SubmitContext, review: WalletReview) {
  const key = walletActivityKey(ctx.client, review.account, ctx.signer.getAddress());
  if (walletActivityBusy(useWalletActivity.getState().activities[key])) throw new Error("A wallet transaction is already in progress. Follow its status in Wallet.");
  reportWalletActivity(ctx, review, { phase: "preparing", message: review.exchange === "buy" ? "Preparing your OSAT purchase…" : review.exchange === "redeem" ? "Preparing your OSAT redemption…" : "Preparing your transfer…" });
}
function walletCompleted(review: WalletReview): string {
  const amount = formatWalletAmount(review.amount, review.balance.decimals);
  return review.exchange === "buy" ? `Bought ${amount} OSAT.` : review.exchange === "redeem" ? `Redeemed ${amount} OSAT.` : `Sent ${amount} ${review.balance.symbol}.`;
}
function walletFailed(ctx: SubmitContext, review: WalletReview, error: unknown, transactionId?: string) {
  reportWalletActivity(ctx, review, { phase: transferOutcomeUnknown(error) ? "pending" : "failed", message: transferOutcomeUnknown(error) ? "Confirmation is taking longer. Your saved transaction will be checked automatically; it will not be sent again." : humanizeError(error), transactionId });
}
export async function walletTransferStore(session: Session, client: ProtocolClient): Promise<EncryptedStore<PendingWalletTransfer>> {
  if (typeof window !== "undefined" && typeof indexedDB === "undefined") throw new Error("Enable browser storage to keep your wallet transfer status before sending.");
  const scope = walletActivityKey(client, session.identity.account, session.identity.signer.getAddress());
  return new EncryptedStore(defaultStorage(), `osp.web.wallet.${scope}`, await deriveAesKey(session.identity.seed, `wallet:${scope}`));
}
export function transferOutcomeUnknown(error: unknown): boolean {
  let current = error;
  for (let n = 0; n < 5 && current instanceof Error; n++) {
    if (current.name === "TransactionOutcomeUnknownError") return true;
    current = current.cause;
  }
  return false;
}
export async function sendWalletTransfer(ctx: SubmitContext, review: WalletReview, store: TransferStore, onPending?: (pending: PendingWalletTransfer) => void): Promise<string> {
  startWalletActivity(ctx, review);
  let savedId: string | undefined;
  const clearOwnRecord = () => withAccountSubmission(ctx, async () => {
    if (savedId && (await store.load())?.transaction.id === savedId) await store.clear();
  });
  try {
    const operation = await walletTransferOperation(ctx.client, review.balance, review.to, review.amount);
    const result = await submitAction(ctx, [operation], {
      label: `Sending ${review.balance.symbol}`,
      success: `${review.balance.symbol} transferred`,
      waitForReceipt: true,
      beforeSubmit: async () => {
        if (await store.load()) throw new Error("Check the pending wallet transfer before sending another.");
        const fresh = await walletBalance(ctx.client, review.balance.token, review.account, ctx.signer.getAddress());
        if (fresh.address !== review.balance.address || fresh.contract !== review.balance.contract) throw new Error("The wallet changed. Review this transfer again.");
        if (BigInt(fresh.available) < BigInt(review.amount)) throw new Error("Your available balance changed. Review the amount again.");
        await walletTransferOperation(ctx.client, fresh, review.to, review.amount);
        reportWalletActivity(ctx, review, { phase: "submitting", message: "Signing and sending your transfer…" });
      },
      beforeBroadcast: async (transaction) => {
        if (!transaction.id) throw new Error("Could not save this transfer's transaction ID.");
        const pending = { ...review, transaction, createdAt: Date.now() };
        await store.save(pending);
        savedId = transaction.id;
        onPending?.(pending);
        reportWalletActivity(ctx, review, { phase: "confirming", message: "Submitting your transfer and waiting for confirmation…", transactionId: savedId });
      },
    });
    await clearOwnRecord();
    reportWalletActivity(ctx, review, { phase: "confirmed", message: walletCompleted(review), transactionId: result.transaction.id });
    return result.transaction.id ?? "";
  } catch (error) {
    // Unknown outcomes retain the exact signed request across reloads. Explicit refusals
    // and reverts can be reviewed again, but never clear another tab's existing record.
    if (savedId && !transferOutcomeUnknown(error)) await clearOwnRecord();
    walletFailed(ctx, review, error, savedId);
    throw error;
  }
}
class WalletChainMismatchError extends Error {}
interface WalletConfirmation { receipt: TransactionReceipt; block: { blockId: string; blockNumber?: number } }
type WalletResolution = WalletConfirmation | { superseded: SupersededTransaction };
async function walletConfirmation(ctx: SubmitContext, pending: PendingWalletTransfer): Promise<WalletResolution | undefined> {
  const client = ctx.client;
  if (await client.provider.getChainId() !== client.chainId) throw new WalletChainMismatchError("Wallet RPC chain mismatch.");
  const id = pending.transaction.id;
  if (!id) throw new Error("The saved transfer has no transaction ID.");
  // Match normal submissions: metadata-only canonical inclusion checks avoid
  // koilib.wait downloading full blocks on every queued tip recovery poll.
  let included;
  try { included = client.provider instanceof Provider ? await waitForInclusion(client.provider, id, 1500) : await client.provider.wait(id, "byTransactionId", 1500); }
  catch {
    const superseded = await findSupersededTransaction(client, pending.transaction, ctx.signer.getAddress());
    return superseded ? { superseded } : undefined;
  }
  const blocks = await client.provider.getBlocksById([included.blockId], { returnBlock: false, returnReceipt: true });
  const receipt = blocks.block_items.find(b => b.block_id === included.blockId)?.receipt?.transaction_receipts?.find(r => r.id === id);
  if (!receipt || receipt.rpc_error) return undefined;
  return { receipt, block: included };
}
async function settleWalletConfirmation(ctx: SubmitContext, pending: PendingWalletTransfer, store: TransferStore, resolution: WalletResolution): Promise<void> {
  const id = pending.transaction.id;
  await withAccountSubmission(ctx, async () => {
    if ((await store.load())?.transaction.id === id) await store.clear();
  });
  const key = walletActivityKey(ctx.client, pending.account, ctx.signer.getAddress());
  const current = useWalletActivity.getState().activities[key];
  if (pending.kind !== "reaction-tip" && (!current?.transactionId || current.transactionId === id)) {
    const rejected = "superseded" in resolution || resolution.receipt.reverted;
    const message = "superseded" in resolution ? SUPERSEDED_PAYMENT_MESSAGE : resolution.receipt.reverted ? "The network rejected this transaction. Review a new transaction before trying again." : walletCompleted(pending);
    reportWalletActivity(ctx, pending, { phase: rejected ? "failed" : "confirmed", message, transactionId: id });
  }
}
export async function checkWalletTransfer(ctx: SubmitContext, pending: PendingWalletTransfer, store: TransferStore): Promise<"confirmed" | "reverted" | "superseded" | "pending"> {
  const confirmed = await walletConfirmation(ctx, pending);
  if (!confirmed) return "pending";
  await settleWalletConfirmation(ctx, pending, store, confirmed);
  return "superseded" in confirmed ? "superseded" : confirmed.receipt.reverted ? "reverted" : "confirmed";
}

/** Purchases and redemptions share the encrypted pending-transaction journal. */
export async function sendAppreciationExchange(ctx: SubmitContext, review: WalletReview, store: TransferStore, onPending?: (pending: PendingWalletTransfer) => void): Promise<string> {
  if (!appreciationAvailable(ctx.client) || !review.exchange) throw new Error("OSAT appreciation is not activated.");
  if (review.to !== ctx.signer.getAddress()) throw new Error("The signing wallet changed. Review this purchase again.");
  startWalletActivity(ctx, review);
  const nonce = randomBytes(16), buying = review.exchange === "buy";
  let savedId: string | undefined;
  const clear = () => withAccountSubmission(ctx, async () => { if (savedId && (await store.load())?.transaction.id === savedId) await store.clear(); });
  try {
    const operations = buying ? await appreciationPurchaseOperations(ctx.client, review.account, review.to, review.amount, nonce)
      : [await ctx.client.ops.token.redeem_appreciation({ account: review.account, to: review.to, value: review.amount, nonce })];
    const result = await submitAction(ctx, operations, {
      label: buying ? "Buying OSAT" : "Redeeming OSAT", success: buying ? "OSAT added to your wallet" : "OSAT redeemed for KOIN", waitForReceipt: true,
      beforeSubmit: async () => {
        if (await store.load()) throw new Error("Check the pending wallet transaction before sending another.");
        const [fresh, configResult] = await Promise.all([
          walletBalance(ctx.client, buying ? "native" : "osat", review.account, review.to),
          ctx.client.reads.token.get_appreciation_config({}),
        ]);
        if (BigInt(fresh.available) < BigInt(review.amount)) throw new Error("Your available balance changed. Review the amount again.");
        const config = configResult?.value;
        if (config?.version !== 1) throw new Error("OSAT terms changed. Refresh your wallet before continuing.");
        reportWalletActivity(ctx, review, { phase: "submitting", message: buying ? "Signing and sending your OSAT purchase…" : "Signing and sending your OSAT redemption…" });
      },
      beforeBroadcast: async transaction => {
        if (!transaction.id) throw new Error("Could not save this transaction's ID.");
        const pending = { ...review, transaction, createdAt: Date.now() };
        await store.save(pending); savedId = transaction.id; onPending?.(pending);
        reportWalletActivity(ctx, review, { phase: "confirming", message: buying ? "Submitting your purchase and waiting for confirmation…" : "Submitting your redemption and waiting for confirmation…", transactionId: savedId });
      },
    });
    await clear();
    reportWalletActivity(ctx, review, { phase: "confirmed", message: walletCompleted(review), transactionId: result.transaction.id });
    return result.transaction.id ?? "";
  } catch (error) {
    if (savedId && !transferOutcomeUnknown(error)) await clear();
    walletFailed(ctx, review, error, savedId);
    throw error;
  }
}

export type ReactionTipProgress = "queued" | "sending" | "confirming" | "waiting";
export type ReactionTipResult = SubmitResult & { tipSkipped?: string };
// Includes journal cleanup, which is deliberately outside the shorter nonce
// lock. Otherwise the next tip can see its predecessor's recovery record.
const reactionTips = new Map<string, Promise<unknown>>();
const reactionIntents = new Map<string, Promise<ReactionTipResult>>();
const nextTipCheck = () => new Promise<void>(resolve => setTimeout(resolve, 3000));

async function confirmedWalletPayment(ctx: SubmitContext, pending: PendingWalletTransfer, store: TransferStore): Promise<WalletResolution | undefined> {
  let confirmed;
  try { confirmed = await walletConfirmation(ctx, pending); }
  catch (error) { if (error instanceof WalletChainMismatchError) throw error; return undefined; }
  if (confirmed) await settleWalletConfirmation(ctx, pending, store, confirmed);
  return confirmed;
}

/** Queue all opted-in tips for this wallet, including across mounted posts and
 * client instances. Only unsent preflight pauses are retried. An uncertain signed
 * payment is reconciled by its original ID and is never submitted again. */
export function sendReactionAppreciation(ctx: SubmitContext, operations: OperationJson[], review: WalletReview, store: TransferStore, onProgress?: (progress: ReactionTipProgress) => void): Promise<ReactionTipResult> {
  const key = walletActivityKey(ctx.client, review.account, ctx.signer.getAddress());
  onProgress?.("queued");
  // A second mounted view of the same content can still have stale indexed
  // reactions. Share its existing intent instead of paying for the same tap twice.
  const reaction = operations[0]?.call_contract;
  const intent = reaction ? JSON.stringify([key, reaction.contract_id, reaction.entry_point, reaction.args]) : undefined;
  const existing = intent ? reactionIntents.get(intent) : undefined;
  if (existing) return existing;
  const job = (reactionTips.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const clear = (id: string) => withAccountSubmission(ctx, async () => { if ((await store.load())?.transaction.id === id) await store.clear(); });
    for (;;) {
      // Wait outside the nonce lock so another wallet action can finish cleanup.
      const earlier = await store.load();
      if (earlier) {
        onProgress?.("waiting");
        if (!await confirmedWalletPayment(ctx, earlier, store)) await nextTipCheck();
        continue;
      }
      let saved: PendingWalletTransfer | undefined, tipSkipped: string | undefined;
      const planned = [...operations];
      try {
        onProgress?.("sending");
        const result = await submitAction(ctx, planned, {
          label: "Saving your reaction and appreciation", success: "Reaction saved and OSAT appreciation sent", waitForReceipt: true, quietProgress: true, deferUnsentRetry: true,
          beforeSubmit: async () => {
            if (await store.load()) throw new SubmissionDeferredError("Waiting for the previous wallet payment.");
            const fresh = await walletBalance(ctx.client, "osat", review.account, ctx.signer.getAddress());
            if (BigInt(fresh.available) < BigInt(review.amount)) {
              // Earlier queued tips may have spent the remaining balance. Keep
              // the reaction free, matching the initial insufficient-balance UX.
              if (!planned[0]) throw new Error("The queued reaction is unavailable.");
              planned.splice(1);
              tipSkipped = "Reaction saved without a tip. Add OSAT in your wallet to continue automatic tipping.";
            }
          },
          beforeBroadcast: async transaction => {
            if (!tipSkipped) {
              if (!transaction.id) throw new Error("Could not save your tip's transaction ID.");
              saved = { ...review, transaction, createdAt: Date.now(), kind: "reaction-tip" };
              await store.save(saved);
            }
            onProgress?.("confirming");
          },
        });
        if (saved?.transaction.id) await clear(saved.transaction.id);
        return { ...result, ...(tipSkipped && { tipSkipped }) };
      } catch (error) {
        if (error instanceof SubmissionDeferredError) {
          if (saved?.transaction.id) await clear(saved.transaction.id);
          onProgress?.("queued"); await nextTipCheck(); continue;
        }
        if (saved?.transaction.id && transferOutcomeUnknown(error)) {
          onProgress?.("waiting");
          for (;;) {
            const confirmed = await confirmedWalletPayment(ctx, saved, store);
            if (confirmed) {
              if ("superseded" in confirmed) throw new Error(SUPERSEDED_PAYMENT_MESSAGE);
              assertNotReverted(saved.transaction, confirmed.receipt);
              return { transaction: saved.transaction, receipt: confirmed.receipt, events: decodeReceiptEvents(confirmed.receipt, ctx.client.deployment), rcUsed: confirmed.receipt.rc_used ?? "0", sponsored: saved.transaction.header?.payer !== ctx.signer.getAddress(), sponsor: saved.transaction.header?.payer, refusals: [], block: confirmed.block };
            }
            await nextTipCheck();
          }
        }
        if (saved?.transaction.id) await clear(saved.transaction.id);
        throw error;
      }
    }
  });
  reactionTips.set(key, job);
  if (intent) reactionIntents.set(intent, job);
  const cleanup = () => {
    if (reactionTips.get(key) === job) reactionTips.delete(key);
    if (intent && reactionIntents.get(intent) === job) reactionIntents.delete(intent);
  };
  void job.then(cleanup, cleanup);
  return job;
}
