import { expect, it, vi } from "vitest";
import { LIFECYCLE } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { loadImagePage } from "./imageFeed";
const post = (id: string, changes: Partial<PostView> = {}) => ({ postId: id, audience: 0, state: LIFECYCLE.ACTIVE, replyTo: "", media: [], ...changes }) as PostView;
const media = [{ mime: "image/png", locations: ["osp-photo://archive/image"] }] as PostView["media"];
it("finds older image posts while excluding video-only, deleted and reply posts", async () => {
  const load = vi.fn().mockResolvedValueOnce({ items: [post("video", { media: [{ mime: "video/mp4", locations: ["osp-file:test"] }] as PostView["media"] })], nextCursor: "older" }).mockResolvedValueOnce({ items: [post("image", { media }), post("deleted", { media, state: LIFECYCLE.DELETED }), post("reply", { media, replyTo: "parent" })], nextCursor: "next" });
  expect(await loadImagePage(load, { scope: "public" })).toEqual({ items: [post("image", { media })], nextCursor: "next" });
});
it("keeps private envelopes for local audience checks only with a viewer", async () => {
  const load = vi.fn().mockResolvedValue({ items: [post("private", { audience: 1 })], nextCursor: null });
  expect((await loadImagePage(load, {})).items).toEqual([]);
  expect((await loadImagePage(load, { scope: "friends", viewer: "me" })).items).toHaveLength(1);
  load.mockClear(); expect((await loadImagePage(load, { scope: "friends" })).items).toEqual([]); expect(load).not.toHaveBeenCalled();
});
it("bounds scans of empty pages and stops repeated cursors", async () => {
  const load = vi.fn(async () => ({ items: [], nextCursor: String(load.mock.calls.length) }));
  expect((await loadImagePage(load, {})).nextCursor).toBe("5"); expect(load).toHaveBeenCalledTimes(5);
  load.mockResolvedValue({ items: [], nextCursor: "repeat" }); expect((await loadImagePage(load, { cursor: "repeat" })).nextCursor).toBeNull();
});
