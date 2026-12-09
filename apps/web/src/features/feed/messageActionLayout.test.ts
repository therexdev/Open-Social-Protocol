import { expect, it } from "vitest";
import { messageActionLayout, placeMessageActions } from "./messageActionLayout";

const groups: Array<"reaction" | undefined> = [...Array(6).fill("reaction"), ...Array(5).fill(undefined)];
it.each([240, 320, 360, 390, 1024])("keeps all chat actions visible at %spx, including edge presses", width => {
  const viewport = { left: 0, top: 0, width, height: 844 }, offsets = messageActionLayout(groups, width);
  expect(offsets).toHaveLength(groups.length);
  for (const point of [{ x: 1, y: 1 }, { x: width - 1, y: 840 }, { x: width / 2, y: 422 }]) {
    const position = placeMessageActions(point.x, point.y, viewport, offsets);
    for (const offset of offsets) {
      expect(position.left + offset.x - 24).toBeGreaterThanOrEqual(0);
      expect(position.left + offset.x + 24).toBeLessThanOrEqual(width);
      expect(position.top + offset.y - 36).toBeGreaterThanOrEqual(0);
      expect(position.top + offset.y + 44).toBeLessThanOrEqual(844);
    }
  }
});
it("puts the entire menu above the thumb, and below it when the top edge has no room", () => {
  const viewport = { left: 0, top: 0, width: 390, height: 844 }, offsets = messageActionLayout(groups, 390);
  const above = placeMessageActions(190, 500, viewport, offsets), below = placeMessageActions(190, 30, viewport, offsets);
  expect(Math.max(...offsets.map(point => above.top + point.y + 44))).toBeLessThanOrEqual(500 - 48);
  expect(Math.min(...offsets.map(point => below.top + point.y - 36))).toBeGreaterThanOrEqual(30 + 48);
});
