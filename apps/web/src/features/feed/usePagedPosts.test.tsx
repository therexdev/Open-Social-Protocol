import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PostView } from "../../api/indexer";
import { usePagedPosts } from "./FeedPage";

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { await act(async () => root?.unmount()); container?.remove(); vi.useRealTimers(); });

it.each(["online", "timer"])("recovers a failed initial post load on %s without navigation", async trigger => {
  vi.useFakeTimers();
  const load = vi.fn().mockRejectedValueOnce(new Error("temporary outage")).mockResolvedValue({ items: [{ postId: "recovered-post" } as PostView], nextCursor: null });
  function View() {
    const posts = usePagedPosts(load, [load]);
    return <div>{posts.error ?? posts.items.map(p => p.postId).join(",")}</div>;
  }
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root!.render(<View />));
  expect(container.textContent).toBe("temporary outage");
  await act(async () => {
    if (trigger === "online") window.dispatchEvent(new Event("online"));
    else await vi.advanceTimersByTimeAsync(15_000);
  });
  expect(container.textContent).toBe("recovered-post");
  expect(load).toHaveBeenCalledTimes(2);
});

it("appends one page at a time, retries the failed cursor and keeps the scrolled feed on quiet updates", async () => {
  const post = (postId: string) => ({ postId } as PostView);
  const load = vi.fn()
    .mockResolvedValueOnce({ items: [post("one"), post("two")], nextCursor: "older" })
    .mockRejectedValueOnce(new Error("temporary outage"))
    .mockResolvedValueOnce({ items: [post("two"), post("three")], nextCursor: "oldest" })
    .mockResolvedValueOnce({ items: [post("new"), post("one")], nextCursor: "ignored-head-cursor" });
  let feed!: ReturnType<typeof usePagedPosts>;
  function View() { feed = usePagedPosts(load, [load]); return <div>{feed.items.map(p => p.postId).join(",")}</div>; }
  container = document.createElement("div"); root = createRoot(container);
  await act(async () => root!.render(<View/>));
  await act(async () => { await Promise.all([feed.more(), feed.more()]); });
  expect(load).toHaveBeenCalledTimes(2); expect(feed.error).toBe("temporary outage");
  expect(container.textContent).toBe("one,two");
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(load.mock.calls[2]).toEqual(["older"]); expect(feed.error).toBeUndefined();
  expect(container.textContent).toBe("one,two,three");
  await act(async () => feed.refresh(true));
  expect(container.textContent).toBe("new,one,two,three");
  expect(feed.hasMore).toBe(true);
});

it("does not let an old page completion unlock duplicate requests on the new account", async () => {
  const page = (id: string, cursor: string | null) => ({ items: [{ postId: id } as PostView], nextCursor: cursor });
  let finishOld!: (value: ReturnType<typeof page>) => void, finishNew!: (value: ReturnType<typeof page>) => void;
  const old = vi.fn().mockResolvedValueOnce(page("old-head", "old-cursor")).mockImplementation(() => new Promise(r => { finishOld = r; }));
  const next = vi.fn().mockResolvedValueOnce(page("new-head", "new-cursor")).mockImplementation(() => new Promise(r => { finishNew = r; }));
  let feed!: ReturnType<typeof usePagedPosts>;
  function View({ account }: { account: string }) { feed = usePagedPosts(account === "old" ? old : next, [account]); return <div>{feed.items.map(p => p.postId)}</div>; }
  container = document.createElement("div"); root = createRoot(container);
  await act(async () => root!.render(<View account="old"/>));
  let oldRequest!: Promise<void>, newRequest!: Promise<void>;
  await act(async () => { oldRequest = feed.more(); });
  await act(async () => root!.render(<View account="new"/>));
  await act(async () => { newRequest = feed.more(); });
  await act(async () => { finishOld(page("stale", null)); await oldRequest; });
  await act(async () => { void feed.more(); }); expect(next).toHaveBeenCalledTimes(2);
  await act(async () => { finishNew(page("new-tail", null)); await newRequest; });
  expect(container.textContent).toBe("new-headnew-tail");
});
