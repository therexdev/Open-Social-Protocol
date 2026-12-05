import { expect, it, vi } from "vitest";
import { LIFECYCLE } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { loadImagePage } from "./imageFeed";
const post = (id: string, changes: Partial<PostView> = {}) => ({ postId: id, audience: 0, state: LIFECYCLE.ACTIVE, replyTo: "", media: [], ...changes }) as PostView;
const media = [{ mime: "image/png", locations: ["osp-photo://archive/image"] }] as PostView["media"];
it("finds older image posts while excluding video-only, deleted and reply posts", async () => {
  const load = vi.fn().mockResolvedValueOnce({ items: [post("video", { media: [{ mime: "video/mp4", locations: ["osp-file:test"] }] as PostView["media"] })], nextCursor: "older" }).mockResolvedValueOnce({ items: [post("image", { media }), post("deleted", { media, state: LIFECYCLE.DELETED }), post("reply", { media, replyTo: "parent" })], nextCursor: null });
  expect(await loadImagePage(load, { scope: "public" })).toEqual({ items: [post("image", { media })], nextCursor: null });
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

it("fills a batch from sparse pages without losing extra images or the next cursor", async () => {
  const load = vi.fn(async () => ({ items: [post(String(load.mock.calls.length), { media })], nextCursor: String(load.mock.calls.length) }));
  const page = await loadImagePage(load, {});
  expect(page.items).toHaveLength(5); expect(load).toHaveBeenCalledTimes(5); expect(page.nextCursor).toBe("5");
  const dense = vi.fn().mockResolvedValueOnce({items:[post("one", {media})],nextCursor:"two"}).mockResolvedValueOnce({items:Array.from({length:8}, (_,i)=>post(`image-${i}`, {media})),nextCursor:"three"});
  const result = await loadImagePage(dense, {}); expect(result.items).toHaveLength(9); expect(result.nextCursor).toBe("three"); expect(dense).toHaveBeenCalledTimes(2);
});
it("reveals the first images before a later page finishes", async () => {
  let finish!: (page: { items: PostView[]; nextCursor: null }) => void;
  const later = new Promise<{ items: PostView[]; nextCursor: null }>(resolve => { finish = resolve; });
  const load = vi.fn().mockResolvedValueOnce({ items: [post("first", { media })], nextCursor: "older" }).mockReturnValueOnce(later);
  const progress = vi.fn(), result = loadImagePage(load, {}, progress);
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  expect(progress).toHaveBeenCalledWith([post("first", { media })]);
  finish({ items: [post("second", { media })], nextCursor: null });
  expect((await result).items.map(p => p.postId)).toEqual(["first", "second"]);
});
