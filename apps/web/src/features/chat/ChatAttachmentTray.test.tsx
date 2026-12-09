import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatAttachment } from "@osp/sdk";
import { ChatAttachmentTray } from "./ChatAttachmentTray";
import type { ChatService } from "./service";

let host: HTMLDivElement, root: Root;
const create = vi.fn(), revoke = vi.fn(), download = vi.fn(), remove = vi.fn();
const service = { attachment: download } as unknown as ChatService;
const image = { id: "image", name: "photo.png", mime: "image/png", size: 5 } as ChatAttachment;
const video = { ...image, id: "video", name: "clip.mp4", mime: "video/mp4" };
const descriptors = ["createObjectURL", "revokeObjectURL"].map(name => Object.getOwnPropertyDescriptor(URL, name));
beforeEach(() => {
  vi.clearAllMocks(); create.mockImplementation(() => `blob:preview-${create.mock.calls.length}`);
  download.mockResolvedValue(new Blob(["restored"], { type: "image/png" }));
  Object.defineProperties(URL, { createObjectURL: { configurable: true, value: create }, revokeObjectURL: { configurable: true, value: revoke } });
  vi.stubGlobal("IntersectionObserver", undefined);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  ["createObjectURL", "revokeObjectURL"].forEach((name, index) => { const descriptor = descriptors[index]; if (descriptor) Object.defineProperty(URL, name, descriptor); else Reflect.deleteProperty(URL, name); });
});
const show = async (attachments: ChatAttachment[], sources = new Map<string, File>()) => {
  await act(async () => root.render(<ChatAttachmentTray attachments={attachments} uploads={[]} sources={sources} service={service} onRemove={remove}/>));
};

it("shows local image and video thumbnails without downloading the uploads again", async () => {
  const sources = new Map([[image.id, new File(["image"], image.name, { type: image.mime })], [video.id, new File(["video"], video.name, { type: video.mime })]]);
  await show([image, video], sources);
  expect(download).not.toHaveBeenCalled(); expect(create).toHaveBeenCalledTimes(2);
  expect(host.querySelector('img')?.getAttribute("src")).toMatch(/^blob:preview/);
  expect(host.querySelector('video')?.getAttribute("src")).toMatch(/^blob:preview/);
  expect(host.querySelector('video')?.hasAttribute("autoplay")).toBe(false);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Remove clip.mp4"]')!.click());
  expect(remove).toHaveBeenCalledExactlyOnceWith(video.id);
  await show([image], sources); expect(revoke).toHaveBeenCalledTimes(1);
});

it("restores a saved thumbnail through the existing attachment decryption and releases its URL", async () => {
  await show([image]); expect(download).toHaveBeenCalledExactlyOnceWith(image);
  expect(host.querySelector('img')?.alt).toBe(image.name);
  await show([]); expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:preview-1");
});

it("keeps unavailable media and ordinary files removable with readable filenames", async () => {
  download.mockRejectedValue(Error("Unavailable"));
  const document = { ...image, id: "document", name: "notes.pdf", mime: "application/pdf" };
  await show([image, document]);
  expect(download).toHaveBeenCalledOnce(); expect(host.querySelectorAll("figcaption")).toHaveLength(2);
  expect(host.textContent).toContain("notes.pdf"); expect(host.querySelector("img")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Remove photo.png"]')!.click());
  expect(remove).toHaveBeenCalledExactlyOnceWith(image.id);
});

it("does not create or leak a URL when a download finishes after the tile is removed", async () => {
  let finish!: (blob: Blob) => void;
  download.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await show([image]); await show([]);
  await act(async () => finish(new Blob(["late"])));
  expect(create).not.toHaveBeenCalled(); expect(revoke).not.toHaveBeenCalled();
});

it("shows an uploading file immediately with a local thumbnail", async () => {
  await act(async () => root.render(<ChatAttachmentTray attachments={[]} uploads={[{ id: "pending", file: new File(["x"], "upload.png", { type: "image/png" }) }]} sources={new Map()} service={service} onRemove={remove}/>));
  expect(host.querySelector('img')?.alt).toBe("upload.png");
  expect(host.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe("Uploading upload.png");
  expect(download).not.toHaveBeenCalled();
});
