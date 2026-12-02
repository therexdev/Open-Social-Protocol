import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Toasts } from "./Toasts";
import { useToasts } from "../stores/toasts";

it("keeps a slow transaction's completed message readable for eight seconds after completion", async () => {
  vi.useFakeTimers();
  const box = document.createElement("div"), root = createRoot(box);
  try {
    const id = useToasts.getState().push({ kind: "pending", title: "Saving", sticky: true });
    await act(async () => root.render(<Toasts/>));
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    await act(async () => useToasts.getState().update(id, { kind: "success", title: "Reply posted", sticky: false }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(box.textContent).toContain("Reply posted");
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(box.textContent).not.toContain("Reply posted");
  } finally {
    await act(async () => root.unmount()); useToasts.getState().clear(); vi.useRealTimers();
  }
});
