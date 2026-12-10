import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Page, PostView } from "../../api/indexer";
import type { PostCardProps } from "../feed/PostCard";
import type { DraftRecord } from "../../vault/store";
import { CommentThread } from "./CommentThread";

const fixture = vi.hoisted(() => ({ replies: vi.fn(), viewer: "reader", posts: [] as DraftRecord[] }));
const indexer = { replies: fixture.replies, configured: false };
vi.mock("../../api/services", () => ({ useServices: () => ({ indexer }) }));
vi.mock("../../vault/context", () => ({ useVault: (pick: (state: unknown) => unknown) => pick({ session: { identity: { account: fixture.viewer } } }) }));
vi.mock("../profile/useProfileName", () => ({ useProfileName: (account: string) => account }));
vi.mock("../composer/PublishingProvider", () => ({ usePublishing: () => ({ posts: fixture.posts }) }));
vi.mock("../composer/PendingPosts", () => ({ PendingPosts: () => null }));
vi.mock("../feed/usePostContent", () => ({ usePostContent: (post: PostView) => ({ status: "plain", content: { text: `Text ${post.postId}`, media: [] } }) }));
vi.mock("../feed/PostCard", () => ({ PostCard: ({ post, comment }: PostCardProps) => <article data-comment={post.postId}>{comment?.reference}<p>{post.postId}</p><button onClick={comment?.onReply}>Reply to {post.postId}</button><button onClick={comment?.onReplies}>Replies to {post.postId}</button></article> }));
const post = (postId: string, replyTo: string, replyCount = 0) => ({ postId, replyTo, replyCount, author: `Author ${postId}`, createdAt: "1" } as PostView);
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); fixture.replies.mockReset(); fixture.viewer = "reader"; fixture.posts = []; });
const click = async (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === label)!.click());
async function render(replyCount = 1) {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  const onReply = vi.fn(), jump = vi.fn();
  await act(async () => root.render(<CommentThread post={post("main", "feed", replyCount)} onReply={onReply} jump={jump} onChanged={() => {}}/>));
  return { onReply, jump };
}

it("previews one reply, expands all depths as siblings, jumps to the actual parent and replies to its original id", async () => {
  fixture.replies.mockImplementation(async (id: string) => ({ items: id === "main" ? [post("a", id, 1)] : id === "a" ? [post("b", id, 1)] : id === "b" ? [post("c", id)] : [], nextCursor: null }));
  const { jump, onReply } = await render();
  expect(fixture.replies).toHaveBeenCalledWith("main", { viewer: "reader", limit: 1 });
  expect(host.querySelector(".comment-thread-preview")?.textContent).toContain("Text a");
  expect(host.querySelector(".comment-thread-children")?.hasAttribute("hidden")).toBe(true);
  await act(async () => host.querySelector<HTMLButtonElement>(".comment-thread-preview")!.click());
  expect([...host.querySelectorAll(".comment-thread-children > .comment-anchor")].map(el => el.querySelector("article")?.getAttribute("data-comment"))).toEqual(["a", "b", "c"]);
  expect(host.querySelectorAll(".comment-thread-children .comment-thread-children")).toHaveLength(0);
  await act(async () => host.querySelector<HTMLButtonElement>('#conversation-comment-c .comment-reply-reference')!.click());
  expect(jump).toHaveBeenCalledWith("b");
  await click("Reply to c"); expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ postId: "c", replyTo: "b" }));
  await act(async () => host.querySelector<HTMLButtonElement>(".comment-thread-preview")!.click());
  expect(host.querySelector(".comment-thread-children")?.hasAttribute("hidden")).toBe(true);
});

it("retains partial replies after failure and retries at the failed parent", async () => {
  let fail = true;
  fixture.replies.mockImplementation(async (id: string) => {
    if (id === "a" && fail) throw Error("Temporarily offline");
    return { items: id === "main" ? [post("a", id, 1)] : id === "a" ? [post("b", id)] : [], nextCursor: null };
  });
  await render(); await click("Replies to main");
  expect(host.querySelector('[data-comment="a"]')).not.toBeNull();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Temporarily offline");
  fail = false; await click("Retry replies");
  expect(host.querySelector('[data-comment="b"]')).not.toBeNull();
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it("limits each expansion to four branch requests and allows the next batch explicitly", async () => {
  fixture.replies.mockImplementation(async (id: string) => ({ items: [post(id === "main" ? "0" : String(Number(id) + 1), id, 1)], nextCursor: null }));
  await render(); fixture.replies.mockClear();
  await click("Replies to main");
  expect(fixture.replies).toHaveBeenCalledTimes(4);
  expect(host.querySelectorAll(".comment-thread-children > .comment-anchor")).toHaveLength(4);
  await click("Load more replies in this thread");
  expect(fixture.replies).toHaveBeenCalledTimes(8);
  expect(host.querySelectorAll(".comment-thread-children > .comment-anchor")).toHaveLength(8);
});

it("refreshes cached replies when reopened", async () => {
  let items = [post("a", "main")];
  fixture.replies.mockImplementation(async () => ({ items, nextCursor: null }));
  await render(); await click("Replies to main");
  await click("Replies to main");
  items = [...items, post("new", "main")];
  await click("Replies to main");
  expect(host.querySelector('[data-comment="new"]')).not.toBeNull();
});

it("checks a newly replied-to leaf immediately instead of waiting for its cached reply count", async () => {
  let sent = false;
  fixture.replies.mockImplementation(async (id: string) => ({ items: id === "main" ? [post("leaf", id)] : sent && id === "leaf" ? [post("new", id)] : [], nextCursor: null }));
  await render(); await click("Replies to main"); fixture.replies.mockClear();
  sent = true; fixture.posts = [{ replyTo: "leaf" } as DraftRecord];
  await act(async () => root.render(<CommentThread post={post("main", "feed", 1)} onReply={() => {}} jump={() => {}} onChanged={() => {}} revision={1}/>));
  expect(fixture.replies).toHaveBeenCalledWith("leaf", expect.objectContaining({ viewer: "reader" }));
  expect(host.querySelector('[data-comment="new"]')).not.toBeNull();
});

it("ignores an old viewer's in-flight private reply results", async () => {
  let finish!: (page: Page<PostView>) => void;
  fixture.replies.mockImplementation((_id: string, query: { limit: number }) => query.limit === 1 ? Promise.resolve({ items: [], nextCursor: null }) : new Promise<Page<PostView>>(resolve => { finish = resolve; }));
  await render(); await click("Replies to main");
  fixture.viewer = "new-reader";
  fixture.replies.mockResolvedValue({ items: [], nextCursor: null });
  await act(async () => root.render(<CommentThread post={post("main", "feed", 1)} onReply={() => {}} jump={() => {}} onChanged={() => {}}/>));
  await act(async () => finish({ items: [post("old-private-reply", "main")], nextCursor: null }));
  expect(host.textContent).not.toContain("old-private-reply");
});
