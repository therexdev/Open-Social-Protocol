import { expect, it, vi } from "vitest";
import { LIFECYCLE } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { loadVideoPage } from "./videoFeed";
const post = (id: string, changes: Partial<PostView> = {}) => ({ postId: id, audience: 0, state: LIFECYCLE.ACTIVE, replyTo: "", media: [], ...changes }) as PostView;
const media = [{ mime: "video/mp4", locations: ["osp-file:https://media.example/video"] }] as PostView["media"];
it("skips text/image-only pages and returns video posts without opening their content", async () => {
  const load = vi.fn().mockResolvedValueOnce({ items: [post("text")], nextCursor: "older" }).mockResolvedValueOnce({ items: [post("video", { media }), post("deleted", { media, state: LIFECYCLE.DELETED }), post("reply", { media, replyTo: "parent" })], nextCursor: null });
  expect(await loadVideoPage(load, { scope: "public" })).toEqual({ items: [post("video", { media })], nextCursor: null });
  expect(load).toHaveBeenLastCalledWith({ scope: "public", media:"video", cursor: "older", limit: 60, deferContent: true });
});
it("only considers private envelopes with an unlocked viewer and does not request a locked friends feed", async () => {
  const load = vi.fn().mockResolvedValue({ items: [post("private", { audience: 1 })], nextCursor: null });
  expect((await loadVideoPage(load, { scope: "public" })).items).toEqual([]);
  expect((await loadVideoPage(load, { scope: "friends", viewer: "me" })).items).toHaveLength(1);
  load.mockClear();
  expect(await loadVideoPage(load, { scope: "friends" })).toEqual({ items: [], nextCursor: null });
  expect(load).not.toHaveBeenCalled();
});
it("bounds empty scanning and stops repeated cursors", async () => {
  const load = vi.fn(async () => ({ items: [post("text")], nextCursor: String(load.mock.calls.length) }));
  expect(await loadVideoPage(load, {})).toEqual({ items: [], nextCursor: "5" });
  expect(load).toHaveBeenCalledTimes(5);
  load.mockResolvedValue({ items: [], nextCursor: "repeat" });
  expect((await loadVideoPage(load, { cursor: "repeat" })).nextCursor).toBeNull();
});

it("publishes a first video immediately while preparing the next ones", async () => {
  let finish!: (value: {items: PostView[]; nextCursor: null}) => void;
  const pending = new Promise(resolve => { finish = resolve; });
  const load = vi.fn().mockResolvedValueOnce({items:[post("one", {media})], nextCursor:"two"}).mockReturnValueOnce(pending);
  const progress = vi.fn(), result = loadVideoPage(load, {}, progress);
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  expect(progress).toHaveBeenCalledWith([post("one", {media})]);
  finish({items:[post("two", {media}), post("three", {media})],nextCursor:null});
  expect((await result).items.map(p=>p.postId)).toEqual(["one","two","three"]);
});
