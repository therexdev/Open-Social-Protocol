import { expect, it } from "vitest";
import { placePostActionArc, postActionArc } from "./postActionArc";
it("places all four actions above and to the left, clear of a right thumb", () => {
  const arc = postActionArc("right", 4);
  expect(arc).toHaveLength(4);
  for (const offset of arc) {
    expect(offset.x).toBeLessThanOrEqual(0); expect(offset.y).toBeLessThanOrEqual(0);
    expect(Math.hypot(offset.x, offset.y)).toBeGreaterThan(120);
  }
  expect(arc[0]!.x).toBeLessThan(arc[3]!.x);
  expect(arc[3]!.y).toBeLessThan(arc[0]!.y);
  for (let i = 1; i < arc.length; i++) expect(Math.hypot(arc[i]!.x-arc[i-1]!.x,arc[i]!.y-arc[i-1]!.y)).toBeGreaterThan(70);
});
it("mirrors horizontally for a left thumb, keeping the same order and height", () => {
  const right = postActionArc("right",4), left = postActionArc("left",4);
  left.forEach((point,index) => { expect(point.x).toBeCloseTo(-right[index]!.x); expect(point.y).toBe(right[index]!.y); });
});
it.each(["right", "left"] as const)("keeps every bubble visible at each viewport corner in %s mode", hand => {
  const viewport = { left: 0, top: 0, width: 320, height: 640 };
  for (const [x,y] of [[2,2],[318,2],[2,638],[318,638],[60,240],[260,240]]) {
    const anchor = placePostActionArc(x!,y!,viewport,hand);
    for (const offset of postActionArc(hand,4)) {
      const center = { x: anchor.left + offset.x, y: anchor.top + offset.y };
      expect(center.x-35).toBeGreaterThanOrEqual(0); expect(center.x+35).toBeLessThanOrEqual(viewport.width);
      expect(Math.hypot(center.x-x!,center.y-y!)).toBeGreaterThanOrEqual(72);
      expect(center.y-35).toBeGreaterThanOrEqual(0); expect(center.y+35).toBeLessThanOrEqual(viewport.height);
    }
  }
});
