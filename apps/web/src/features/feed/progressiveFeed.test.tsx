import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FeedLoadMore } from "./FeedLoadMore";
import { DeferredFeedItem } from "./DeferredFeedItem";

let box: HTMLDivElement, root: Root;
let observers: Array<{ notify: (visible: boolean) => void; disconnect: ReturnType<typeof vi.fn> }>;
beforeEach(() => {
  observers = [];
  vi.stubGlobal("IntersectionObserver", class {
    disconnect = vi.fn(); observe = vi.fn();
    constructor(callback: IntersectionObserverCallback) {
      observers.push({ notify: visible => callback([{ isIntersecting: visible } as IntersectionObserverEntry], this as unknown as IntersectionObserver), disconnect: this.disconnect });
    }
  });
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.unstubAllGlobals(); });
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };

it("prefetches once per page, pauses on errors and inactive feeds, and keeps a manual retry", async () => {
  const more = vi.fn().mockResolvedValue(undefined);
  const view = (extra = {}) => <FeedLoadMore active hasMore loading={false} more={more} {...extra}/>;
  await render(view()); expect(more).not.toHaveBeenCalled();
  await act(async () => { observers[0]!.notify(true); observers[0]!.notify(true); });
  expect(more).toHaveBeenCalledOnce();
  await render(view({ loading: true })); await render(view());
  await act(async () => observers.at(-1)!.notify(true)); expect(more).toHaveBeenCalledTimes(2);
  await render(view({ error: "offline" })); const count = observers.length;
  expect(box.textContent).toContain("Retry loading posts");
  await act(async () => box.querySelector("button")!.click()); expect(more).toHaveBeenCalledTimes(3);
  await render(view({ active: false })); expect(observers).toHaveLength(count);
  await render(view({ hasMore: false })); expect(box.querySelector("button")).toBeNull();
});
it("opens cards only near the viewport, preserves opened cards, and leaves inactive cards unopened", async () => {
  const open = vi.fn();
  function Card() { open(); return <p>Post body</p>; }
  const view = (active: boolean) => <DeferredFeedItem active={active}><Card/></DeferredFeedItem>;
  await render(view(false)); expect(open).not.toHaveBeenCalled(); expect(observers).toHaveLength(0);
  await render(view(true)); expect(open).not.toHaveBeenCalled();
  await act(async () => observers[0]!.notify(true)); expect(open).toHaveBeenCalledOnce();
  expect(box.textContent).toBe("Post body");
  await act(async () => observers[0]!.notify(false)); expect(box.textContent).toBe("Post body");
});
it("works with manual pagination and opens content when IntersectionObserver is unavailable", async () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  const more = vi.fn().mockResolvedValue(undefined);
  await render(<><DeferredFeedItem active><p>Readable</p></DeferredFeedItem><FeedLoadMore active hasMore loading={false} more={more}/></>);
  expect(box.textContent).toContain("Readable");
  await act(async () => box.querySelector("button")!.click()); expect(more).toHaveBeenCalledOnce();
});
