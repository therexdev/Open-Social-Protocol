/**
 * Every on-chain action goes through here: sponsor pool from Settings with self-pay fallback,
 * pending / confirmed / failed toasts (Mana only inside the details expander) and human wording
 * for sponsor refusals.
 */
import { InsufficientManaError, ProtocolClient, SponsorError, isPendingAccountResourcesError, type OperationJson, type SignerInterface, type SubmitResult, type TransactionJson } from "@osp/sdk";
import type { PaymentPreference } from "../stores/settings";
import { useToasts } from "../stores/toasts";
import { errorMessage } from "../util/format";
import { presentUsageLimit, usageLimitKind, usageLimitMessage } from "./usageLimit";
import { prepareHostedContent } from "../api/contentStorage";
import { rpcRetryAt } from "../api/rpcProvider";

export interface SubmitContext {
  client: ProtocolClient;
  signer: SignerInterface;
  payment: PaymentPreference;
  /** Private messaging aliases pay/send separately from the account hosting ciphertext. */
  contentSigner?: { account: string; signer: SignerInterface };
}

export interface SubmitOptions {
  signedTransport?: import("@osp/sdk").SubmitOptions["signedTransport"];
  beforeBroadcast?: (transaction: TransactionJson) => Promise<void>;
  /** Short human label: "Publishing your post". */
  label: string;
  /** Wording when confirmed. */
  success?: string;
  waitForReceipt?: boolean;
  /** Revalidate a prepared action after earlier submissions for this account finish. */
  beforeSubmit?: () => Promise<void>;
  /** The surrounding UI owns progress; keep routine confirmation out of its way. */
  quietProgress?: boolean;
  /** The game keeps an inline pending notice and reconciles the saved transaction. */
  inlinePending?: boolean;
  /** The owning queue retries definite unsent pauses without flashing a failure. */
  deferUnsentRetry?: boolean;
  /** Inline feedback for the action's control, including quiet submissions. */
  onProgress?: (progress: SubmissionProgress) => void | Promise<void>;
}

export interface SubmissionProgress {
  stage: "queued" | "preparing" | "sending" | "confirming" | "confirmed" | "pending";
  message: string;
  transactionId?: string;
}

// Background key sharing and user actions use the same account nonce. Serialize submissions
// across ProtocolClient instances (including an endpoint change) to avoid nonce collisions.
const submissions = new Map<string, Promise<unknown>>();

export async function withAccountSubmission<T>(ctx: SubmitContext, action: () => Promise<T>): Promise<T> {
  const key = `${ctx.client.chainId}:${ctx.signer.getAddress()}`;
  const previous = submissions.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    // The in-memory queue cannot coordinate another tab. Use the same account
    // lock across this origin; keep the queue as a fallback without Web Locks.
    if (typeof navigator !== "undefined" && navigator.locks?.request)
      return await navigator.locks.request(`osp:submit:${key}`, action);
    return await action();
  });
  submissions.set(key, next);
  try {
    return await next;
  } finally {
    if (submissions.get(key) === next) submissions.delete(key);
  }
}

export class ActionError extends Error {
  override name = "ActionError";
  override readonly cause: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.cause = cause;
  }
}

/** A preflight pause before any transaction was signed or sent. Its caller owns
 * rescheduling; it must not be presented as a failed payment. */
export class SubmissionDeferredError extends Error {
  override name = "SubmissionDeferredError";
}

export const PENDING_MANA_MESSAGE = "Mana is temporarily reserved by pending transactions. Your action has not been sent. Wait a moment and try again.";
const pendingSponsorMana = (error: unknown) => error instanceof SponsorError && error.category === "invalid_transaction" && error.status === 400 && /insufficient pending account resources/i.test(error.message);

export function unsentRetryAt(error: unknown): number | undefined {
  const cause = error instanceof ActionError ? error.cause : error;
  if (cause instanceof Error && /TransactionOutcomeUnknownError|TransactionRevertedError/.test(cause.name)) return;
  if (isPendingAccountResourcesError(cause) || pendingSponsorMana(cause)) return Date.now() + 3000;
  if (cause instanceof SponsorError && cause.category === "invalid_transaction" && cause.status === 400 && /invalid account nonce/i.test(cause.message)) return Date.now() + 3000;
  return rpcRetryAt(error);
}

export function sponsorWording(error: SponsorError): string {
  if (pendingSponsorMana(error)) return PENDING_MANA_MESSAGE;
  if (error.category === "invalid_transaction" && /\binvalid account nonce\b/i.test(error.message)) {
    return "Another transaction is still updating this account. Wait a moment and retry; this is not a Mana shortage.";
  }
  if (error.category === "invalid_transaction" && /\bnot friends\b/i.test(error.message)) {
    return "The network says these accounts are no longer friends. Refresh the profile before trying another action.";
  }
  switch (error.category) {
    case "quota_exceeded":
      if (/burst|too many|too quick/i.test(error.message)) return "You are doing that too quickly. Wait a moment and try again.";
      if (usageLimitKind(error) === "daily") return usageLimitMessage("daily");
      return "The free allowance from the sponsor is used up for now. Try again later, add another sponsor in Settings, or pay from your own account.";
    case "method_not_allowed":
      return "The sponsor does not cover this kind of action. You can pay from your own account or add another sponsor in Settings.";
    case "too_large":
      return "This action is too large for the sponsor to cover. Try a shorter post or pay from your own account.";
    case "chain_mismatch":
      return "The sponsor serves a different network than the one selected in Settings.";
    case "invalid_signature":
    case "invalid_transaction":
      return "The sponsor rejected this request. Check the network in Settings or try another sponsor.";
    case "temporarily_unavailable":
      return "The sponsor is not reachable right now. Try again in a moment or pay from your own account.";
    default:
      return error.message;
  }
}

/** Turns SDK / RPC failures into plain-language messages without jargon. */
export function humanizeError(error: unknown): string {
  if (isPendingAccountResourcesError(error)) return PENDING_MANA_MESSAGE;
  const limit = usageLimitKind(error);
  if (limit) return usageLimitMessage(limit);
  if (error instanceof InsufficientManaError) {
    const refusal = error.refusals.at(-1);
    if (refusal && (refusal.error.category === "invalid_transaction" || refusal.error.category === "invalid_signature" || /burst|too many|too quick/i.test(refusal.error.message))) return sponsorWording(refusal.error);
    return refusal
      ? `${sponsorWording(refusal.error)} Your account also has no Mana available for this action.`
      : "Your account has no Mana available for this action. Add a funded sponsor in Settings or fund the paying account.";
  }
  if (error instanceof SponsorError) return sponsorWording(error);
  if (error instanceof ActionError) return error.message;
  const message = errorMessage(error);
  const lower = message.toLowerCase();
  if (lower.includes("insufficient rc") || lower.includes("insufficient mana") || lower.includes("payer does not have enough")) {
    return "Your account cannot pay for this action right now and no sponsor accepted it. Add a sponsor in Settings or fund the account.";
  }
  if (lower.includes("duplicate idempotency key")) return "This post was already published; it is being reconciled.";
  if (lower.includes("unregistered")) return "This account is not registered on the network yet.";
  if (lower.includes("authority") || lower.includes("authorization")) return "The network refused this action: this device is not allowed to act for the account.";
  if (lower.includes("failed to fetch") || lower.includes("network") || lower.includes("econn")) return "The network endpoint is not reachable. Check the RPC list in Settings.";
  return message;
}

export const NO_SPONSOR_MESSAGE = "No sponsor is configured and your settings do not allow paying from your own account. Add a sponsor in Settings or change who pays.";

/** Why the payment preference cannot be honoured right now, if it cannot. */
export function paymentBlocker(payment: PaymentPreference, sponsorCount: number): string | undefined {
  return payment === "sponsor-only" && sponsorCount === 0 ? NO_SPONSOR_MESSAGE : undefined;
}

/** Submits operations with the payment preference; reports progress through toasts. */
export async function submitAction(ctx: SubmitContext, operations: OperationJson[], options: SubmitOptions): Promise<SubmitResult> {
  const toasts = useToasts.getState();
  // "Sponsors only" with an empty pool would silently fall through to self-pay in the SDK.
  const blocker = paymentBlocker(ctx.payment, ctx.client.sponsors.sponsors.length);
  if (blocker) {
    toasts.push({ kind: "error", title: `${options.label}: not sent`, message: blocker, sticky: true });
    throw new ActionError(blocker);
  }
  const id = options.quietProgress ? undefined : toasts.push({ kind: "pending", title: options.label, sticky: true });
  const report = (patch: Parameters<typeof toasts.push>[0]) => {
    if (id) toasts.update(id, patch);
    else if (patch.kind === "error" || patch.kind === "info") toasts.push(patch);
  };
  const progress = (stage: SubmissionProgress["stage"], message: string, transactionId?: string) => {
    // UI observers must never change the outcome or retry a submitted action.
    try { void Promise.resolve(options.onProgress?.({ stage, message, ...(transactionId && { transactionId }) })).catch(() => {}); } catch { /* feedback is best effort */ }
    if (stage !== "confirmed" && stage !== "pending") report({ kind: "pending", title: options.label, message, sticky: true,
      ...(transactionId && { transactionId, details: [`Transaction ${transactionId}`] }) });
  };
  const waitForReceipt = options.waitForReceipt ?? true;
  progress("queued", "Waiting for earlier actions on this account. You can keep browsing.");
  try {
    const result = await withAccountSubmission(ctx, async () => {
      progress("preparing", "Preparing your action…");
      await options.beforeSubmit?.();
      const hostedOperations = await prepareHostedContent(ctx, operations);
      // Hosting can take time, so revalidate after it. Ledger-only actions keep
      // the same operations and already passed a fresh check inside this lock.
      if (hostedOperations !== operations) await options.beforeSubmit?.();
      return ctx.client.submit({
        operations: hostedOperations,
        ...(options.signedTransport && { signedTransport: options.signedTransport }),
        signer: ctx.signer,
        ...(ctx.payment === "self-only" && { sponsor: null }),
        selfPayFallback: ctx.payment !== "sponsor-only",
        waitForReceipt,
        beforeBroadcast: async transaction => {
          await options.beforeBroadcast?.(transaction);
          progress("sending", "Sending to the network…", transaction.id);
        },
        onBroadcast: accepted => progress("confirming", "Sent. Waiting for network confirmation. You can keep browsing.", accepted.transaction.id),
      });
    });
    const details = [
      `Transaction ${result.transaction.id ?? "(unknown id)"}`,
      ...(result.block ? [`Confirmed in block ${result.block.blockNumber ?? result.block.blockId}`] : []),
      result.sponsored ? `Paid by sponsor ${result.sponsor ?? ""}`.trim() : "Paid from your own account",
      ...result.refusals.map((r) => `Sponsor ${r.endpoint} declined (${r.error.category})`),
    ];
    const reverted = Boolean(result.receipt.reverted);
    const confirmed = waitForReceipt && !!result.block;
    if (!reverted) progress(confirmed ? "confirmed" : "pending", confirmed ? "Confirmed on the network." : "Sent. Network confirmation is pending.", result.transaction.id);
    if (!options.quietProgress || reverted || confirmed) report({
      kind: reverted ? "error" : confirmed ? "success" : "info",
      title: reverted ? `${options.label}: rejected by the network` : confirmed ? (options.success ?? `${options.label}: confirmed`) : `${options.label}: sent`,
      message: reverted ? "The network rejected this action." : confirmed ? "Confirmed on the network." : "Network confirmation is pending. Do not submit this action again.",
      details: reverted ? [...details, ...(result.receipt.logs ?? [])] : details,
      transactionId: result.transaction.id,
      sticky: reverted || !confirmed,
    });
    if (reverted) throw new ActionError("The network rejected this action.", result);
    return result;
  } catch (error) {
    if (error instanceof SubmissionDeferredError) {
      if (id) toasts.dismiss(id);
      throw error;
    }
    if (error instanceof ActionError) throw error;
    if (error instanceof Error && error.name === "TransactionOutcomeUnknownError") {
      const message = "The action was submitted, but confirmation is still pending. Refresh its status before retrying; it may already have succeeded.";
      const transactionId = (error as { transaction?: TransactionJson }).transaction?.id;
      progress("pending", message, transactionId);
      if (!options.inlinePending) report({ kind: "info", title: `${options.label}: confirmation pending`, message: "Confirmation is taking longer. Do not submit this action again while its status is pending.", sticky: true,
        transactionId, details: transactionId ? [`Transaction ${transactionId}`] : undefined });
      throw new ActionError(message, error);
    }
    if (options.deferUnsentRetry && unsentRetryAt(error)) {
      if (id) toasts.dismiss(id);
      throw new SubmissionDeferredError(humanizeError(error));
    }
    presentUsageLimit(error, ctx, options.quietProgress);
    if (error instanceof Error && error.name === "TransactionRevertedError") {
      const logs = (error as { logs?: string[] }).logs ?? [];
      const message = humanizeError(new Error(logs.join("; ") || "The network rejected this action."));
      report({ kind: "error", title: `${options.label}: rejected by the network`, message, sticky: true, details: [errorMessage(error), ...logs] });
      throw new ActionError(message, error);
    }
    const message = humanizeError(error);
    report({ kind: "error", title: `${options.label}: failed`, message, sticky: true, details: [errorMessage(error)] });
    throw new ActionError(message, error);
  }
}
