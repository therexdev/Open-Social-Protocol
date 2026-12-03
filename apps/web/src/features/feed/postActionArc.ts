import type { PostActionHand } from "../../stores/settings";

export const POST_ACTION_RADIUS = 144;
const EDGE = 42;
export function postActionArc(hand: PostActionHand, count: number) {
  return Array.from({ length: count }, (_, index) => {
    const angle = count > 1 ? index / (count - 1) * Math.PI / 2 : Math.PI / 4;
    return { x: Math.cos(angle) * POST_ACTION_RADIUS * (hand === "left" ? 1 : -1), y: -Math.sin(angle) * POST_ACTION_RADIUS };
  });
}

/** Keep the arc visible and clear of the real press when an edge forces its anchor to move. */
export function placePostActionArc(x: number, y: number, viewport: { left: number; top: number; width: number; height: number }, hand: PostActionHand) {
  const minX = viewport.left + EDGE + (hand === "right" ? POST_ACTION_RADIUS : 0);
  const maxX = viewport.left + viewport.width - EDGE - (hand === "left" ? POST_ACTION_RADIUS : 0);
  const minY = viewport.top + EDGE + POST_ACTION_RADIUS, maxY = viewport.top + viewport.height - EDGE;
  const desired = { left: Math.max(minX, Math.min(maxX, x)), top: Math.max(minY, Math.min(maxY, y)) };
  const offsets = postActionArc(hand, 4);
  const clearance = (anchor: typeof desired) => Math.min(...offsets.map(offset => Math.hypot(anchor.left + offset.x - x, anchor.top + offset.y - y)));
  if (clearance(desired) >= 72) return desired;
  const candidates = [desired, ...[minX, maxX].flatMap(left => [desired.top, minY, maxY].map(top => ({ left, top })))];
  const clear = candidates.filter(candidate => clearance(candidate) >= 72);
  // When the normal anchor would put a bubble under the thumb, use the nearest clear one.
  return clear.sort((a,b) => Math.hypot(a.left-x,a.top-y)-Math.hypot(b.left-x,b.top-y))[0] ?? desired;
}
