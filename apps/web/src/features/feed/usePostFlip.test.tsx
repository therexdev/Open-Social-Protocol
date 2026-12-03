import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { usePostFlip } from "./usePostFlip";
function View({ open }: { open: boolean }) { const { face, turn } = usePostFlip(open); return <output data-turn={turn}>{face ? "kai" : "post"}</output>; }
it("changes the face only when the card is edge-on and animates its return", async () => {
  vi.useFakeTimers(); const box = document.createElement("div"), root = createRoot(box);
  try {
    await act(async () => root.render(<View open={false}/>)); expect(box.querySelector("output")!.dataset.turn).toBeUndefined();
    await act(async () => root.render(<View open/>)); expect(box.textContent).toBe("post");
    await act(async () => vi.advanceTimersByTime(320)); expect(box.textContent).toBe("kai");
    await act(async () => vi.advanceTimersByTime(360)); expect(box.querySelector("output")!.dataset.turn).toBeUndefined();
    await act(async () => root.render(<View open={false}/>)); expect(box.textContent).toBe("kai");
    await act(async () => vi.advanceTimersByTime(320)); expect(box.textContent).toBe("post");
    await act(async () => vi.advanceTimersByTime(360)); expect(box.querySelector("output")!.dataset.turn).toBeUndefined();
  } finally { await act(async () => root.unmount()); vi.useRealTimers(); }
});
it("uses immediate face changes for reduced motion", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true })); const box = document.createElement("div"), root = createRoot(box);
  try { await act(async () => root.render(<View open/>)); expect(box.textContent).toBe("kai"); expect(box.querySelector("output")!.dataset.turn).toBeUndefined(); }
  finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});
