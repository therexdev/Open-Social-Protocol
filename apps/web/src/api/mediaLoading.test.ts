import { expect, it, vi } from "vitest";
import { queueMediaLoad } from "./mediaLoading";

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
