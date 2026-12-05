/** Claims game v2. Claims, calls and outcomes are recorded on Koinos. */
import { toBase64url } from "./encoding.js";
/** RPC view conversion retains zero choices, counts and terminal cursors. */
export function gameLedgerJson(value: unknown): any {
  if (value instanceof Uint8Array) return toBase64url(value);
  if (Array.isArray(value)) return value.map(gameLedgerJson);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, gameLedgerJson(item)]));
  return value;
}
export const GAME_DAY = 86_400_000;
export const GAME_WINDOWS = [7, 30, 90] as const;
export type GameChoice = "agree" | "disagree";
export type GameOutcome = "yes" | "no" | "invalid" | "unconfirmed";
export interface ClaimInput {
  statement: string;
  /** Legacy snapshot fields; new predictions require only statement and confirmsAt. */
  argument?: string;
  sourceUrl?: string;
  sourceName?: string;
  confirmsAt: number;
  votingDays?: number;
  parentId?: string;
}
export interface ClaimResolution { outcome: GameOutcome; evidenceUrl: string; explanation: string; resolvedAt: number; resolver: string; automatic?: boolean; adminCorrection?: boolean }
export interface GameClaim extends ClaimInput {
  contentHash?: string;
  rulesVersion?: number;
  textUnavailable?: boolean;
  confirming?: boolean;
  resultConfirming?: boolean;
  resultRevision?: string;
  resolver: string;
  id: string;
  author: string;
  createdAt: number;
  closesAt: number;
  expiresAt: number;
  agrees: number;
  disagrees: number;
  viewerChoice?: GameChoice;
  resolution?: ClaimResolution;
}
export interface GameCall { claimId: string; account: string; choice: GameChoice; createdAt: number; updatedAt: number; changes: number }
export interface GameReceipt { id: string; account: string; choice?: GameChoice; action: string; createdAt: number; signature: string; statement: string }
export interface GamePage { items: GameClaim[]; nextCursor: string | null; now: number }
export interface RivalRecord { account: string; wins: number; losses: number; bothRight: number; bothWrong: number; pending: number; invalid: number; unconfirmed: number; rounds: Array<{ claimId: string; otherClaimId?: string; result: string }> }
export interface GameRecord {
  account: string;
  calls: { right: number; wrong: number; pending: number; invalid: number; unconfirmed: number };
  authored: { right: number; wrong: number; pending: number; invalid: number; unconfirmed: number };
  rivals: RivalRecord[];
}
export function gameStatus(claim: GameClaim, now = Date.now()): "open" | "locked" | "awaiting" | "resolved" | "invalid" | "unconfirmed" {
  if (claim.resolution) return claim.resolution.outcome === "invalid" || claim.resolution.outcome === "unconfirmed" ? claim.resolution.outcome : "resolved";
  if (claim.resultConfirming) return "awaiting";
  if (now >= claim.expiresAt) return claim.rulesVersion === 2 ? "unconfirmed" : "invalid";
  if (now >= claim.confirmsAt) return "awaiting";
  return now >= claim.closesAt ? "locked" : "open";
}
export function gameOutcome(claim: GameClaim, now = Date.now()): GameOutcome | undefined {
  if (claim.resultConfirming) return undefined;
  return claim.resolution?.outcome ?? (now >= claim.expiresAt ? claim.rulesVersion === 2 ? "unconfirmed" : "invalid" : undefined);
}
export function callResult(claim: GameClaim, choice: GameChoice, now = Date.now()): "right" | "wrong" | "pending" | "invalid" | "unconfirmed" {
  const outcome = gameOutcome(claim, now);
  if (!outcome) return "pending";
  if (outcome === "invalid" || outcome === "unconfirmed") return outcome;
  return (choice === "agree") === (outcome === "yes") ? "right" : "wrong";
}
export function publicGameUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 2000) throw Error("Add a public HTTPS source URL.");
  let url: URL;
  try { url = new URL(value); } catch { throw Error("Add a public HTTPS source URL."); }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".") || /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[)/i.test(url.hostname)) throw Error("Add a public HTTPS source URL.");
  return url.href;
}
/** New predictions allow at least a day to vote and a full week before confirmation. */
export function claimSchedule(confirmsAt: number, now: number) {
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(confirmsAt) || confirmsAt < now + 8 * GAME_DAY) throw Error("Choose a confirmation date at least 8 days away: 24 hours for voting plus 7 days before confirmation.");
  if (confirmsAt > now + 3660 * GAME_DAY) throw Error("Choose a confirmation date within ten years.");
  return { closesAt: Math.min(now + 30 * GAME_DAY, confirmsAt - 7 * GAME_DAY), expiresAt: confirmsAt + 14 * GAME_DAY };
}
export function validateClaim(input: ClaimInput, now: number): ClaimInput {
  if (!input || typeof input !== "object" || typeof input.statement !== "string" || input.statement.trim().length < 10 || input.statement.trim().length > 500) throw Error("The prediction must contain 10–500 characters.");
  claimSchedule(input.confirmsAt, now);
  if (input.parentId !== undefined && !/^[A-Za-z0-9_-]{43}=?$/.test(input.parentId)) throw Error("The referenced claim is invalid.");
  return { statement: input.statement.trim(), confirmsAt: input.confirmsAt, ...(input.parentId && { parentId: input.parentId }) };
}
export function validateLegacyClaim(input: ClaimInput, now: number): ClaimInput {
  if (!input || typeof input !== "object") throw Error("Enter a measurable prediction.");
  const text = (value: unknown, min: number, max: number, name: string) => {
    if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) throw Error(`${name} must contain ${min}–${max} characters.`);
    return value.trim();
  };
  if (!GAME_WINDOWS.includes(input.votingDays as 7 | 30 | 90)) throw Error("Choose a 7, 30 or 90 day voting period.");
  if (!Number.isSafeInteger(input.confirmsAt) || input.confirmsAt < now + (input.votingDays! + 7) * GAME_DAY) throw Error("Voting must close at least seven days before confirmation. Choose a later confirmation date or a shorter voting period.");
  if (input.confirmsAt > now + 3660 * GAME_DAY) throw Error("Choose a confirmation date within ten years.");
  if (input.parentId !== undefined && !/^[A-Za-z0-9_-]{43}=?$/.test(input.parentId)) throw Error("The referenced claim is invalid.");
  return {
    statement: text(input.statement, 10, 500, "The prediction"),
    argument: text(input.argument, 0, 4000, "Your argument"),
    sourceName: text(input.sourceName, 2, 160, "The source name"),
    sourceUrl: publicGameUrl(input.sourceUrl), confirmsAt: input.confirmsAt, votingDays: input.votingDays,
    ...(input.parentId && { parentId: input.parentId }),
  };
}
export function gameRecord(account: string, claims: GameClaim[], calls: GameCall[], now: number): GameRecord {
  const empty = () => ({ right: 0, wrong: 0, pending: 0, invalid: 0, unconfirmed: 0 });
  const record: GameRecord = { account, calls: empty(), authored: empty(), rivals: [] };
  const byId = new Map(claims.map(c => [c.id, c]));
  const mine = new Map(calls.filter(c => c.account === account).map(c => [c.claimId, c]));
  for (const call of mine.values()) { const claim = byId.get(call.claimId); if (claim) record.calls[callResult(claim, call.choice, now)]++; }
  for (const claim of claims) if (claim.author === account) record.authored[callResult(claim, "agree", now)]++;
  const rivals = new Map<string, RivalRecord>();
  const round = (other: string, result: string, claimId: string, otherClaimId?: string) => {
    if (other === account) return;
    let rival = rivals.get(other);
    if (!rival) { rival = { account: other, wins: 0, losses: 0, bothRight: 0, bothWrong: 0, pending: 0, invalid: 0, unconfirmed: 0, rounds: [] }; rivals.set(other, rival); }
    const key = result as "wins" | "losses" | "bothRight" | "bothWrong" | "pending" | "invalid" | "unconfirmed";
    rival[key]++;
    rival.rounds.push({ claimId, ...(otherClaimId && { otherClaimId }), result });
  };
  const comparison = (a: string, b: string) => a === "unconfirmed" || b === "unconfirmed" ? "unconfirmed" : a === "invalid" || b === "invalid" ? "invalid" : a === "pending" || b === "pending" ? "pending" : a === "right" ? (b === "right" ? "bothRight" : "wins") : b === "right" ? "losses" : "bothWrong";
  for (const call of calls) {
    if (call.account === account) continue;
    const own = mine.get(call.claimId), claim = byId.get(call.claimId);
    if (own && claim) round(call.account, comparison(callResult(claim, own.choice, now), callResult(claim, call.choice, now)), claim.id);
  }
  // A linked alternative is an independent comparison. It is never interpreted
  // as a vote against the parent, nor is a false parent proof the alternative won.
  for (const child of claims) {
    const parent = child.parentId ? byId.get(child.parentId) : undefined;
    if (!parent || child.author === parent.author || (child.author !== account && parent.author !== account)) continue;
    const own = child.author === account ? child : parent, other = own === child ? parent : child;
    round(other.author, comparison(callResult(own, "agree", now), callResult(other, "agree", now)), own.id, other.id);
  }
  record.rivals = [...rivals.values()].sort((a, b) => b.rounds.length - a.rounds.length || a.account.localeCompare(b.account));
  return record;
}
