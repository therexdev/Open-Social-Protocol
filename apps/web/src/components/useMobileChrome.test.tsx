import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMobileChrome } from "./useMobileChrome";

let root: Root, box: HTMLDivElement, y: number, mobile: boolean;
let frames: Map<number, FrameRequestCallback>, changes: Set<() => void>;
const oldY = Object.getOwnPropertyDescriptor(window, "scrollY")!;
const oldHeight = Object.getOwnPropertyDescriptor(document.documentElement, "scrollHeight");
function View({ enabled = true, route = "/", blocked = false }) {
  const hidden = useMobileChrome({ enabled, resetKey: route, blocked });
  return <><output>{hidden ? "hidden" : "visible"}</output><input aria-label="Write a reply"/></>;
}
beforeEach(async () => {
  y = 0; mobile = true; frames = new Map(); changes = new Set(); let next = 0;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => y });
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: 3000 });
  vi.stubGlobal("matchMedia", () => ({ get matches() { return mobile; }, addEventListener: (_: string, callback: () => void) => changes.add(callback), removeEventListener: (_: string, callback: () => void) => changes.delete(callback) }));
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.set(++next, callback); return next; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { frames.delete(id); });
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  await act(async () => root.render(<View/>));
});
afterEach(async () => {
  await act(async () => root.unmount()); box.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  Object.defineProperty(window, "scrollY", oldY);
  if (oldHeight) Object.defineProperty(document.documentElement, "scrollHeight", oldHeight);
  else Reflect.deleteProperty(document.documentElement, "scrollHeight");
});
async function scroll(position: number) {
  await act(async () => { y = position; window.dispatchEvent(new Event("scroll")); const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(0)); });
}
const state = () => box.querySelector("output")!.textContent;

it("hides on a deliberate downward scroll, ignores jitter, and reveals on upward intent", async () => {
  await scroll(30); expect(state()).toBe("visible");
  await scroll(90); expect(state()).toBe("hidden");
  await scroll(89); await scroll(88); expect(state()).toBe("hidden");
  await scroll(72); expect(state()).toBe("visible");
  await scroll(82); expect(state()).toBe("visible");
  await scroll(105); expect(state()).toBe("hidden");
});
it("keeps controls visible at the top and ignores rubber-band movement beyond the bottom", async () => {
  await scroll(-20); expect(state()).toBe("visible");
  await scroll(2200); expect(state()).toBe("hidden");
  await scroll(2400); await scroll(2300); expect(state()).toBe("hidden");
  await scroll(0); expect(state()).toBe("visible");
});
it("reveals for editing and keyboard navigation and keeps dialogs visible", async () => {
  await scroll(100); expect(state()).toBe("hidden");
  await act(async () => box.querySelector("input")!.focus()); expect(state()).toBe("visible");
  await scroll(200); expect(state()).toBe("visible");
  box.querySelector("input")!.blur();
  await scroll(250); expect(state()).toBe("hidden");
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }))); expect(state()).toBe("visible");
  const dialog = document.createElement("dialog"); dialog.setAttribute("open", ""); box.append(dialog);
  await scroll(400); expect(state()).toBe("visible"); dialog.remove();
});
it("resets for navigation, an open menu, and switching to desktop", async () => {
  await scroll(100); expect(state()).toBe("hidden");
  await act(async () => root.render(<View route="/?feed=friends"/>)); expect(state()).toBe("visible");
  await scroll(200); expect(state()).toBe("hidden");
  await act(async () => root.render(<View blocked/>)); expect(state()).toBe("visible");
  await scroll(400); expect(state()).toBe("visible");
  await act(async () => root.render(<View/>));
  await scroll(450); expect(state()).toBe("hidden");
  await act(async () => { mobile = false; changes.forEach(callback => callback()); });
  await scroll(600); expect(state()).toBe("visible");
});
it("does not hide on chat/composer routes and cancels pending work on unmount", async () => {
  await act(async () => root.render(<View enabled={false}/>)); await scroll(200); expect(state()).toBe("visible");
  await act(async () => root.render(<View/>));
  y = 400; window.dispatchEvent(new Event("scroll")); expect(frames.size).toBe(1);
  await act(async () => root.render(null)); expect(frames.size).toBe(0);
});
