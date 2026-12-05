import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClipPlayer } from "./ClipPlayer";
import { clipStreamUrl, loadClip } from "./clipArchive";
import type { MediaAttachment } from "../composer/publish";
const mocks = vi.hoisted(() => ({ session: undefined as any, protocol: {}, visible: undefined as ((v: boolean) => void) | undefined }));
vi.mock("../../api/services", () => ({ useServices: () => ({ protocol: mocks.protocol }) }));
vi.mock("../../vault/context", () => ({ useVault: (select: any) => select({ session: mocks.session }) }));
vi.mock("./clipArchive", () => ({ loadClip: vi.fn(), loadClipBlob: vi.fn(), clipStreamUrl: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../../components/MediaPhoto", () => ({ MediaPhoto: ({ alt }: { alt: string }) => <img alt={alt}/> }));
const media: MediaAttachment = { url: "osp-clip://contract/video", mime: "video/mp4", size: 100, contentHash: new Uint8Array(32),
  videoPoster: { url: "osp-photo://contract/poster", contentHash: "hash", mime: "image/jpeg", size: 20 } };
let box: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.clearAllMocks(); mocks.session = undefined;
  vi.mocked(clipStreamUrl).mockResolvedValue(undefined);
  vi.mocked(loadClip).mockResolvedValue(new Uint8Array([1,2,3]));
  vi.stubGlobal("URL", class extends URL { static override createObjectURL = vi.fn(() => "blob:clip"); static override revokeObjectURL = vi.fn(); });
  vi.stubGlobal("IntersectionObserver", class { constructor(callback: any) { mocks.visible = v => callback([{ isIntersecting: v }]); } observe() {} disconnect() {} });
  box = document.createElement("div"); root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });
const show = async (value = media) => { await act(async () => root.render(<ClipPlayer media={value}/>)); };
const visible = async () => { await act(async () => mocks.visible?.(true)); };
it("shows a thumbnail near the viewport and fetches the video only when played", async () => {
  await show(); expect(box.querySelector("img")).toBeNull(); expect(loadClip).not.toHaveBeenCalled();
  await visible(); expect(box.querySelector('img[alt="Video preview"]')).toBeTruthy(); expect(loadClip).not.toHaveBeenCalled();
  await act(async () => box.querySelector<HTMLButtonElement>('button[aria-label="Play video"]')!.click());
  expect(loadClip).toHaveBeenCalledOnce(); expect(box.querySelector("video")?.autoplay).toBe(true);
});
it("prepares older public hosted videos with a small metadata range without autoplay", async () => {
  vi.mocked(clipStreamUrl).mockResolvedValue("https://media.example/video");
  await show({ ...media, videoPoster: undefined }); await visible();
  expect(loadClip).not.toHaveBeenCalled(); const video = box.querySelector("video")!;
  expect(video).toBeTruthy(); expect(video.autoplay).toBe(false); expect(video.controls).toBe(true);
});
it("never loads private previews while locked and revokes loaded video URLs on lock", async () => {
  const privateMedia = { ...media, encryption: { key: "secret", nonce: "nonce" } };
  await show(privateMedia); await visible(); expect(box.querySelector("img")).toBeNull(); expect(loadClip).not.toHaveBeenCalled();
  mocks.session = { identity: { account: "owner" } }; await show(privateMedia); await visible();
  await act(async () => box.querySelector<HTMLButtonElement>('button[aria-label="Play video"]')!.click());
  expect(box.querySelector("video")).toBeTruthy();
  mocks.session = undefined; await show(privateMedia);
  expect(box.querySelector("video")).toBeNull(); expect(box.querySelector("img")).toBeNull(); expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:clip");
});
it("cancels an in-flight passive stream lookup when the video leaves the viewport", async () => {
  let resolve!: (url: string) => void;
  vi.mocked(clipStreamUrl).mockImplementation(() => new Promise(r => { resolve = r; }));
  await show({ ...media, videoPoster: undefined }); await visible();
  const signal = vi.mocked(clipStreamUrl).mock.calls[0]![2]!;
  await act(async () => mocks.visible?.(false)); expect(signal.aborted).toBe(true);
  await act(async () => resolve("https://media.example/aborted")); expect(box.querySelector("video")).toBeNull();
});

it("plays public hosted video directly without downloading a local Blob and checks access first", async () => {
  const { clipStreamUrl } = await import("./clipArchive");
  vi.mocked(clipStreamUrl).mockResolvedValueOnce("https://media.example/video");
  const access = vi.fn().mockResolvedValue(undefined);
  await act(async () => root.render(<ClipPlayer media={media} verifyAccess={access}/>));
  await act(async () => box.querySelector<HTMLButtonElement>('button[aria-label="Play video"]')!.click());
  expect(access).toHaveBeenCalledOnce(); expect(clipStreamUrl).toHaveBeenCalledOnce();
  expect(loadClip).not.toHaveBeenCalled(); expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(box.querySelector("video")?.src).toBe("https://media.example/video");
  expect(box.querySelector("video")?.preload).toBe("metadata");
});

it("does not download an entire legacy or private recording just to show a preview", async () => {
  await show({ ...media, videoPoster: undefined }); await visible();
  expect(loadClip).not.toHaveBeenCalled(); expect(box.querySelector("video")).toBeNull();
  await act(async () => box.querySelector<HTMLButtonElement>('button[aria-label="Play video"]')!.click());
  expect(loadClip).toHaveBeenCalledOnce(); expect(box.querySelector("video")?.autoplay).toBe(true);
});
it("allows Play while a passive stream lookup is still pending", async () => {
  let resolve!: (url: string | undefined) => void;
  vi.mocked(clipStreamUrl).mockImplementationOnce(() => new Promise(r => { resolve = r; })).mockResolvedValue(undefined);
  await show({ ...media, videoPoster: undefined }); await visible();
  const signal = vi.mocked(clipStreamUrl).mock.calls[0]![2]!;
  await act(async () => box.querySelector<HTMLButtonElement>('button[aria-label="Play video"]')!.click());
  expect(signal.aborted).toBe(true); expect(loadClip).toHaveBeenCalledOnce();
  await act(async () => resolve("https://media.example/stale"));
  expect(box.querySelector("video")?.src).toBe("blob:clip");
});

it("autoplays only the active reel, starts muted, and pauses when scrolled away", async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.mocked(clipStreamUrl).mockResolvedValue("https://media.example/reel");
  try {
    await act(async () => root.render(<ClipPlayer media={media} playbackActive={false}/>));
    expect(clipStreamUrl).not.toHaveBeenCalled();
    await act(async () => root.render(<ClipPlayer media={media} playbackActive/>));
    expect(box.querySelector("video")?.muted).toBe(true);
    expect(play).toHaveBeenCalled();
    play.mockClear(); pause.mockClear();
    await act(async () => root.render(<ClipPlayer media={media} playbackActive={false}/>));
    expect(pause).toHaveBeenCalled(); expect(play).not.toHaveBeenCalled();
    expect(loadClip).not.toHaveBeenCalled();
  } finally { await act(async () => root.render(null)); play.mockRestore(); pause.mockRestore(); }
});
it("keeps private and legacy reels on tap-to-play instead of auto-downloading them", async () => {
  await act(async () => root.render(<ClipPlayer media={media} playbackActive/>));
  expect(clipStreamUrl).toHaveBeenCalled();
  expect(loadClip).not.toHaveBeenCalled(); expect(box.querySelector("video")).toBeNull();
});

it("prepares a nearby reel without playing it, then reuses its stream when active", async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.mocked(clipStreamUrl).mockResolvedValue("https://media.example/next-reel");
  try {
    await act(async () => root.render(<ClipPlayer media={media} playbackActive={false} preloadNearby/>));
    expect(box.querySelector("video")?.preload).toBe("metadata"); expect(play).not.toHaveBeenCalled();
    await act(async () => root.render(<ClipPlayer media={media} playbackActive preloadNearby/>));
    expect(box.querySelector("video")?.preload).toBe("auto"); expect(play).toHaveBeenCalled();
    expect(clipStreamUrl).toHaveBeenCalledOnce(); expect(loadClip).not.toHaveBeenCalled();
  } finally { await act(async () => root.render(null)); play.mockRestore(); pause.mockRestore(); }
});
it("cancels a nearby reel lookup without downloading a private or legacy original", async () => {
  let complete!: (url: string) => void;
  vi.mocked(clipStreamUrl).mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  await act(async () => root.render(<ClipPlayer media={media} playbackActive={false} preloadNearby/>));
  const signal = vi.mocked(clipStreamUrl).mock.calls[0]![2]!;
  await act(async () => root.render(<ClipPlayer media={media} playbackActive={false} preloadNearby={false}/>));
  expect(signal.aborted).toBe(true);
  await act(async () => complete("https://media.example/stale"));
  expect(box.querySelector("video")).toBeNull(); expect(loadClip).not.toHaveBeenCalled();
});
