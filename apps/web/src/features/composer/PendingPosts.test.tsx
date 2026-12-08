import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { PendingPosts } from "./PendingPosts";
import type { DraftRecord } from "../../vault/store";
const mocks = vi.hoisted(() => ({ progress: {} as any, session: undefined as any, remove: vi.fn().mockResolvedValue(undefined) }));
vi.mock("./PublishingProvider", () => ({ usePublishing: () => ({ progress: mocks.progress }) }));
vi.mock("../profile/useProfileName", () => ({ useProfileName: () => "Alex" }));
vi.mock("../session", () => ({ useSession: () => mocks.session }));
vi.mock("./drafts", async original => ({ ...await original<typeof import("./drafts")>(), removeDraft: mocks.remove }));
vi.mock("../../components/Icon", () => ({ Avatar: () => null, Icon: () => null }));
vi.mock("../feed/PostCard", () => ({ audienceLabel: () => "Everyone" }));
let root: Root, box: HTMLDivElement;
afterEach(async () => { await act(async () => root?.unmount()); mocks.session = undefined; mocks.remove.mockReset().mockResolvedValue(undefined); });
it("shows a spinner, confirmed percentage and remaining bytes, then stops spinning on failure", async () => {
  box = document.createElement("div"); root = createRoot(box);
  const draft = { id: "upload", account: "author", state: "submitting", text: "video", audience: 0 } as DraftRecord;
  const show = async (value: DraftRecord) => { await act(async () => root.render(<MemoryRouter><PendingPosts posts={[value]} indexed={[]}/></MemoryRouter>)); };
  mocks.progress = { upload: { stage: "uploading", uploadedBytes: 1048576, totalBytes: 4194304 } };
  await show(draft); expect(box.textContent).toContain("Uploading · 25%"); expect(box.textContent).toContain("1.00 MiB of 4.00 MiB uploaded · 3.00 MiB left");
  expect(box.querySelector(".spinner")).toBeTruthy(); expect(box.querySelector("progress")?.value).toBe(1048576);
  mocks.progress.upload = { stage: "publishing", uploadedBytes: 4194304, totalBytes: 4194304 };
  await show(draft); expect(box.textContent).toContain("Publishing post"); expect(box.textContent).toContain("Upload complete");
  await show({ ...draft, state: "failed", lastError: "Offline" }); expect(box.querySelector(".spinner")).toBeNull(); expect(box.querySelector("progress")).toBeNull(); expect(box.textContent).toContain("Try again");
});
it("explains a blocked comment and links to the earlier post instead of claiming an upload", async () => {
  box = document.createElement("div"); root = createRoot(box); mocks.progress = {};
  const draft = { id: "waiting", account: "author", state: "queued", text: "comment", audience: 0,
    lastError: "Waiting for an earlier post to confirm. Check the posting queue for its status." } as DraftRecord;
  await act(async () => root.render(<MemoryRouter><PendingPosts posts={[draft]} indexed={[]}/></MemoryRouter>));
  expect(box.textContent).toContain("Waiting to send"); expect(box.textContent).toContain(draft.lastError);
  expect(box.textContent).not.toContain("upload");
  expect(box.querySelector('a[href="/compose"]')?.textContent).toBe("View posting queue");
});

it("shows an edit conflict as a compact notice and discards only the selected local edit", async () => {
  box = document.createElement("div"); root = createRoot(box); mocks.progress = {}; mocks.session = {};
  const draft = { id: "saved-edit", account: "author", state: "failed", text: "Unsent changed post body", audience: 0,
    edit: { postId: "original", previousVersion: "old", versionNumber: 2 },
    lastError: "This post changed after the editor opened. Your draft is saved. Open the latest version before editing again." } as DraftRecord;
  await act(async () => root.render(<MemoryRouter><PendingPosts posts={[draft]} indexed={[]}/></MemoryRouter>));
  expect(box.textContent).toContain("Edit not saved"); expect(box.textContent).toContain("newer version");
  expect(box.textContent).not.toContain(draft.text); expect(box.textContent).not.toContain("Try again");
  expect(box.querySelector('a[href="/post/original"]')?.textContent).toBe("Open current post");
  expect(box.querySelector('a[href="/compose?draft=saved-edit"]')?.textContent).toBe("Review saved edit");
  await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent === "Discard edit")!.click());
  expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(mocks.session, draft.id);
});

it("removes a locally failed edit once the exact published payload appears in the feed", async () => {
  box = document.createElement("div"); root = createRoot(box); mocks.session = {};
  const draft = { id: "confirmed-edit", account: "author", state: "failed", text: "Published changes", audience: 0,
    edit: { postId: "original", previousVersion: "old", versionNumber: 2 }, publication: { postId: "original", contentHash: "ours" } } as DraftRecord;
  const post = { postId: "original", versionNumber: 2, contentHash: "ours", versions: [] } as any;
  await act(async () => root.render(<MemoryRouter><PendingPosts posts={[draft]} indexed={[post]}/></MemoryRouter>));
  expect(box.querySelector(".pending-post")).toBeNull();
  expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(mocks.session, draft.id);
});
