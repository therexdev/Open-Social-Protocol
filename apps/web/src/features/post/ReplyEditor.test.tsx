import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { PostView } from "../../api/indexer";
import { ReplyEditor } from "./ReplyEditor";

const fixture = vi.hoisted(() => ({ post: vi.fn(), refresh: undefined as (() => Promise<unknown>) | undefined, viewer: "reader" }));
const indexer = { post: fixture.post };
vi.mock("../../api/services", () => ({ useServices: () => ({ indexer }) }));
vi.mock("../../api/liveUpdates", () => ({ useLiveRefresh: (_source: unknown, refresh: () => Promise<unknown>) => { fixture.refresh = refresh; } }));
vi.mock("../../vault/context", () => ({ useVault: (pick: (state: unknown) => unknown) => pick({ session: { identity: { account: fixture.viewer } } }) }));
vi.mock("./PrivateReply", () => ({ PrivateReply: ({ post, docked }: { post: PostView; docked: boolean }) => <div data-audience={post.audience} data-docked={String(docked)}><input defaultValue="Keep this reply"/></div> }));
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); fixture.post.mockReset(); fixture.viewer = "reader"; });
async function render() {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ReplyEditor postId="comment" active onSubmitted={() => {}} onCancel={() => {}}/>));
}

it("uses the freshly read audience, follows parent changes and retains a draft through a failed status check", async () => {
  fixture.post.mockResolvedValue({ postId: "comment", audience: 2, state: 0 });
  await render();
  expect(fixture.post).toHaveBeenCalledWith("comment", "reader");
  expect(host.querySelector('[data-audience="2"][data-docked="true"]')).not.toBeNull();
  const draft = host.querySelector("input")!; draft.value = "My unsent reply";
  fixture.post.mockRejectedValueOnce(Error("Offline"));
  await act(async () => { await fixture.refresh!(); });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Offline");
  expect(draft.closest("[hidden]")).not.toBeNull();
  fixture.post.mockResolvedValue({ postId: "comment", audience: 1, state: 0 });
  await act(async () => { await fixture.refresh!(); });
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector('[data-audience="1"]')).not.toBeNull();
  expect(host.querySelector("input")).toBe(draft); expect(draft.value).toBe("My unsent reply");
});

it("blocks writing when the current parent is deleted or no longer readable", async () => {
  fixture.post.mockResolvedValue({ postId: "comment", audience: 0, state: 1 });
  await render();
  expect(host.querySelector("input")).toBeNull();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("no longer accepting replies");
  fixture.post.mockResolvedValue(undefined);
  await act(async () => { await fixture.refresh!(); });
  expect(host.querySelector("input")).toBeNull();
});
