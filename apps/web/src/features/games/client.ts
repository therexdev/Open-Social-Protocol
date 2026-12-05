import { Contract } from "koilib";
import { claimsAbi } from "@osp/proto";
import { AUDIENCE, decode, fromBase64url, gameLedgerJson, bytesEqual, contentHash, contentReference, contentReferenceUri, parseContentReferenceUri, utf8, validateClaim, gameRecord, GAME_DAY, type ClaimInput, type GameClaim, type GameCall, type GameChoice, type GameRecord, type Identity, type ProtocolClient, type TransactionJson } from "@osp/sdk";
import type { IndexerClient } from "../../api/indexer";
import type { KeyStore } from "../../api/keystore";
import { uploadStoredMedia } from "../../api/mediaStorage";
import { uploadPostText } from "../../api/postText";

import { submitAction, type SubmitContext } from "../../tx/submit";
import { checkActionConfirmation, unknownActionTransaction } from "../../tx/confirmation";
import { bytesOf, toBase64url } from "../../util/bytes";

export const CLAIM_MARKER = "osp:claim:v1";
export interface ClaimSnapshot { version: 1; question: string; options: ["Agree", "Disagree"]; claim: ClaimInput }
export interface LedgerClaim { post_id: string; author: string; content_hash: string; snapshot_ref: string; created_at: string; closes_at: string; confirms_at: string; expires_at: string; parent_id: string; resolver: string; agrees: number; disagrees: number; outcome: number; evidence_ref: string; resolved_at: string; history_count: string; voting_days: number; resolution_post: string; created_block: string; resolved_block: string }
export interface LedgerBallot { post_id: string; actor: string; option: number; first_option: number; first_at: string; updated_at: string; changes: number; updated_block: string }
export interface LedgerHistory { value: LedgerBallot; at: string; block: string }
interface LedgerPage { values: Array<{ claim: LedgerClaim; value?: LedgerBallot }>; next_cursor: string; now: string }
export interface PendingGameAction { account: string; chainId: string; claimId: string; transaction: TransactionJson }
const pendingKey = (account?: string, chainId?: string) => `osp.games.pending.v1:${chainId}:${account}`;
export function pendingGameAction(account?: string, chainId?: string): PendingGameAction | undefined {
  try { const p = JSON.parse(localStorage.getItem(pendingKey(account, chainId)) ?? "null") as PendingGameAction | null; return p && p.account === account && p.chainId === chainId && p.transaction?.id ? p : undefined; } catch { return; }
}
export function clearPendingGameAction(account: string, chainId: string) { if (pendingGameAction(account, chainId)) localStorage.removeItem(pendingKey(account, chainId)); }
export const claimPath = (id: string) => `/games/claims/${encodeURIComponent(id)}`;
export const claimShareUrl = (id: string) => new URL(`/post/${encodeURIComponent(id)}`, import.meta.env.VITE_OSP_PUBLIC_SITE_URL || window.location.origin).href;

export class ClaimsClient {
  private contract?: Contract;
  private opening?: Promise<Contract>;
  private snapshots = new Map<string, Promise<ClaimSnapshot>>();
  now = Date.now();
  lib = 0;
  constructor(readonly protocol: ProtocolClient) {}
  async ready(): Promise<Contract> {
    if (this.contract) return this.contract;
    if (!this.opening) this.opening = (async () => {
      const status = await this.protocol.reads.publications.get_claims_contract({});
      if (status?.version !== 1 || !status.address) throw Error("The Claims contract upgrade is not active on this network yet.");
      const contract = new Contract({ id: status.address, abi: claimsAbi as never, provider: this.protocol.provider });
      const response = (await contract.functions.get_status!({})).result;
      if (response?.version !== 1 || response.publications !== this.protocol.deployment.contracts.publications.address) throw Error("The Claims contract does not match this deployment.");
      this.contract = contract; return contract;
    })().catch(e => { this.opening = undefined; throw e; });
    return this.opening;
  }
  async head() {
    const head = await this.protocol.provider.getHeadInfo();
    this.lib = Number(head.last_irreversible_block); this.now = Math.max(this.now, Number(head.head_block_time));
    return head;
  }
  async read<T>(method: string, args: Record<string, unknown>): Promise<T> {
    const contract = await this.ready();
    const operation = (await contract.encodeOperation({ name: method, args })).call_contract!;
    const response = await this.protocol.provider.readContract(operation);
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
        if (value.version !== 1 || !value.claim || value.question !== value.claim.statement || value.options?.join("|") !== "Agree|Disagree") throw Error("Invalid claim snapshot.");
        return value;
      })();
      this.snapshots.set(reference, pending);
      if (this.snapshots.size > 300) this.snapshots.delete(this.snapshots.keys().next().value!);
      pending.catch(() => this.snapshots.delete(reference));
    }
    return pending;
  }
  async view(raw: LedgerClaim, ballot?: LedgerBallot): Promise<GameClaim> {
    let input: ClaimInput, textUnavailable = false;
    try {
      input = (await this.snapshot(raw.snapshot_ref)).claim;
      if (input.confirmsAt !== Number(raw.confirms_at) || input.votingDays !== raw.voting_days || (input.parentId ?? "").replace(/=+$/, "") !== (raw.parent_id ?? "").replace(/=+$/, "")) throw Error("Claim rules do not match the ledger.");
      // Validate the content against the original creation time, never today's date.
      validateClaim(input, Number(raw.closes_at) - raw.voting_days * GAME_DAY);
    } catch { textUnavailable = true; input = { statement: "Claim text is temporarily unavailable", argument: "Its on-chain choices and history remain available.", sourceName: "Source unavailable", sourceUrl: "https://opensocial.online", confirmsAt: Number(raw.confirms_at), votingDays: raw.voting_days as 7 | 30 | 90 }; }
    const resultConfirming = Number(raw.resolved_block) > this.lib;
    let resolution: GameClaim["resolution"];
    if (raw.outcome && !resultConfirming) {
      let evidence = { evidenceUrl: "", explanation: raw.outcome === 3 && !Number(raw.resolved_at) ? "The confirmation deadline expired." : "Evidence is temporarily unavailable." };
      if (raw.evidence_ref) {
        try {
          const ref = parseContentReferenceUri(raw.evidence_ref), load = this.protocol.contracts.contentLoader;
          if (ref && load) { const bytes = await load(ref); if (bytes.length === ref.size && bytesEqual(contentHash(bytes), ref.digest)) { const v = JSON.parse(new TextDecoder().decode(bytes)); if (v.version === 1 && ["yes", "no", "invalid"][raw.outcome - 1] === v.outcome && v.claimId.replace(/=+$/, "") === raw.post_id.replace(/=+$/, "")) evidence = { evidenceUrl: v.evidenceUrl, explanation: v.explanation }; } }
        } catch { /* The ledger outcome remains readable independently of content hosting. */ }
      }
      resolution = { outcome: (["yes", "no", "invalid"] as const)[raw.outcome - 1]!, ...evidence, resolver: raw.resolver, resolvedAt: Number(raw.resolved_at) || Number(raw.expires_at), automatic: raw.outcome === 3 && !Number(raw.resolved_at) };
    }
    return { ...input, id: raw.post_id, author: raw.author, resolver: raw.resolver, createdAt: Number(raw.created_at), closesAt: Number(raw.closes_at), confirmsAt: Number(raw.confirms_at), expiresAt: Number(raw.expires_at),
      parentId: raw.parent_id || undefined, agrees: raw.agrees, disagrees: raw.disagrees, viewerChoice: ballot ? ballot.option === 0 ? "agree" : "disagree" : undefined, resolution,
      textUnavailable, confirming: Number(raw.created_block) > this.lib, resultConfirming };
  }
  async get(id: string, viewer?: string) {
    await this.head();
    const result = await this.read<{ value?: LedgerClaim; answer?: LedgerBallot; now: string }>("get_claim", { post_id: id, ...(viewer && { viewer }) });
    if (!result.value) throw Error("This claim was not found on Koinos.");
    this.now = Number(result.now); return this.view(result.value, result.answer);
  }
  async list(options: { cursor?: string; viewer?: string; author?: string; parentId?: string } = {}) {
    await this.head();
    const page = await this.read<LedgerPage>("list_claims", { cursor: options.cursor ?? "0", limit: 12, ...(options.viewer && { viewer: options.viewer }), ...(options.author && { author: options.author }), ...(options.parentId && { parent_id: options.parentId }) });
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
    const result = await submitAction(free, operations, { label, waitForReceipt: true, quietProgress: true, beforeSubmit,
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
  const status = await checkActionConfirmation(ctx, pending.transaction);
  if (status !== "pending") clearPendingGameAction(pending.account, pending.chainId);
  return status;
}
export async function createGameClaim(deps: { game: ClaimsClient; indexer: IndexerClient; me: Identity; keys: KeyStore; input: ClaimInput; attemptId: Uint8Array }) {
  const { game, me, keys, indexer, attemptId } = deps;
  await game.ready(); await game.head();
  const input = validateClaim(deps.input, Math.max(Date.now(), game.now)), createdAt = Math.max(Date.now(), game.now), closesAt = createdAt + input.votingDays * GAME_DAY;
  const bytes = utf8(JSON.stringify({ version: 1, question: input.statement, options: ["Agree", "Disagree"], claim: input } satisfies ClaimSnapshot));
  if (bytes.length > 16384) throw Error("Shorten your claim argument.");
  const ctx: SubmitContext = { client: game.protocol, signer: me.signer, payment: "sponsor-only" };
  await uploadStoredMedia(ctx, me.account, bytes);
  const { buildPublishPlan } = await import("../composer/publish");
  const plan = await buildPublishPlan({ hostText: (text, encrypted) => uploadPostText(ctx, me.account, text, encrypted), chain: game.protocol, indexer, me, keys, text: `${input.statement}\n\n${input.argument}\n\nConfirmation: ${new Date(input.confirmsAt).toISOString()}\nSource: ${input.sourceName} — ${input.sourceUrl}`,
    externalRef: CLAIM_MARKER, audience: AUDIENCE.EVERYONE, attemptId,
    poll: { question: contentReferenceUri(contentReference(bytes)), options: ["0", "1"], closes_at: String(closesAt), forecast: { confirms_at: String(input.confirmsAt), expires_at: String(input.confirmsAt + 30 * GAME_DAY), voting_days: input.votingDays, ...(input.parentId && { parent_id: bytesOf(input.parentId) }) } },
  });
  const id = toBase64url(plan.postId);
  await submitGame(ctx, id, plan.operations, "Publishing your claim", async () => {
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
export async function resolveGameClaim(deps: { game: ClaimsClient; indexer: IndexerClient; me: Identity; keys: KeyStore; claim: GameClaim; outcome: "yes" | "no" | "invalid"; evidenceUrl: string; explanation: string }) {
  const { game, indexer, me, keys, claim, outcome, evidenceUrl, explanation } = deps;
  const { publicGameUrl } = await import("@osp/sdk");
  const url = publicGameUrl(evidenceUrl);
  if (explanation.trim().length < 10 || explanation.length > 4000) throw Error("Explain the result in 10–4000 characters.");
  const ctx: SubmitContext = { client: game.protocol, signer: me.signer, payment: "sponsor-only" };
  const bytes = utf8(JSON.stringify({ version: 1, claimId: claim.id, outcome, evidenceUrl: url, explanation: explanation.trim() }));
  await uploadStoredMedia(ctx, me.account, bytes);
  const { buildPublishPlan } = await import("../composer/publish");
  const plan = await buildPublishPlan({ hostText: (text, encrypted) => uploadPostText(ctx, me.account, text, encrypted), chain: game.protocol, indexer, me, keys, text: `Claim result: ${outcome === "yes" ? "True" : outcome === "no" ? "False" : "Invalid"}\n\n${claim.statement}\n\n${explanation.trim()}\n\nEvidence: ${url}`, externalRef: "osp:claim-result:v1", audience: AUDIENCE.EVERYONE, attemptId: crypto.getRandomValues(new Uint8Array(16)),
    forecastResolution: { post_id: bytesOf(claim.id), outcome: outcome === "yes" ? 1 : outcome === "no" ? 2 : 3, evidence_ref: contentReferenceUri(contentReference(bytes)) } });
  await submitGame(ctx, claim.id, plan.operations, "Confirming the claim result");
}
