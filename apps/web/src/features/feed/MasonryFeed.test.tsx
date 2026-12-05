import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MasonryFeed } from "./MasonryFeed";

let box: HTMLDivElement, root: Root;
let frames: Map<number, FrameRequestCallback>, nextFrame: number;
let observers: Array<{ observe: ReturnType<typeof vi.fn>; unobserve: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; notify: () => void }>;
beforeEach(() => {
  frames = new Map(); nextFrame = 0; observers = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("ResizeObserver", class {
    observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn();
    constructor(callback: () => void) { observers.push({ ...this, notify: callback }); }
  });
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const flush = async () => act(async () => {
  const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(0));
});
const render = async (enabled: boolean, count = 2, text = "Post") => act(async () => root.render(
  <MasonryFeed enabled={enabled}>{Array.from({ length: count }, (_, i) => <div className="feed-item" key={i}><article>{text} {i}</article></div>)}</MasonryFeed>,
));

it("leaves normal-feed updates to browser layout without observers or measurement frames", async () => {
  await render(false); await render(false, 3, "Loaded post");
  expect(observers).toHaveLength(0); expect(frames.size).toBe(0);
});

it("measures all cards before writing spans and applies resize changes before paint", async () => {
  await render(true);
  (box.firstElementChild as HTMLElement).style.display = "grid";
  const items = [...box.querySelectorAll<HTMLElement>(".feed-item")];
  const observedSpans: string[][] = [];
  items.forEach((item, i) => vi.spyOn(item.firstElementChild!, "getBoundingClientRect").mockImplementation(() => {
    observedSpans.push(items.map(card => card.style.gridRowEnd));
    return { height: 100.5 + i } as DOMRect;
  }));
  observers[0]!.notify();
  expect(frames.size).toBe(0);
  expect(observedSpans).toEqual([["", ""], ["", ""]]);
  expect(items.map(item => item.style.gridRowEnd)).toEqual(["span 115", "span 116"]);
  await render(false);
  expect(items.map(item => item.style.gridRowEnd)).toEqual(["", ""]);
  expect(observers[0]!.disconnect).toHaveBeenCalledOnce();
  expect(frames.size).toBe(0);
});

it("observes appended or replaced card bodies without rebuilding the observer on each render", async () => {
  await render(true); await flush();
  const observer = observers[0]!;
  await render(true, 3); expect(observers).toHaveLength(1);
  expect(observer.observe).toHaveBeenCalledTimes(3); // card bodies only: changing grid height must not retrigger it
  await flush();
  const first = box.querySelector("article")!, replacement = document.createElement("article");
  await act(async () => first.replaceWith(replacement));
  expect(observer.unobserve).toHaveBeenCalledWith(first);
  expect(observer.observe).toHaveBeenCalledWith(replacement);
  await flush();
  await act(async () => { replacement.textContent = "New count"; });
  expect(frames.size).toBe(0); // ResizeObserver handles actual size changes.
});
