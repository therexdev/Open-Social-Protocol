import { describe, expect, it } from "vitest";
import { GAME_DAY, validateClaim, validateLegacyClaim, claimSchedule, gameStatus, gameRecord, callResult, gameLedgerJson, type GameClaim, type GameCall } from "./games.js";
const now = 1800000000000;
const base = { statement: "Candidate A will win this election.", argument: "My reasoning", sourceName: "Official published results", sourceUrl: "https://example.org/results", confirmsAt: now + 15 * GAME_DAY, votingDays: 7 as const };
function claim(id: string, author: string, outcome: "yes" | "no", parentId?: string): GameClaim { return { ...base, id, author, resolver: author, createdAt: now, closesAt: now + 7 * GAME_DAY, expiresAt: now + 45 * GAME_DAY, agrees: 1, disagrees: 0, parentId, resolution: { outcome, resolver: author, resolvedAt: now + 15 * GAME_DAY, evidenceUrl: base.sourceUrl, explanation: "Official result" } }; }
const call = (claimId: string, account: string, choice: "agree" | "disagree"): GameCall => ({ claimId, account, choice, createdAt: now, updatedAt: now, changes: 0 });
describe("Claims", () => {
  it("retains Agree option zero and terminal pagination cursors", () => { expect(gameLedgerJson({ answer: { option: 0 }, values: [], next_cursor: "0", agrees: 0 })).toEqual({ answer: { option: 0 }, values: [], next_cursor: "0", agrees: 0 }); });
  it("accepts all three windows with a full seven-day buffer and rejects invalid dates", () => { for (const days of [7, 30, 90] as const) expect(validateLegacyClaim({ ...base, votingDays: days, confirmsAt: now + (days + 7) * GAME_DAY }, now).votingDays).toBe(days); expect(() => validateLegacyClaim({ ...base, confirmsAt: now + 14 * GAME_DAY - 1 }, now)).toThrow("seven days"); });
  it("requires a named public source and a measurable statement", () => { for (const sourceUrl of ["javascript:alert(1)", "http://example.com", "https://localhost/x", "https://u:p@example.com/x"]) expect(() => validateLegacyClaim({ ...base, sourceUrl }, now)).toThrow(); expect(() => validateClaim({ ...base, statement: "maybe" }, now)).toThrow(); });
  it("keeps a correct disagreement distinct from an incorrect independent alternative", () => { const a = claim("A", "alice", "no"), b = claim("B", "bob", "no", "A"); expect(callResult(a, "disagree", now)).toBe("right"); expect(callResult(b, "agree", now)).toBe("wrong"); const r = gameRecord("bob", [a, b], [call("A", "alice", "agree"), call("A", "bob", "disagree"), call("B", "bob", "agree")], now); expect(r.calls).toEqual({ right: 1, wrong: 1, invalid: 0, pending: 0, unconfirmed: 0 }); expect(r.rivals[0]).toMatchObject({ account: "alice", wins: 1, bothWrong: 1, losses: 0 }); });
  it("does not turn an independent counterclaim into a disagreement with its parent", () => { const a = claim("A", "alice", "no"), b = claim("B", "bob", "yes", "A"); const r = gameRecord("bob", [a, b], [call("A", "alice", "agree"), call("B", "bob", "agree")], now); expect(r.calls.right).toBe(1); expect(r.rivals[0]?.rounds).toHaveLength(1); expect(r.rivals[0]?.rounds[0]).toMatchObject({ claimId: "B", otherClaimId: "A", result: "wins" }); });
  it("does not compare unrelated predictions and keeps invalid results outside wins/losses", () => { const a = claim("A", "alice", "yes"), b = claim("B", "bob", "no"); expect(gameRecord("bob", [a, b], [call("A", "alice", "agree"), call("B", "bob", "agree")], now).rivals).toEqual([]); a.resolution!.outcome = "invalid"; const r = gameRecord("bob", [a], [call("A", "alice", "agree"), call("A", "bob", "disagree")], now); expect(r.calls.invalid).toBe(1); expect(r.rivals[0]).toMatchObject({ wins: 0, losses: 0, invalid: 1 }); });
});

it("requires only the prediction and date, with automatic voting capped at 30 days", () => {
  for (const [days, voting] of [[8,1], [9,2], [15,8], [36,29], [37,30], [90,30]]) {
    const confirmsAt = now + days! * GAME_DAY;
    expect(claimSchedule(confirmsAt, now)).toEqual({closesAt: now + voting! * GAME_DAY, expiresAt: confirmsAt + 14 * GAME_DAY});
    expect(validateClaim({statement: base.statement, confirmsAt}, now)).toEqual({statement: base.statement, confirmsAt});
  }
  expect(() => claimSchedule(now + 8 * GAME_DAY - 1, now)).toThrow("8 days");
  expect(() => claimSchedule(now + 3660 * GAME_DAY + 1, now)).toThrow("ten years");
  expect(() => claimSchedule(NaN, now)).toThrow();
  expect(validateClaim(base, now)).not.toHaveProperty("sourceUrl");
});
it("expires new predictions as Unconfirmed without adding wins or losses", () => {
  const c = claim("A", "alice", "yes"); c.resolution = undefined; c.rulesVersion = 2; c.expiresAt = c.confirmsAt + 14 * GAME_DAY;
  expect(gameStatus(c, c.expiresAt-1)).toBe("awaiting");
  expect(gameStatus(c, c.expiresAt)).toBe("unconfirmed");
  expect(callResult(c, "disagree", c.expiresAt)).toBe("unconfirmed");
  const r = gameRecord("bob", [c], [call("A","alice","agree"), call("A","bob","disagree")],c.expiresAt);
  expect(r.calls).toEqual({right:0,wrong:0,pending:0,invalid:0,unconfirmed:1});
  expect(r.rivals[0]).toMatchObject({wins:0,losses:0,unconfirmed:1});
  c.resultConfirming = true;
  expect(callResult(c,"agree",c.expiresAt)).toBe("pending");
});

it("recalculates calls and head-to-head from a corrected outcome and removes neutralized wins",()=>{
  const c=claim("A","alice","yes"), calls=[call("A","alice","agree"),call("A","bob","disagree")];
  expect(gameRecord("bob",[c],calls,now).calls.wrong).toBe(1);
  c.resolution={...c.resolution!,outcome:"no",resolver:"admin",adminCorrection:true};
  let r=gameRecord("bob",[c],calls,now);
  expect(r.calls).toMatchObject({right:1,wrong:0});expect(r.rivals[0]).toMatchObject({wins:1,losses:0});
  c.resolution.outcome="unconfirmed";r=gameRecord("bob",[c],calls,now);
  expect(r.calls).toMatchObject({right:0,wrong:0,unconfirmed:1});expect(r.rivals[0]).toMatchObject({wins:0,losses:0,unconfirmed:1});
  c.resolution=undefined;c.resultConfirming=true;r=gameRecord("bob",[c],calls,now);
  expect(r.calls).toMatchObject({right:0,wrong:0,pending:1});
});
