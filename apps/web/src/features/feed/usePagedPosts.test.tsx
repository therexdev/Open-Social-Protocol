import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PostView } from "../../api/indexer";
import type { IndexerClient } from "../../api/indexer";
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
  expect(load.mock.calls[2]).toEqual(["older", expect.any(Function)]); expect(feed.error).toBeUndefined();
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

it("updates from remote wakeups, buffers new posts while reading, and keeps pagination connected after a large gap", async () => {
  let changed!: () => void;
  const indexer = { configured: true, watchPrivateUpdates: (fn: () => void) => { changed = fn; return () => {}; } } as IndexerClient;
  const item = (postId: string, replyCount = 0) => ({ postId, replyCount } as PostView);
  const load = vi.fn().mockResolvedValue({ items: [item("one"), item("two")], nextCursor: "older" });
  let reading = true, feed!: ReturnType<typeof usePagedPosts<PostView>>;
  function View() { feed = usePagedPosts<PostView>(load, [load], { indexer, deferNew: () => reading }); return <>{feed.items.map(p => `${p.postId}:${p.replyCount},`)}</>; }
  container = document.createElement("div"); root = createRoot(container);
  await act(async () => root!.render(<View/>));
  load.mockResolvedValue({ items: [item("new"), item("one", 3)], nextCursor: "new-older" });
  await act(async () => changed());
  expect(container.textContent).toBe("one:3,two:0,"); expect(feed.newCount).toBe(1);
  expect(feed.loading).toBe(false);
  reading = false; await act(async () => changed());
  expect(container.textContent).toBe("new:0,one:3,two:0,"); expect(feed.newCount).toBe(0);
  load.mockResolvedValue({ items: [item("newer")], nextCursor: "gap" });
  await act(async () => changed()); await act(async () => feed.more());
  expect(load.mock.calls.at(-1)).toEqual(["gap", expect.any(Function)]);
});

it("shows progressive candidates immediately and ignores stale account progress", async () => {
  const item = (postId: string) => ({ postId } as PostView);
  let progress!: (items: PostView[]) => void, finish!: (page: { items: PostView[]; nextCursor: null }) => void;
  const old = vi.fn((_cursor, publish) => { progress = publish; return new Promise<{ items: PostView[]; nextCursor: null }>(resolve => { finish = resolve; }); });
  const next = vi.fn().mockResolvedValue({ items: [item("new-account")], nextCursor: null });
  function View({ account }: { account: string }) { const feed = usePagedPosts(account === "old" ? old : next, [account]); return <>{feed.items.map(p => p.postId).join(",")}</>; }
  container = document.createElement("div"); root = createRoot(container);
  await act(async () => root!.render(<View account="old"/>));
  await act(async () => progress([item("first-image")])); expect(container.textContent).toBe("first-image");
  await act(async () => root!.render(<View account="new"/>));
  await act(async () => { progress([item("stale-image")]); finish({ items: [item("stale-final")], nextCursor: null }); });
  expect(container.textContent).toBe("new-account");
});
