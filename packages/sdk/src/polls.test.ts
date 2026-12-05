import { expect, it } from "vitest";
import { validatePoll } from "./polls.js";
import { claimSchedule, GAME_DAY } from "./games.js";
const now = 1800000000000;
it("checks the automatic prediction schedule and 14-day confirmation deadline", () => {
  for (const days of [8, 15, 37, 90]) {
    const confirmsAt = now + days * GAME_DAY, schedule = claimSchedule(confirmsAt, now);
    const poll = { question: "Prediction", options: ["Agree", "Disagree"], closes_at: String(schedule.closesAt), forecast: { rules_version: 2, voting_days: 0, confirms_at: String(confirmsAt), expires_at: String(schedule.expiresAt) } };
    expect(() => validatePoll(poll, now)).not.toThrow();
    expect(() => validatePoll({ ...poll, forecast: { ...poll.forecast, expires_at: String(schedule.expiresAt + 1) } }, now)).toThrow();
    expect(() => validatePoll({ ...poll, closes_at: String(confirmsAt - 6 * GAME_DAY) }, now)).toThrow();
    expect(() => validatePoll({ ...poll, closes_at: String(now + 30 * GAME_DAY + 1) }, now)).toThrow();
    expect(() => validatePoll({ ...poll, closes_at: String(now + GAME_DAY - 1) }, now)).toThrow();
  }
});
it("retains the 5-minute to 30-day limits for regular polls", () => {
  const poll = { question: "Choose?", options: ["A", "B"], closes_at: String(now + 300000) };
  expect(() => validatePoll(poll, now)).not.toThrow();
  expect(() => validatePoll({ ...poll, closes_at: String(now + 30 * GAME_DAY) }, now)).not.toThrow();
  expect(() => validatePoll({ ...poll, closes_at: String(now + 300000 - 1) }, now)).toThrow();
  expect(() => validatePoll({ ...poll, closes_at: String(now + 30 * GAME_DAY + 1) }, now)).toThrow();
});
