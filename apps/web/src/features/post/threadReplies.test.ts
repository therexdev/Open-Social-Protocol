import { expect, it } from "vitest";
import type { PostView } from "../../api/indexer";
import { mergeReplyPage, newReplyThread, nextReplyBranch, threadComments } from "./threadReplies";
const comment = (postId: string, replyTo: string, replyCount = 0, createdAt = "1") => ({ postId, replyTo, replyCount, createdAt } as PostView);

it("places parents before arbitrarily deep replies without duplicating comments", () => {
  let thread = newReplyThread("post");
  const add = (parent: string, items: PostView[]) => { thread = mergeReplyPage(thread, parent, { items, nextCursor: null }); };
  add("post", [comment("a", "post", 1), comment("b", "post", 0, "3")]);
  add("a", [comment("aa", "a", 1)]);
  add("aa", [comment("aaa", "aa", 1)]);
  add("aaa", [comment("aaaa", "aaa")]);
  expect(threadComments(thread).map(post => post.postId)).toEqual(["a", "aa", "aaa", "aaaa", "b"]);
  expect(nextReplyBranch(thread)).toBeUndefined();
});

it("discovers descendants before older pages, keeps page items and stops repeated cursors", () => {
  let thread = newReplyThread("post");
  expect(nextReplyBranch(thread)).toEqual({ parent: "post" });
  thread = mergeReplyPage(thread, "post", { items: [comment("a", "post", 1)], nextCursor: "older" });
  expect(nextReplyBranch(thread)).toEqual({ parent: "a" });
  thread = mergeReplyPage(thread, "a", { items: [comment("aa", "a")], nextCursor: null });
  expect(nextReplyBranch(thread)).toEqual({ parent: "post", cursor: "older" });
  thread = mergeReplyPage(thread, "post", { items: [comment("a", "post", 1), comment("b", "post")], nextCursor: "older" }, "older");
  expect(threadComments(thread).map(post => post.postId)).toEqual(["a", "aa", "b"]);
  expect(nextReplyBranch(thread)).toBeUndefined();
});

it("rejects wrong-parent responses and self cycles and removes unreachable deleted branches", () => {
  let thread = newReplyThread("post");
  thread = mergeReplyPage(thread, "post", { items: [comment("a", "post", 1), comment("foreign", "other"), comment("post", "post")], nextCursor: null });
  thread = mergeReplyPage(thread, "a", { items: [comment("aa", "a"), comment("a", "a"), comment("post", "a")], nextCursor: null });
  expect(threadComments(thread).map(post => post.postId)).toEqual(["a", "aa"]);
  thread = mergeReplyPage(thread, "post", { items: [], nextCursor: null }, undefined, true);
  expect(threadComments(thread)).toEqual([]);
});

it("retains paginated tails and current edits across a live first-page refresh", () => {
  let thread = mergeReplyPage(newReplyThread("post"), "post", { items: [comment("a", "post")], nextCursor: "two" });
  thread = mergeReplyPage(thread, "post", { items: [comment("b", "post")], nextCursor: "three" }, "two");
  thread = mergeReplyPage(thread, "post", { items: [{ ...comment("a", "post"), contentHash: "edited" }, comment("new", "post")], nextCursor: "two" }, undefined, true);
  expect(threadComments(thread).map(post => post.postId)).toEqual(["a", "new", "b"]);
  expect(threadComments(thread)[0]!.contentHash).toBe("edited");
  expect(nextReplyBranch(thread)).toEqual({ parent: "post", cursor: "three" });
});

it("restarts pagination when a completely new head would otherwise skip a gap", () => {
  let thread = mergeReplyPage(newReplyThread("post"), "post", { items: [comment("old", "post")], nextCursor: "old-tail" });
  thread = mergeReplyPage(thread, "post", { items: [comment("older", "post")], nextCursor: null }, "old-tail");
  thread = mergeReplyPage(thread, "post", { items: [comment("new", "post")], nextCursor: "gap" }, undefined, true);
  expect(threadComments(thread).map(post => post.postId)).toEqual(["new"]);
  expect(nextReplyBranch(thread)).toEqual({ parent: "post", cursor: "gap" });
});
