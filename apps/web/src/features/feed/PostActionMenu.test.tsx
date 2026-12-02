import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PostActionMenu, type PostAction } from "./PostActionMenu";

let root: Root, box: HTMLDivElement;
const run = vi.fn();
const actions: PostAction[] = [
  { id: "appreciate", label: "Appreciate", icon: "heart", run },
  { id: "reply", label: "Reply", icon: "message", run },
  { id: "share", label: "Share", icon: "share", run },
  { id: "kai", label: "Ask KAI", icon: "kai", run },
];
beforeEach(async () => { vi.clearAllMocks(); box = document.createElement("div"); document.body.append(box); root = createRoot(box); await act(async () => root.render(<PostActionMenu actions={actions}/>)); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });
const trigger = () => box.querySelector("button")!;
function pointer(type: string, x = 100, y = 100) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
  trigger().dispatchEvent(event);
}
it("opens accessible actions without reacting, supports keyboard selection and restores focus on Escape", async () => {
  await act(async () => trigger().click());
  expect(run).not.toHaveBeenCalled(); expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(4);
  document.querySelector<HTMLButtonElement>('[data-post-action="appreciate"]')!.focus();
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  expect(document.activeElement?.textContent).toBe("Reply");
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.querySelector('[role="menu"]')).toBeNull(); expect(document.activeElement).toBe(trigger());
  expect(run).not.toHaveBeenCalled();
});
it("runs a held selection once on release, without a second activation from the synthetic click", async () => {
  vi.useFakeTimers();
  await act(async () => { pointer("pointerdown"); vi.advanceTimersByTime(350); });
  const target = document.querySelector<HTMLButtonElement>('[data-post-action="kai"]')!;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: vi.fn(() => target) });
  await act(async () => { pointer("pointerup"); trigger().click(); });
  expect(run).toHaveBeenCalledTimes(1); expect(document.querySelector('[role="menu"]')).toBeNull();
});
it("cancels movement before the hold threshold and never acts on pointer cancellation", async () => {
  vi.useFakeTimers();
  await act(async () => { pointer("pointerdown"); pointer("pointermove", 100, 140); vi.advanceTimersByTime(400); });
  expect(document.querySelector('[role="menu"]')).toBeNull();
  await act(async () => { pointer("pointerdown"); vi.advanceTimersByTime(350); pointer("pointercancel"); });
  expect(document.querySelector('[role="menu"]')).toBeNull(); expect(run).not.toHaveBeenCalled();
});
