import { expect, it, vi } from "vitest";
import { queueMediaLoad } from "./mediaLoading";

it("reserves capacity for new images while only one automatic full-size upgrade runs", async () => {
  const finish: Array<() => void> = [], order: string[] = [];
  const first = queueMediaLoad(new AbortController().signal, () => new Promise<void>(resolve => { order.push("upgrade-one"); finish.push(resolve); }), () => -1);
  const second = queueMediaLoad(new AbortController().signal, async () => { order.push("upgrade-two"); }, () => -1);
  const visible = queueMediaLoad(new AbortController().signal, async () => { order.push("visible-preview"); }, () => 3);
  await visible; expect(order).toEqual(["upgrade-one", "visible-preview"]);
  finish[0]!(); await Promise.all([first, second]); expect(order.at(-1)).toBe("upgrade-two");
});

it("bounds image downloads and removes cancelled offscreen work before starting it", async () => {
  const finish: Array<() => void> = [];
  const first = Array.from({ length: 4 }, () => queueMediaLoad(new AbortController().signal, () => new Promise<void>(resolve => finish.push(resolve))));
  const controller = new AbortController(), cancelled = vi.fn().mockResolvedValue(undefined), next = vi.fn().mockResolvedValue("next image");
  const waiting = queueMediaLoad(controller.signal, cancelled).catch(() => "cancelled");
  const last = queueMediaLoad(new AbortController().signal, next);
  await Promise.resolve(); expect(finish).toHaveLength(4); expect(next).not.toHaveBeenCalled();
  controller.abort(); expect(await waiting).toBe("cancelled");
  finish[0]!(); expect(await last).toBe("next image"); expect(cancelled).not.toHaveBeenCalled();
  finish.slice(1).forEach(resolve => resolve()); await Promise.all(first);
});

it("gives a newly visible image precedence over queued prefetches", async () => {
  const finish: Array<() => void> = [], order: string[] = [];
  const active = Array.from({ length: 4 }, () => queueMediaLoad(new AbortController().signal, () => new Promise<void>(resolve => finish.push(resolve))));
  let priority = 0;
  const far = queueMediaLoad(new AbortController().signal, async () => { order.push("prefetch"); }, () => 1);
  const visible = queueMediaLoad(new AbortController().signal, async () => { order.push("visible"); }, () => priority);
  await Promise.resolve(); priority = 10; finish[0]!();
  await Promise.all([far, visible]); expect(order).toEqual(["visible", "prefetch"]);
  finish.slice(1).forEach(resolve => resolve()); await Promise.all(active);
});
