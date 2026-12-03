import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { subscribeLiveUpdates, useLiveRefresh } from "./liveUpdates";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
it("shares one watch, falls back when no signal arrives, resumes on visibility/online, and cleans up", async () => {
  vi.useFakeTimers();
  const stopWatch = vi.fn(); let changed!: () => void;
  const source = { configured: true, watchPrivateUpdates: vi.fn((fn: () => void) => { changed = fn; return stopWatch; }) };
  const a = vi.fn(), b = vi.fn();
  const stopA = subscribeLiveUpdates(source, a), stopB = subscribeLiveUpdates(source, b);
  expect(source.watchPrivateUpdates).toHaveBeenCalledTimes(1);
  changed(); expect(a).toHaveBeenCalledTimes(1); expect(b).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(a).toHaveBeenCalledTimes(2);
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(a).toHaveBeenCalledTimes(2); expect(stopWatch).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue("visible"); document.dispatchEvent(new Event("visibilitychange"));
  expect(a).toHaveBeenCalledTimes(3); expect(source.watchPrivateUpdates).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new Event("online")); expect(a).toHaveBeenCalledTimes(4);
  stopA(); changed(); expect(a).toHaveBeenCalledTimes(4); expect(b).toHaveBeenCalledTimes(5);
  stopB(); const calls = b.mock.calls.length;
  changed(); window.dispatchEvent(new Event("focus")); await vi.advanceTimersByTimeAsync(30_000);
  expect(b).toHaveBeenCalledTimes(calls); expect(vi.getTimerCount()).toBe(0);
});

it("coalesces a burst during a slow refresh and never replays after unmount", async () => {
  const root = createRoot(document.createElement("div"));
  let changed!: () => void, finish!: () => void;
  const source = { configured: true, watchPrivateUpdates: (fn: () => void) => { changed = fn; return () => {}; } };
  const refresh = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  function View() { useLiveRefresh(source, refresh); return null; }
  await act(async () => root.render(<View/>));
  changed(); changed(); changed(); expect(refresh).toHaveBeenCalledTimes(1);
  await act(async () => finish()); expect(refresh).toHaveBeenCalledTimes(2);
  changed(); await act(async () => root.unmount()); await act(async () => finish());
  expect(refresh).toHaveBeenCalledTimes(2);
});
