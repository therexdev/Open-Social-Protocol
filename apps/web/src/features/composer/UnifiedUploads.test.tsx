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
vi.mock("./archivePhoto", () => ({ prepareArchivedPhoto: (_bytes: unknown, _protocol: unknown, encrypted: boolean) => ({ url: `osp-photo://photo/${++h.preview}`, mime: "image/jpeg", size: 2, contentHash: new Uint8Array(32), ...(encrypted && { encryption: { key: "secret", nonce: "nonce" } }) }) }));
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
  expect(box.querySelectorAll(".composer-photo")).toHaveLength(3);
  expect(box.querySelector("audio[controls]")).toBeTruthy(); expect(box.querySelector("video[controls]")).toBeTruthy();
  expect(h.upload).toHaveBeenCalledTimes(2);
  expect(h.read.mock.calls.map(c => c[2])).toEqual(["voice", "video"]);
  for (const call of h.upload.mock.calls) expect(call[3]).toBe(true);
  expect(box.querySelector<HTMLSelectElement>("select")!.disabled).toBe(true);
  expect(box.querySelector('[role="textbox"]')?.getAttribute("aria-required")).toBe("false");
  const post = box.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(post.disabled).toBe(false);
  const remove = [...box.querySelectorAll("button")].find(b => b.textContent === "Remove attachment 2")!;
  await act(async () => remove.click());
  expect(box.querySelectorAll(".composer-photo")).toHaveLength(2); expect(box.querySelector("audio")).toBeNull();
});
it("carries a feed selection through StrictMode exactly once", async () => {
  const initialFiles = [file("podcast.mp3", "audio/mpeg")];
  await act(async () => root.render(<StrictMode><ComposerForm initialFiles={initialFiles}/></StrictMode>));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(h.read).toHaveBeenCalledOnce(); expect(h.upload).toHaveBeenCalledOnce();
  expect(box.querySelectorAll(".composer-photo")).toHaveLength(1);
  expect(h.upload.mock.calls[0]![3]).toBe(false);
});
it("keeps earlier attachments after a failed file, reports the error, and permits retry", async () => {
  await act(async () => root.render(<ComposerForm/>));
  h.upload.mockRejectedValueOnce(Error("Upload interrupted"));
  await choose([file("photo.png", "image/png"), file("movie.mp4", "video/mp4")]);
  expect(box.querySelectorAll(".composer-photo")).toHaveLength(1);
  expect(box.querySelector('[role="alert"]')?.textContent).toContain("Upload interrupted");
  await choose([file("movie.mp4", "video/mp4")]);
  expect(box.querySelectorAll(".composer-photo")).toHaveLength(2);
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
  expect(box.querySelectorAll(".composer-photo")).toHaveLength(1);
  expect(h.upload).toHaveBeenCalledTimes(2);
});
it("rejects unsupported files without losing existing attachments", async () => {
  await act(async () => root.render(<ComposerForm/>));
  await choose([file("photo.png", "image/png")]);
  await choose([file("document.pdf", "application/pdf")]);
  expect(box.querySelectorAll(".composer-photo")).toHaveLength(1);
  expect(box.querySelector('[role="alert"]')?.textContent).toContain("Choose an image, video, or audio");
  expect(h.upload).not.toHaveBeenCalled();
});
