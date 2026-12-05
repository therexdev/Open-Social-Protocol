import { claimSchedule, GAME_DAY } from "./games.js";
import type { PollDefinition } from "./client/types.js";

/** Shared authoring limits; the contract repeats these checks authoritatively. */
export function validatePoll(poll: PollDefinition, now = Date.now()): void {
  if (!poll.question.trim() || poll.question.length > 500) throw new Error("Ask a question of 1–500 characters.");
  if (poll.options.length < 2 || poll.options.length > 8) throw new Error("Provide 2–8 answers.");
  if (poll.options.some(o => !o.trim() || o.length > 120)) throw new Error("Each answer must contain 1–120 characters.");
  if (new Set(poll.options.map(o => o.trim().toLowerCase())).size !== poll.options.length) throw new Error("Each answer must be different.");
  if (!/^\d+$/.test(poll.closes_at)) throw new Error("Choose a valid closing time.");
  const closes = BigInt(poll.closes_at);
  if (poll.forecast?.rules_version === 2) {
    const confirmsAt = Number(poll.forecast.confirms_at), schedule = claimSchedule(confirmsAt, now);
    if (poll.forecast.voting_days !== 0 || BigInt(poll.forecast.expires_at) !== BigInt(schedule.expiresAt) || closes < BigInt(now + GAME_DAY) || closes > BigInt(confirmsAt - 7 * GAME_DAY) || closes > BigInt(now + 30 * GAME_DAY) || Math.abs(Number(closes) - schedule.closesAt) > 300000) throw Error("Prediction deadlines must follow the automatic voting and confirmation schedule.");
    return;
  }
  if (closes < BigInt(now + 300000) || closes > BigInt(now + (poll.forecast ? 7776300000 : 2592000000))) throw new Error(poll.forecast ? "Claims must use a 7, 30 or 90 day voting period." : "Polls must close in 5 minutes to 30 days.");
}
