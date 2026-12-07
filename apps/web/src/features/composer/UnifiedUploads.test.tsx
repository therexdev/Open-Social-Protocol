import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeAll, beforeEach, afterEach, expect, it, vi } from "vitest";
import { AUDIENCE } from "@osp/sdk";
import { ComposerForm } from "./ComposerForm";
import { loadRichPostEditor } from "./LazyRichPostEditor";

const h = vi.hoisted(() => ({ session: { identity: { account: "uploader", signer: {} } },
  read: vi.fn(), upload: vi.fn(), photo: vi.fn(), poster: vi.fn(), start: vi.fn(), preview: 0 }));
vi.mock("../../vault/context", () => ({ useVault: (select: any) => select({ account: "uploader", session: h.session }), useVaultStore: () => ({ getState: () => ({ session: h.session }) }) }));
vi.mock("../../api/services", () => {
  const services = { resolved: { deployment: { economy: "token-free" }, payment: "sponsor-only", network: "mainnet" }, protocol: {}, indexer: { configured: false } };
  return { useServices: () => services, useOptionalServices: () => services };
});
vi.mock("../session", () => ({ useCanAct: () => ({ ok: true }) }));
vi.mock("./usePublish", () => ({ usePublish: () => ({ ready: true, start: h.start }) }));
vi.mock("../../api/mediaStorage", () => ({ usesExternalMedia: () => true }));
vi.mock("@osp/sdk", async original => ({ ...await original<typeof import("@osp/sdk")>(), requirePhotoLibrary: vi.fn() }));
vi.mock("./preparePhoto", async original => ({ ...await original<typeof import("./preparePhoto")>(), preparePhotoWithPreview: async (...args: any[]) => ({ bytes: await h.photo(...args) }) }));
vi.mock("./archivePhoto", () => ({ stagePhoto: async (media:unknown)=>media, prepareArchivedPhoto: (_bytes: unknown, _protocol: unknown, encrypted: boolean) => ({ url: `osp-photo://photo/${++h.preview}`, mime: "image/jpeg", size: 2, contentHash: new Uint8Array(32), ...(encrypted && { encryption: { key: "secret", nonce: "nonce" } }) }) }));
vi.mock("../media/MediaCapture", async original => ({ ...await original<typeof import("../media/MediaCapture")>(), readRecording: h.read }));
vi.mock("../media/hostedRecording", () => ({ uploadHostedRecording: h.upload }));
vi.mock("../media/videoPoster", () => ({ createVideoPoster: h.poster }));
let root: Root, box: HTMLDivElement;
beforeAll(async () => { await loadRichPostEditor(); });
beforeEach(() => {
  h.read.mockReset().mockImplementation(async (file: File) => ({ file, mime: file.type || "audio/mpeg", durationMs: 4000 }));
  h.upload.mockReset().mockImplementation(async (value: { file: File; mime: string }, _ctx: unknown, _owner: string, encrypted: boolean) => ({ url: `osp-file:https://media.test/${value.file.name}`, mime: value.mime, durationMs: 4000, size: 2, contentHash: new Uint8Array(32), ...(encrypted && { encryption: { key: "secret", nonce: "nonce" } }) }));
  h.photo.mockReset().mockResolvedValue(new Uint8Array([1, 2])); h.poster.mockReset().mockResolvedValue(undefined); h.start.mockReset();
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:preview-${++h.preview}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.restoreAllMocks(); });
const input = () => box.querySelector<HTMLInputElement>('[aria-label="Choose post attachments"]')!;
async function choose(files: File[]) { await act(async () => { Object.defineProperty(input(), "files", { configurable: true, value: files }); input().dispatchEvent(new Event("change", { bubbles: true })); }); }
const file = (name: string, type: string) => new File(["bytes"], name, { type });
it("adds images, audio and video together, retaining caption and friends encryption", async () => {
  await act(async () => root.render(<ComposerForm defaultAudience={AUDIENCE.FRIENDS}/>));
  await choose([file("photo.jpg", "image/jpeg"), file("song.mp3", "audio/mpeg"), file("movie.mp4", "video/mp4")]);
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(3);
  expect(box.querySelector("audio[controls]")).toBeNull(); expect(box.querySelector("video[controls]")).toBeNull(); // Main composer stays compact.
  expect(h.upload).toHaveBeenCalledTimes(2);
  expect(h.read.mock.calls.map(c => c[2])).toEqual(["voice", "video"]);
  for (const call of h.upload.mock.calls) expect(call[3]).toBe(true);
  expect(box.querySelector<HTMLSelectElement>("select")!.disabled).toBe(true);
  expect(box.querySelector('[role="textbox"]')?.getAttribute("aria-required")).toBe("false");
  const post = box.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(post.disabled).toBe(false);
  expect(box.querySelector("textarea[rows=3]")).toBeNull();
  await act(async()=>[...box.querySelectorAll("button")].find(b=>b.textContent==="Edit Media")!.click());
  expect(document.body.querySelector("audio[controls]")).toBeTruthy();expect(document.body.querySelector("video[controls]")).toBeTruthy();
  const remove = document.body.querySelector<HTMLButtonElement>('[aria-label="Remove media 2"]')!;
  await act(async () => remove.click());
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(2); expect(box.querySelector("audio")).toBeNull();
});
it("carries a feed selection through StrictMode exactly once", async () => {
  const initialFiles = [file("podcast.mp3", "audio/mpeg")];
  await act(async () => root.render(<StrictMode><ComposerForm initialFiles={initialFiles}/></StrictMode>));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(h.read).toHaveBeenCalledOnce(); expect(h.upload).toHaveBeenCalledOnce();
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(1);
  expect(h.upload.mock.calls[0]![3]).toBe(false);
});
it("keeps earlier attachments after a failed file, reports the error, and permits retry", async () => {
  await act(async () => root.render(<ComposerForm/>));
  h.upload.mockRejectedValueOnce(Error("Upload interrupted"));
  await choose([file("photo.png", "image/png"), file("movie.mp4", "video/mp4")]);
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(1);
  expect(box.querySelector('[role="alert"]')?.textContent).toContain("Upload interrupted");
  await choose([file("movie.mp4", "video/mp4")]);
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(2);
});
it("cancels an upload without appending the late result or blocking the next selection", async () => {
  await act(async () => root.render(<ComposerForm/>));
  let finish!: (value: unknown) => void;
  h.upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await choose([file("first.mp3", "audio/mpeg")]);
  expect(box.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  await act(async () => [...box.querySelectorAll("button")].find(b => b.textContent === "Cancel upload")!.click());
  await choose([file("second.mp3", "audio/mpeg")]);
  await act(async () => finish({ url: "osp-file:https://media.test/first.mp3", mime: "audio/mpeg", size: 2, contentHash: new Uint8Array(32) }));
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(1);
  expect(h.upload).toHaveBeenCalledTimes(2);
});
it("rejects unsupported files without losing existing attachments", async () => {
  await act(async () => root.render(<ComposerForm/>));
  await choose([file("photo.png", "image/png")]);
  await choose([file("document.pdf", "application/pdf")]);
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(1);
  expect(box.querySelector('[role="alert"]')?.textContent).toContain("Choose an image, video, or audio");
  expect(h.upload).not.toHaveBeenCalled();
});

it("keeps fifty uploads in the normal composer with three previews, a remaining count and one Edit Media action", async () => {
  await act(async () => root.render(<ComposerForm/>));
  await choose(Array.from({ length: 50 }, (_,i) => file(`photo-${i}.jpg`, "image/jpeg")));
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(3);
  expect(box.querySelector(".composer-media-more")?.textContent).toBe("+47");
  expect(box.querySelector(".composer-media-heading")?.textContent).toContain("50 attachments");
  expect(document.querySelector(".media-edit-dialog")).toBeNull();
  expect(box.querySelector("textarea,input[aria-label^='Caption']")).toBeNull();
  expect(box.textContent).not.toContain("Descriptions are optional");
  expect(box.querySelectorAll('.composer-media-strip button')).toHaveLength(0);
  expect([...box.querySelectorAll("button")].filter(button => button.textContent === "Edit Media")).toHaveLength(1);
  expect(box.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
});

it("edits individual captions only in the separate media feed and keeps the post text and media identities", async () => {
  await act(async () => root.render(<ComposerForm/>));
  await choose([file("first.jpg", "image/jpeg"), file("second.jpg", "image/jpeg")]);
  const editor = (box.querySelector('.tiptap') as HTMLElement & { editor: import("@tiptap/react").Editor }).editor;
  await act(async () => { editor.commands.setContent("My collection post", { contentType: "markdown" }); });
  const editButton = [...box.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Edit Media")!;
  editButton.focus();
  await act(async () => editButton.click());
  const dialog = document.querySelector<HTMLDialogElement>(".media-edit-dialog")!;
  expect(dialog.open).toBe(true);
  expect(box.querySelector(".media-edit-item")).toBeNull();
  expect(dialog.querySelectorAll(".media-edit-item")).toHaveLength(2);
  const caption = dialog.querySelector<HTMLTextAreaElement>('[aria-label="Caption for media 2"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(caption,"The second artwork");
    caption.dispatchEvent(new Event("input",{bubbles:true}));
  });
  await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Move media 2 earlier"]')!.click());
  expect(dialog.querySelector<HTMLTextAreaElement>('[aria-label="Caption for media 1"]')!.value).toBe("The second artwork");
  await act(async () => [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Done")!.click());
  expect(document.querySelector(".media-edit-dialog")).toBeNull();
  expect(document.activeElement).toBe(editButton);
  expect(document.body.style.overflow).not.toBe("hidden");
  expect(editor.getMarkdown()).toBe("My collection post");
  h.start.mockImplementation(async request => request.draft);
  await act(async () => box.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  const published = h.start.mock.calls[0]![0].draft;
  expect(published.text).toBe("My collection post");
  const attachments = h.start.mock.calls[0]![0].media;
  expect(attachments.map((item: { caption?: string }) => item.caption)).toEqual(["The second artwork",undefined]);
  expect(attachments[0].id).not.toBe(attachments[1].id);
});

it("returns to ordinary posting after removing all media and does not open the editor on the next upload", async () => {
  await act(async () => root.render(<ComposerForm/>));
  await choose([file("first.jpg", "image/jpeg")]);
  await act(async () => [...box.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Edit Media")!.click());
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Remove media 1"]')!.click());
  expect(document.querySelector(".media-edit-dialog")).toBeNull();
  expect(box.querySelector(".composer-media-summary")).toBeNull();
  await choose([file("next.jpg", "image/jpeg")]);
  expect(document.querySelector(".media-edit-dialog")).toBeNull();
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(1);
});

it("leaves Edit Media without cancelling an upload that is still preparing", async () => {
  await act(async () => root.render(<ComposerForm/>));
  await choose([file("first.jpg", "image/jpeg")]);
  let finish!: (value: unknown) => void;
  h.upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await choose([file("video.mp4", "video/mp4")]);
  await act(async () => [...box.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Edit Media")!.click());
  const dialog = document.querySelector<HTMLDialogElement>(".media-edit-dialog")!;
  expect(dialog.querySelector<HTMLTextAreaElement>("textarea")!.disabled).toBe(true);
  const done = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Done")!;
  expect(done.disabled).toBe(false);
  await act(async () => done.click());
  expect(document.querySelector(".media-edit-dialog")).toBeNull();
  await act(async () => finish({ url: "osp-file:https://media.test/video.mp4", mime: "video/mp4", size: 2, contentHash: new Uint8Array(32) }));
  expect(box.querySelectorAll(".composer-media-thumb")).toHaveLength(2);
  expect(document.querySelector(".media-edit-dialog")).toBeNull();
});
