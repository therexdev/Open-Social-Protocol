import { appPath } from "../../util/appPath";
import { Contract, Signer } from "koilib";
import { claimsAbi } from "@osp/proto";
import { musicOperationUnits, recomputeTransactionId, sponsoredRcLimit, verifySponsorResult } from "@osp/sdk";
import { AUDIENCE, assertReceiptKnown, assertNotReverted, decode, fromBase64url, gameLedgerJson, bytesEqual, contentHash, contentReference, contentReferenceUri, parseContentReferenceUri, utf8, validateClaim, validateLegacyClaim, claimSchedule, gameRecord, gameOutcome, GAME_DAY, type ClaimInput, type GameClaim, type GameCall, type GameChoice, type GameRecord, type Identity, type ProtocolClient, type TransactionJson } from "@osp/sdk";
import type { IndexerClient, PostView } from "../../api/indexer";
import type { KeyStore } from "../../api/keystore";
import { uploadStoredMedia } from "../../api/mediaStorage";
import { uploadPostText } from "../../api/postText";

import { submitAction, withAccountSubmission, type SubmitContext } from "../../tx/submit";
import { checkActionConfirmation, unknownActionTransaction } from "../../tx/confirmation";
import { bytesOf, toBase64url } from "../../util/bytes";

import { BrowserRpcProvider } from "../../api/rpcProvider";

export const CLAIM_MARKER = "osp:claim:v1";
export interface ClaimSnapshot { version: 1 | 2; question: string; options: ["Agree", "Disagree"]; claim: ClaimInput }
export interface LedgerClaim { post_id: string; author: string; content_hash: string; snapshot_ref: string; created_at: string; closes_at: string; confirms_at: string; expires_at: string; parent_id: string; resolver: string; agrees: number; disagrees: number; outcome: number; evidence_ref: string; resolved_at: string; history_count: string; voting_days: number; resolution_post: string; created_block: string; resolved_block: string; rules_version?: number; result_revision?: string; admin_corrected?: boolean }
export interface LedgerBallot { post_id: string; actor: string; option: number; first_option: number; first_at: string; updated_at: string; changes: number; updated_block: string }
export interface ResultSnapshot { outcome: number; actor: string; evidence_ref: string; resolved_at: string; block: string; resolution_post: string; revision: string; admin_correction: boolean }
export interface ResultChange { previous: ResultSnapshot; current: ResultSnapshot; explanation?: string }
export interface ResultAdminStatus { enabled: boolean; account?: string }
export const resultOutcomeCode = (claim: GameClaim, now: number) => { const outcome = gameOutcome(claim, now); return outcome ? ({ yes: 1, no: 2, invalid: 3, unconfirmed: 4 })[outcome] : 0; };
export interface LedgerHistory { value: LedgerBallot; at: string; block: string }
interface LedgerPage { values: Array<{ claim: LedgerClaim; value?: LedgerBallot }>; next_cursor: string; now: string }
export interface PendingGameAction { account: string; chainId: string; claimId: string; transaction: TransactionJson; previousTransactions?: TransactionJson[]; insufficientRc?: boolean }
const pendingKey = (account?: string, chainId?: string) => `osp.games.pending.v1:${chainId}:${account}`;
export function pendingGameAction(account?: string, chainId?: string): PendingGameAction | undefined {
  try { const p = JSON.parse(localStorage.getItem(pendingKey(account, chainId)) ?? "null") as PendingGameAction | null; return p && p.account === account && p.chainId === chainId && p.transaction?.id ? p : undefined; } catch { return; }
}
export function clearPendingGameAction(account: string, chainId: string, expectedId?: string) {
  const pending = pendingGameAction(account, chainId);
  if (pending && (!expectedId || pending.transaction.id === expectedId)) localStorage.removeItem(pendingKey(account, chainId));
}
/** Align the 30-day cap with the node's execution clock, including mempool validation. */
export function predictionTiming(confirmsAt: number, chainTime: number, browserTime = Date.now()) {
  if (!Number.isSafeInteger(chainTime) || chainTime < 1 || browserTime - chainTime > 180000 || chainTime - browserTime > 60000)
    throw Error("The network clock is not current. Wait for the next block and try again.");
  claimSchedule(confirmsAt, Math.max(chainTime, browserTime));
  return claimSchedule(confirmsAt, Math.min(chainTime, browserTime));
}
export const claimPath = (id: string) => `/games/claims/${encodeURIComponent(id)}`;
export const claimShareUrl = (id: string) => new URL(`post/${encodeURIComponent(id)}`, (import.meta.env.VITE_OSP_PUBLIC_SITE_URL || `${window.location.origin}${appPath()}`).replace(/\/+$/, "") + "/").href;

export class ClaimsClient {
  private contract?: Contract;
  rulesVersion = 0;
  adminVersion = 0;
  private opening?: Promise<Contract>;
  private discovering?: Promise<Contract>;
  private readingHead?: ReturnType<ProtocolClient["provider"]["getHeadInfo"]>;
  private feedReads = new Map<string, Promise<GameClaim>>();
  private feedCache = new Map<string, { claim: GameClaim; at: number }>();
  private snapshots = new Map<string, Promise<ClaimSnapshot>>();
  now = Date.now();
  lib = 0;
  constructor(readonly protocol: ProtocolClient) {}
  private candidate(): Promise<Contract> {
    if (!this.discovering) this.discovering = this.protocol.reads.publications.get_claims_contract({}).then(status => {
      if (status?.version !== 1 || !status.address) throw Error("The Claims contract upgrade is not active on this network yet.");
      if (this.protocol.provider instanceof BrowserRpcProvider)
        this.protocol.provider.prioritizeContentReads(status.address, ["get_status", "get_claim", "list_claims", "list_calls"].map(name => (claimsAbi.methods as Record<string, { entry_point: number }>)[name]!.entry_point));
      return new Contract({ id: status.address, abi: claimsAbi as never, provider: this.protocol.provider });
    }).catch(error => { this.discovering = undefined; throw error; });
    return this.discovering;
  }
  async ready(): Promise<Contract> {
    if (this.contract) return this.contract;
    if (!this.opening) this.opening = (async () => {
      const contract = await this.candidate();
      const response = (await contract.functions.get_status!({})).result;
      if (!response || ![1, 2].includes(response.version) || response.publications !== this.protocol.deployment.contracts.publications.address) throw Error("The Claims contract does not match this deployment.");
      this.rulesVersion = response.version; this.adminVersion = Number(response.admin_version ?? 0); this.contract = contract; return contract;
    })().catch(error => { this.opening = undefined; this.discovering = undefined; throw error; });
    return this.opening;
  }
  head() {
    if (this.readingHead) return this.readingHead;
    const pending = this.protocol.provider.getHeadInfo().then(head => {
      this.lib = Number(head.last_irreversible_block); this.now = Math.max(this.now, Number(head.head_block_time)); return head;
    });
    this.readingHead = pending;
    const clear = () => { if (this.readingHead === pending) this.readingHead = undefined; };
    void pending.then(clear, clear); return pending;
  }
  async read<T>(method: string, args: Record<string, unknown>): Promise<T> {
    const contract = await this.candidate();
    const operation = (await contract.encodeOperation({ name: method, args })).call_contract!;
    // Read the record alongside deployment verification, but use neither until
    // the configured Publications contract and Claims status both match.
    const [, response] = await Promise.all([this.ready(), this.protocol.provider.readContract(operation)]);
    if (!response || response.result !== undefined && typeof response.result !== "string") throw Error("The claim could not be read from Koinos.");
    const type = contract.abi!.methods![method]!.return!;
    return gameLedgerJson(decode(type, fromBase64url(response.result ?? ""))) as T;
  }
  async snapshot(reference: string): Promise<ClaimSnapshot> {
    let pending = this.snapshots.get(reference);
    if (!pending) {
      pending = (async () => {
        const ref = parseContentReferenceUri(reference), loader = this.protocol.contracts.contentLoader;
        if (!ref || !loader) throw Error("Claim content hosting is unavailable.");
        const bytes = await loader(ref);
        if (bytes.length !== ref.size || !bytesEqual(contentHash(bytes), ref.digest)) throw Error("The claim text does not match its on-chain fingerprint.");
        const value = JSON.parse(new TextDecoder().decode(bytes)) as ClaimSnapshot;
        if (![1, 2].includes(value.version) || !value.claim || value.question !== value.claim.statement || value.options?.join("|") !== "Agree|Disagree") throw Error("Invalid claim snapshot.");
        return value;
      })();
      this.snapshots.set(reference, pending);
      if (this.snapshots.size > 300) this.snapshots.delete(this.snapshots.keys().next().value!);
      pending.catch(() => this.snapshots.delete(reference));
    }
    return pending;
  }
  async view(raw: LedgerClaim, ballot?: LedgerBallot, details = true): Promise<GameClaim> {
    let input: ClaimInput, textUnavailable = false;
    try {
      const snapshot = await this.snapshot(raw.snapshot_ref);
      input = snapshot.claim;
      if (input.confirmsAt !== Number(raw.confirms_at) || (input.parentId ?? "").replace(/=+$/, "") !== (raw.parent_id ?? "").replace(/=+$/, "")) throw Error("Claim rules do not match the ledger.");
      if (raw.rules_version === 2) {
        if (snapshot.version !== 2) throw Error("Claim snapshot version does not match its rules.");
        validateClaim(input, Number(raw.created_at));
      } else {
        if (input.votingDays !== raw.voting_days || snapshot.version !== 1) throw Error("Legacy voting rules do not match.");
        validateLegacyClaim(input, Number(raw.closes_at) - raw.voting_days * GAME_DAY);
      }
    } catch { textUnavailable = true; input = { statement: "Claim text is temporarily unavailable", confirmsAt: Number(raw.confirms_at) }; }
    const resultConfirming = Number(raw.resolved_block) > this.lib;
    let resolution: GameClaim["resolution"];
    if (raw.outcome && !resultConfirming) {
      let evidence = { evidenceUrl: "", explanation: (raw.outcome === 3 || raw.outcome === 4) && !Number(raw.resolved_at) ? "The owner did not confirm before the deadline." : "Evidence is temporarily unavailable." };
      if (!details) evidence = { evidenceUrl: "", explanation: "" };
      else if (raw.admin_corrected) evidence = { evidenceUrl: "", explanation: await this.resultExplanation(raw.evidence_ref, raw.post_id, ["", "yes", "no", "invalid", "unconfirmed"][raw.outcome]!, true) };
      else if (raw.evidence_ref) {
        try {
          const ref = parseContentReferenceUri(raw.evidence_ref), load = this.protocol.contracts.contentLoader;
          if (ref && load) { const bytes = await load(ref); if (bytes.length === ref.size && bytesEqual(contentHash(bytes), ref.digest)) { const v = JSON.parse(new TextDecoder().decode(bytes)); if ([1, 2].includes(v.version) && ["yes", "no", "invalid", "unconfirmed"][raw.outcome - 1] === v.outcome && v.claimId.replace(/=+$/, "") === raw.post_id.replace(/=+$/, "")) evidence = { evidenceUrl: typeof v.evidenceUrl === "string" ? v.evidenceUrl : "", explanation: typeof v.explanation === "string" ? v.explanation : "" }; } }
        } catch { /* The ledger outcome remains readable independently of content hosting. */ }
      }
      resolution = { outcome: (["yes", "no", "invalid", "unconfirmed"] as const)[raw.outcome - 1]!, ...evidence, resolver: raw.resolver, resolvedAt: Number(raw.resolved_at) || Number(raw.expires_at), adminCorrection: !!raw.admin_corrected, automatic: (raw.outcome === 3 || raw.outcome === 4) && !Number(raw.resolved_at) };
    }
    return { ...input, rulesVersion: raw.rules_version || 1, id: raw.post_id, contentHash: raw.content_hash, author: raw.author, resolver: raw.resolver, createdAt: Number(raw.created_at), closesAt: Number(raw.closes_at), confirmsAt: Number(raw.confirms_at), expiresAt: Number(raw.expires_at),
      resultRevision: raw.result_revision || "0", parentId: raw.parent_id || undefined, agrees: raw.agrees, disagrees: raw.disagrees, viewerChoice: ballot ? ballot.option === 0 ? "agree" : "disagree" : undefined, resolution,
      textUnavailable, confirming: Number(raw.created_block) > this.lib, resultConfirming };
  }
  async adminStatus(): Promise<ResultAdminStatus> {
    await this.ready();
    const [status, relay] = await Promise.all([this.read<{ admin_version?: number; result_admin?: string }>("get_status", {}), this.protocol.reads.publications.get_claims_contract({})]);
    this.adminVersion = Number(status.admin_version ?? 0);
    const enabled = this.adminVersion >= 1 && Number(relay?.admin_version ?? 0) >= 1 && !!status.result_admin;
    return { enabled, account: status.result_admin || undefined };
  }
  async resultExplanation(reference: string, id: string, outcome: string, admin: boolean): Promise<string> {
    try {
      const ref = parseContentReferenceUri(reference), load = this.protocol.contracts.contentLoader;
      if (!ref || !load) throw Error("No content loader");
      const bytes = await load(ref);
      if (bytes.length !== ref.size || !bytesEqual(contentHash(bytes), ref.digest)) throw Error("Fingerprint mismatch");
      const v = JSON.parse(new TextDecoder().decode(bytes));
      if (v.claimId?.replace(/=+$/, "") !== id.replace(/=+$/, "") || v.outcome !== outcome) throw Error("Result reference mismatch");
      if (admin) {
        if (v.version !== 3 || v.adminCorrection !== true || typeof v.reason !== "string" || v.reason.trim().length < 10 || v.reason.length > 2000) throw Error("Invalid public reason");
        return v.reason;
      }
      if (![1, 2].includes(v.version) || typeof v.explanation !== "string") throw Error("Invalid confirmation");
      return v.explanation;
    } catch { return admin ? "The public correction reason is temporarily unavailable." : "Confirmation details are temporarily unavailable."; }
  }
  async resultHistory(id: string, cursor = "0") {
    await this.ready();
    if (!this.adminVersion) return { values: [] as ResultChange[], next_cursor: "0", now: String(this.now) };
    const page = await this.read<{ values: ResultChange[]; next_cursor: string; now: string }>("get_result_history", { post_id: id, cursor, limit: 10 });
    await Promise.all(page.values.map(async entry => {
      if (entry.current.admin_correction) entry.explanation = await this.resultExplanation(entry.current.evidence_ref, id, ["", "yes", "no", "invalid", "unconfirmed"][entry.current.outcome]!, true);
    }));
    return page;
  }
  async get(id: string, viewer?: string, details = true) {
    const [, result] = await Promise.all([this.head(), this.read<{ value?: LedgerClaim; answer?: LedgerBallot; now: string }>("get_claim", { post_id: id, ...(viewer && { viewer }) })]);
    if (!result.value) throw Error("This claim was not found on Koinos.");
    this.now = Number(result.now); return this.view(result.value, result.answer, details);
  }
  private feedKey(post: PostView, viewer?: string) {
    return JSON.stringify([post.postId, post.contentHash, post.versionNumber, post.author, post.state, post.audience, post.collectionId, viewer]);
  }
  peekFeed(post: PostView, viewer?: string) {
    const entry = this.feedCache.get(this.feedKey(post, viewer));
    return entry && Date.now() - entry.at < 30_000 ? entry.claim : undefined;
  }
  feed(post: PostView, viewer?: string, force = false): Promise<GameClaim> {
    const key = this.feedKey(post, viewer), current = this.feedReads.get(key), cached = this.feedCache.get(key);
    if (current) return force ? current.then(() => this.feed(post, viewer, true), () => this.feed(post, viewer, true)) : current;
    if (!force && cached && Date.now() - cached.at < 2000) return Promise.resolve(cached.claim);
    try { if (post.poll && parseContentReferenceUri(post.poll.definition.question)) void this.snapshot(post.poll.definition.question).catch(() => {}); } catch { /* Ledger reference remains authoritative. */ }
    const pending = Promise.all([this.get(post.postId, viewer, false), this.protocol.contracts.get("publications").functions.get_post!({ post_id: post.postId })]).then(([claim, response]) => {
      const record = response.result?.value;
      const same = (a: string | undefined, b: string) => typeof a === "string" && a.replace(/=+$/, "") === b.replace(/=+$/, "");
      if (!record || (record.state ?? 0) !== 0 || (record.audience ?? 0) !== AUDIENCE.EVERYONE || record.collection_id || record.author !== claim.author || record.author !== post.author || record.version_count !== post.versionNumber || !same(record.latest_version, post.contentHash) || !same(claim.contentHash, post.contentHash) || !same(claim.id, post.postId))
        throw Error("This claim is unavailable or its publication has changed. Refresh the feed.");
      if (!claim.textUnavailable) {
        this.feedCache.delete(key); this.feedCache.set(key, { claim, at: Date.now() });
        if (this.feedCache.size > 100) this.feedCache.delete(this.feedCache.keys().next().value!);
      } else this.feedCache.delete(key);
      return claim;
    });
    this.feedReads.set(key, pending);
    void pending.then(() => this.feedReads.delete(key), () => { this.feedReads.delete(key); this.feedCache.delete(key); });
    return pending;
  }
  async list(options: { cursor?: string; viewer?: string; author?: string; parentId?: string } = {}) {
    const [, page] = await Promise.all([this.head(), this.read<LedgerPage>("list_claims", { cursor: options.cursor ?? "0", limit: 12, ...(options.viewer && { viewer: options.viewer }), ...(options.author && { author: options.author }), ...(options.parentId && { parent_id: options.parentId }) })]);
    this.now = Number(page.now);
    const items: GameClaim[] = [];
    for (let i = 0; i < page.values.length; i += 3) items.push(...await Promise.all(page.values.slice(i, i + 3).map(v => this.view(v.claim, v.value))));
    return { items, nextCursor: page.next_cursor !== "0" ? page.next_cursor : null, now: this.now };
  }
  async calls(account: string, cursor = "0") {
    await this.head(); const page = await this.read<LedgerPage>("list_calls", { account, cursor, limit: 30 });
    const items = await Promise.all(page.values.map(v => this.view(v.claim, v.value)));
    return { items, nextCursor: page.next_cursor !== "0" ? page.next_cursor : null, ballots: page.values.map(v => v.value!).filter(Boolean), now: Number(page.now) };
  }
  async history(id: string, cursor = "0") { return this.read<{ values: LedgerHistory[]; next_cursor: string; now: string }>("get_history", { post_id: id, cursor, limit: 20 }); }
  async records(account: string, signal?: AbortSignal): Promise<{ record: GameRecord; claims: GameClaim[] }> {
    const all = new Map<string, GameClaim>(), ballots = new Map<string, GameCall>();
    const remember = (b: LedgerBallot) => ballots.set(`${b.post_id}:${b.actor}`, { claimId: b.post_id, account: b.actor, choice: b.option === 0 ? "agree" : "disagree", createdAt: Number(b.first_at), updatedAt: Number(b.updated_at), changes: b.changes });
    let cursor: string | null = "0";
    while (cursor !== null) { signal?.throwIfAborted(); const page = await this.calls(account, cursor); page.items.forEach(c => all.set(c.id, c)); page.ballots.forEach(remember); cursor = page.nextCursor; }
    const own = [...all.values()];
    for (const claim of own) {
      signal?.throwIfAborted();
      if (claim.parentId && !all.has(claim.parentId)) { const parent = await this.get(claim.parentId); all.set(parent.id, parent); }
      if (claim.author === account) { let related: string | null = "0"; while (related !== null) { signal?.throwIfAborted(); const p = await this.list({ parentId: claim.id, cursor: related }); p.items.forEach(c => all.set(c.id, c)); related = p.nextCursor; } }
      let after = "0";
      do { signal?.throwIfAborted(); const page = await this.read<{ values: LedgerBallot[]; next_cursor: string }>("list_participants", { post_id: claim.id, cursor: after, limit: 30 }); page.values.forEach(remember); after = page.next_cursor; } while (after !== "0");
    }
    return { record: gameRecord(account, [...all.values()], [...ballots.values()], this.now), claims: own };
  }
}

export async function submitGame(ctx: SubmitContext, claimId: string, operations: Parameters<typeof submitAction>[1], label: string, beforeSubmit?: () => Promise<void>) {
  const account = ctx.signer.getAddress(), free = { ...ctx, payment: "sponsor-only" as const };
  if (pendingGameAction(account, ctx.client.chainId)) throw Error("A previous game action is still confirming. Check its status before sending another.");
  try {
    const result = await submitAction(free, operations, { label, waitForReceipt: true, quietProgress: true, inlinePending: true, beforeSubmit,
      beforeBroadcast: async transaction => { localStorage.setItem(pendingKey(account, ctx.client.chainId), JSON.stringify({ account, chainId: ctx.client.chainId, claimId, transaction })); },
    });
    if (!result.receipt) throw Object.assign(new Error("Your game action is awaiting confirmation. Check its status before trying again."), { name: "TransactionOutcomeUnknownError", transaction: result.transaction });
    clearPendingGameAction(account, ctx.client.chainId); return result;
  } catch (error) {
    const transaction = unknownActionTransaction(error);
    if (transaction) localStorage.setItem(pendingKey(account, ctx.client.chainId), JSON.stringify({ account, chainId: ctx.client.chainId, claimId, transaction }));
    else clearPendingGameAction(account, ctx.client.chainId);
    throw error;
  }
}
export async function checkPendingGame(ctx: SubmitContext) {
  const pending = pendingGameAction(ctx.signer.getAddress(), ctx.client.chainId);
  if (!pending) return "confirmed";
  for (const transaction of [pending.transaction, ...(pending.previousTransactions ?? [])]) {
    const status = await checkActionConfirmation(ctx, transaction);
    if (status !== "pending") {
      clearPendingGameAction(pending.account, pending.chainId, pending.transaction.id);
      return status;
    }
  }
  return "pending";
}
function isInsufficientRc(error: unknown): boolean {
  try {
    const value = error instanceof Error ? JSON.parse(error.message) : error;
    return value?.code === 104 && value?.error === "insufficient rc" &&
      Array.isArray(value.logs) && value.logs.includes("transaction reverted: insufficient rc");
  } catch { return false; }
}
async function validateSavedGame(ctx: SubmitContext, pending: PendingGameAction) {
  const tx = pending.transaction;
  if (pending.account !== ctx.signer.getAddress() || pending.chainId !== ctx.client.chainId ||
      tx.header?.chain_id !== ctx.client.chainId || (tx.header.payee || tx.header.payer) !== pending.account ||
      tx.id !== await recomputeTransactionId(tx))
    throw Error("The saved transaction does not match this account and network.");
  const signers = await Signer.recoverAddresses(tx);
  if (!tx.header.payer || !signers.includes(tx.header.payer) || !signers.includes(pending.account))
    throw Error("The saved transaction is missing the sponsor signature. Keep checking its status; a replacement cannot be sent safely yet.");
}
/** Retry the exact already signed transaction. No new nonce, signature, sponsor request or claim. */
export async function retryPendingGame(ctx: SubmitContext) {
  const pending = pendingGameAction(ctx.signer.getAddress(), ctx.client.chainId);
  if (!pending) return "confirmed";
  const status = await checkPendingGame(ctx);
  if (status !== "pending") return status;
  const tx = pending.transaction;
  await validateSavedGame(ctx, pending);
  // A status check may have completed while signatures were being verified.
  if (pendingGameAction(pending.account, pending.chainId)?.transaction.id !== tx.id) return "pending";
  let result;
  try { result = await ctx.client.provider.sendTransaction(structuredClone(tx), true); }
  catch (error) {
    if (isInsufficientRc(error) && pendingGameAction(pending.account, pending.chainId)?.transaction.id === tx.id) {
      localStorage.setItem(pendingKey(pending.account, pending.chainId), JSON.stringify({ ...pending, insufficientRc: true }));
      throw Error("The saved transaction's Mana limit is too low. After the sponsor limit is updated, choose Retry with higher allowance.");
    }
    throw error;
  }
  if (result.transaction.id !== tx.id) throw Error("The network returned a different transaction ID. The original action is retained.");
  assertReceiptKnown(tx, result.receipt); assertNotReverted(tx, result.receipt);
  return checkPendingGame(ctx);
}

/** Explicit recovery after an RC rejection. Same nonce and operations: at most one version can execute. */
export function retryGameWithHigherAllowance(ctx: SubmitContext) {
  return withAccountSubmission(ctx, async () => {
    const pending = pendingGameAction(ctx.signer.getAddress(), ctx.client.chainId);
    if (!pending) return "confirmed";
    const status = await checkPendingGame(ctx);
    if (status !== "pending") return status;
    if (!pending.insufficientRc) throw Error("Check the original transaction's rejection before requesting a higher allowance.");
    await validateSavedGame(ctx, pending);
    const old = pending.transaction, header = old.header!;
    // Refresh signed discovery, but only use the original payer. No fallback or self-payment.
    let selected: { sponsor: typeof ctx.client.sponsors.sponsors[number]; limit: string } | undefined;
    for (const sponsor of ctx.client.sponsors.sponsors) {
      const policy = await sponsor.discover(true);
      if (policy.sponsor !== header.payer || policy.network.chainId !== ctx.client.chainId) continue;
      const limit = sponsoredRcLimit(policy, musicOperationUnits(ctx.client.contracts, old.operations ?? []));
      if (limit && BigInt(limit) > BigInt(header.rc_limit!)) { selected = { sponsor, limit }; break; }
    }
    if (!selected) throw Error("The sponsor's Mana limit has not increased yet. Apply the server update, then try again.");
    const nextNonce = await ctx.client.provider.getNextNonce(pending.account);
    if (!bytesEqual(fromBase64url(nextNonce), fromBase64url(header.nonce!)))
      throw Error("Your account has advanced past this transaction. Keep checking its status; no replacement was sent.");
    const replacement = await ctx.client.prepare(structuredClone(old.operations!), {
      payer: header.payer!, payee: pending.account, nonce: header.nonce!, rcLimit: selected.limit,
    });
    const signed = await ctx.client.sign(replacement, ctx.signer);
    if (pendingGameAction(pending.account, pending.chainId)?.transaction.id !== old.id) return "pending";
    const updated: PendingGameAction = { ...pending, transaction: signed, insufficientRc: false,
      previousTransactions: [...(pending.previousTransactions ?? []), old] };
    // Save before any possible broadcast. Preserve all IDs through lost or unverifiable responses.
    const save = () => localStorage.setItem(pendingKey(pending.account, pending.chainId), JSON.stringify(updated));
    save();
    const result = await selected.sponsor.sponsor(signed);
    await verifySponsorResult(signed, result, selected.sponsor.endpoint);
    updated.transaction = result.transaction;
    if (pendingGameAction(pending.account, pending.chainId)?.transaction.id === signed.id) save();
    assertReceiptKnown(result.transaction, result.receipt);
    assertNotReverted(result.transaction, result.receipt);
    return checkPendingGame(ctx);
  });
}

export async function createGameClaim(deps: { game: ClaimsClient; indexer: IndexerClient; me: Identity; keys: KeyStore; input: ClaimInput; attemptId: Uint8Array }) {
  const { game, me, keys, indexer, attemptId } = deps;
  await game.ready();
  if (game.rulesVersion !== 2) throw Error("The prediction contract update is not installed yet. Existing claims remain available.");
  const head = await game.head(), chainTime = Number(head.head_block_time), browserTime = Date.now();
  const createdAt = Math.max(browserTime, chainTime), input = validateClaim(deps.input, createdAt), { closesAt, expiresAt } = predictionTiming(input.confirmsAt, chainTime, browserTime);
  const bytes = utf8(JSON.stringify({ version: 2, question: input.statement, options: ["Agree", "Disagree"], claim: input } satisfies ClaimSnapshot));
  if (bytes.length > 16384) throw Error("Shorten your prediction.");
  const ctx: SubmitContext = { client: game.protocol, signer: me.signer, payment: "sponsor-only" };
  await uploadStoredMedia(ctx, me.account, bytes);
  const { buildPublishPlan } = await import("../composer/publish");
  const plan = await buildPublishPlan({ hostText: (text, encrypted) => uploadPostText(ctx, me.account, text, encrypted), chain: game.protocol, indexer, me, keys, text: `${input.statement}\n\nConfirmation: ${new Date(input.confirmsAt).toISOString()}`,
    externalRef: CLAIM_MARKER, audience: AUDIENCE.EVERYONE, attemptId,
    poll: { question: contentReferenceUri(contentReference(bytes)), options: ["0", "1"], closes_at: String(closesAt), forecast: { confirms_at: String(input.confirmsAt), expires_at: String(expiresAt), voting_days: 0, rules_version: 2, ...(input.parentId && { parent_id: bytesOf(input.parentId) }) } },
  });
  const id = toBase64url(plan.postId);
  await submitGame(ctx, id, plan.operations, "Publishing your claim", async () => {
    claimSchedule(input.confirmsAt, Math.max(Date.now(), game.now));
    if (Date.now() > createdAt + 240000) throw Error("The publication waited too long. Review your claim and try again.");
    const state = await game.protocol.reads.publications.get_author_state({ author: me.account });
    if ((state?.value?.next_sequence ?? "1") !== plan.sequence) throw Error("Another post was saved while preparing this claim. Try again.");
  });
  return id;
}
export async function answerGameClaim(game: ClaimsClient, ctx: SubmitContext, claim: GameClaim, choice: GameChoice, actor = ctx.signer.getAddress()) {
  const operation = await game.protocol.ops.publications.answer_poll({ actor, post_id: bytesOf(claim.id), option: choice === "agree" ? 0 : 1 });
  await submitGame(ctx, claim.id, [operation], "Recording your prediction", async () => { const latest = await game.get(claim.id, actor); if (latest.closesAt <= game.now || latest.resolution) throw Error("Voting has closed for this claim."); });
}
export async function resolveGameClaim(deps: { game: ClaimsClient; indexer: IndexerClient; me: Identity; keys: KeyStore; claim: GameClaim; outcome: "yes" | "no" }) {
  const { game, indexer, me, keys, claim, outcome } = deps;
  await game.head();
  const latest = await game.get(claim.id, me.account);
  const owner = latest.rulesVersion === 2 ? latest.author : latest.resolver;
  if (me.account !== owner) throw Error("Only the claim owner can confirm the result.");
  if (game.now < latest.confirmsAt || game.now >= latest.expiresAt || latest.resolution || latest.resultConfirming) throw Error("This claim is not awaiting your confirmation.");
  if (outcome !== "yes" && outcome !== "no") throw Error("Choose whether you were right or wrong.");
  const ctx: SubmitContext = { client: game.protocol, signer: me.signer, payment: "sponsor-only" };
  const explanation = outcome === "yes" ? "The owner confirmed they were right." : "The owner confirmed they were wrong.";
  const bytes = utf8(JSON.stringify({ version: 2, claimId: claim.id, outcome, explanation }));
  await uploadStoredMedia(ctx, me.account, bytes);
  const { buildPublishPlan } = await import("../composer/publish");
  const plan = await buildPublishPlan({ hostText: (text, encrypted) => uploadPostText(ctx, me.account, text, encrypted), chain: game.protocol, indexer, me, keys, text: `Prediction result: ${outcome === "yes" ? "I was right" : "I was wrong"}\n\n${claim.statement}`, externalRef: "osp:claim-result:v1", audience: AUDIENCE.EVERYONE, attemptId: crypto.getRandomValues(new Uint8Array(16)),
    forecastResolution: { post_id: bytesOf(claim.id), outcome: outcome === "yes" ? 1 : 2, evidence_ref: contentReferenceUri(contentReference(bytes)) } });
  await submitGame(ctx, claim.id, plan.operations, "Confirming your prediction result");
}

/** Admin signs as their normal Open Social identity; the upgrade key never enters the browser. */
export async function correctGameClaim(deps: { game: ClaimsClient; indexer: IndexerClient; me: Identity; keys: KeyStore; claim: GameClaim; outcome: "yes" | "no" | "unconfirmed"; reason: string }) {
  const { game, indexer, me, keys, claim, outcome } = deps, reason = deps.reason.trim();
  if (reason.length < 10 || reason.length > 2000) throw Error("Give a public reason between 10 and 2,000 characters.");
  if (!["yes", "no", "unconfirmed"].includes(outcome)) throw Error("Choose Right, Wrong or Unconfirmed.");
  const revision = claim.resultRevision ?? "0", expected = resultOutcomeCode(claim, game.now);
  const guard = async () => {
    const status = await game.adminStatus();
    if (!status.enabled || status.account !== me.account) throw Error("Only the configured result admin can make a correction.");
    const latest = await game.get(claim.id, me.account);
    if (game.now < latest.confirmsAt || latest.resultConfirming) throw Error("Wait for the confirmation date and any pending result.");
    if ((latest.resultRevision ?? "0") !== revision || resultOutcomeCode(latest, game.now) !== expected) throw Error("The result changed. Refresh this claim before correcting it.");
    if (expected === ({yes:1,no:2,unconfirmed:4})[outcome]) throw Error("That result is already selected.");
  };
  await guard();
  const ctx: SubmitContext = { client: game.protocol, signer: me.signer, payment: "sponsor-only" };
  const bytes = utf8(JSON.stringify({version:3, claimId:claim.id, outcome, adminCorrection:true, reason, admin:me.account, previousOutcome:expected, previousRevision:revision}));
  await uploadStoredMedia(ctx, me.account, bytes);
  const { buildPublishPlan } = await import("../composer/publish");
  const label = outcome === "yes" ? "Right" : outcome === "no" ? "Wrong" : "Unconfirmed";
  const plan = await buildPublishPlan({ hostText: (text, encrypted) => uploadPostText(ctx, me.account, text, encrypted), chain: game.protocol, indexer, me, keys,
    text: `Admin correction: ${label}\n\n${claim.statement}\n\nReason: ${reason}`, externalRef:"osp:claim-correction:v1", audience:AUDIENCE.EVERYONE, attemptId:crypto.getRandomValues(new Uint8Array(16)),
    forecastResolution:{post_id:bytesOf(claim.id),outcome:({yes:1,no:2,unconfirmed:4})[outcome],evidence_ref:contentReferenceUri(contentReference(bytes)),admin_correction:true,expected_revision:revision,expected_outcome:expected} });
  await submitGame(ctx, claim.id, plan.operations, "Publishing the admin correction", guard);
}
