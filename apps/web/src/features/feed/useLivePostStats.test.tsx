import { useRef } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PostView } from "../../api/indexer";
import { useLivePostStats } from "./useLivePostStats";

const f = vi.hoisted(() => ({ account: "alice", indexer: { configured: true, post: vi.fn(), watchPrivateUpdates: vi.fn() } }));
vi.mock("../../api/services", () => ({ useServices: () => ({ indexer: f.indexer }) }));
vi.mock("../../vault/context", () => ({ useVault: (pick: (s: any) => unknown) => pick({ status: "unlocked", account: f.account }) }));
let root: Root, container: HTMLDivElement, changed: () => void;
const post = { postId: "older-page", reactions: { total: 0, byType: {} }, replyCount: 0 } as PostView;
function View() { const host = useRef<HTMLElement>(null), live = useLivePostStats(post, host); return <article ref={host}>{live.reactions.total} reactions, {live.replyCount} replies, {live.appreciationEarned ?? "0"} earned</article>; }
beforeEach(() => {
  f.account = "alice"; f.indexer.post.mockReset(); f.indexer.watchPrivateUpdates.mockImplementation(fn => { changed = fn; return () => {}; });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
it("updates counts on an older visible card, survives outages, and clears removed reactions without reloading", async () => {
  f.indexer.post.mockResolvedValue(post); await act(async () => root.render(<View/>));
  f.indexer.post.mockResolvedValue({ ...post, reactions: { total: 2, byType: { 1: 2 } }, replyCount: 3, appreciationEarned: "50000000" });
  await act(async () => changed()); expect(container.textContent).toBe("2 reactions, 3 replies, 50000000 earned");
  f.indexer.post.mockRejectedValue(new Error("offline")); await act(async () => changed());
  expect(container.textContent).toBe("2 reactions, 3 replies, 50000000 earned");
  f.indexer.post.mockResolvedValue(post); await act(async () => changed());
  expect(container.textContent).toBe("0 reactions, 0 replies, 0 earned");
});
it("ignores a late count response from the previous account", async () => {
  let finish!: (value: PostView) => void;
  f.indexer.post.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(post);
  await act(async () => root.render(<View/>)); f.account = "bob";
  await act(async () => root.render(<View/>));
  await act(async () => finish({ ...post, replyCount: 99 }));
  expect(container.textContent).toBe("0 reactions, 0 replies, 0 earned");
  expect(f.indexer.post).toHaveBeenLastCalledWith("older-page", "bob");
});
