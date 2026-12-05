import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProfilePage } from "./ProfilePage";
import { HandleProfilePage } from "./HandleProfilePage";
import { resolveHandleProfile, resolveProfileHandle } from "./profileHandle";
import type { PostView } from "../../api/indexer";

const account = "1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4";
const mocks = vi.hoisted(() => ({ indexer: { configured: true, accountPosts: vi.fn() }, protocol: {} }));
vi.mock("../../api/services", () => ({ useServices: () => ({ indexer: mocks.indexer, protocol: mocks.protocol }) }));
vi.mock("../../api/liveUpdates", () => ({ useLiveRefresh: () => {} }));
vi.mock("../../vault/context", () => ({ useVault: (select: any) => select({ status: "empty" }) }));
vi.mock("../session", () => ({ useCanAct: () => ({ ok: false }) }));
vi.mock("./profileHandle", async original => ({ ...await original<typeof import("./profileHandle")>(), resolveHandleProfile: vi.fn(), resolveProfileHandle: vi.fn() }));
vi.mock("./useProfileName", () => ({ useProfileInfo: () => ({ displayName: "Rex", registered: true }) }));
vi.mock("../../components/Icon", () => ({ Avatar: () => null, Icon: () => null }));
vi.mock("../../components/QuickComposer", () => ({ QuickComposer: () => null }));
vi.mock("../kai/VerificationBadge", () => ({ VerificationBadge: () => null }));
vi.mock("../friends/RelationshipActions", () => ({ RelationshipActions: () => null, useGraph: () => ({ graph: undefined, refresh: vi.fn() }) }));
vi.mock("../feed/PostCard", () => ({ PostCard: ({ post }: { post: PostView }) => <article data-post={post.postId}>Loaded background post</article> }));
vi.mock("../music/MusicSection", () => ({ MusicSection: () => <section data-music><input aria-label="Music search"/></section> }));
vi.mock("../media/VideoSection", () => ({ VideoSection: () => <section data-videos>Videos</section> }));
vi.mock("../library/LibraryPages", () => ({ PhotoGallery: () => <section data-photos>Images</section>, CollectionList: () => <section data-spaces>Spaces</section> }));
let root: Root, box: HTMLDivElement;
const background: Array<(page: {items: PostView[]; nextCursor: null}) => void> = [];
beforeEach(() => {
  vi.clearAllMocks(); background.length = 0;
  mocks.indexer.accountPosts.mockImplementation(() => new Promise(resolve => { background.push(resolve); }));
  vi.mocked(resolveProfileHandle).mockResolvedValue(undefined);
  vi.mocked(resolveHandleProfile).mockResolvedValue(account);
});
afterEach(async () => { await act(async () => root?.unmount()); box?.remove(); });
function Navigation() {
  const location = useLocation(), navigate = useNavigate();
  return <><output>{location.pathname}{location.search}{location.hash}</output>
    <button onClick={() => navigate(-1)}>Browser back</button><button onClick={() => navigate(1)}>Browser forward</button>
    <button onClick={() => navigate({ ...location, hash: "#track" })}>Track fragment</button>
    <button onClick={() => navigate("/@other?tab=music")}>Other profile</button>
  </>;
}
function ProfileRoutes() {
  const location = useLocation();
  // The production layout remounts route content on pathname changes.
  return <><Routes key={location.pathname}>
    <Route path="/u/:account" element={<ProfilePage/>}/>
    <Route path="/:profileHandle" element={<HandleProfilePage/>}/>
  </Routes><Navigation/></>;
}
async function mount(path: string) {
  box = document.createElement("div"); root = createRoot(box);
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}><ProfileRoutes/></MemoryRouter>));
}
const selected = () => box.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("title");
const url = () => box.querySelector("output")!.textContent;
async function click(label: string) {
  const button = [...box.querySelectorAll<HTMLButtonElement>("button")].find(b => b.title === label || b.textContent === label);
  expect(button).toBeDefined(); await act(async () => button!.click());
}
it("keeps Music selected through a delayed handle redirect and background posts completing", async () => {
  let finishHandle!: (handle: string) => void;
  vi.mocked(resolveProfileHandle).mockImplementation(() => new Promise(resolve => { finishHandle = resolve; }));
  await mount(`/u/${account}`); await click("Music");
  expect(url()).toBe(`/u/${account}?tab=music`); expect(selected()).toBe("Music");
  await act(async () => finishHandle("ogrex"));
  expect(url()).toBe("/@ogrex?tab=music"); expect(selected()).toBe("Music");
  expect(resolveHandleProfile).not.toHaveBeenCalled();
  await act(async () => background.forEach(finish => finish({ items: [{ postId: "background", contentHash: "hash" } as PostView], nextCursor: null })));
  expect(box.querySelector('[data-post="background"]')).toBeTruthy();
  expect(box.querySelector('section[aria-label="Posts"]')?.hasAttribute("hidden")).toBe(true);
  expect(selected()).toBe("Music"); expect(box.querySelector("[data-music]")).toBeTruthy();
});
it("keeps the profile mounted and its background request running across tabs, history and fragments", async () => {
  await mount("/@ogrex?source=shared"); expect(mocks.indexer.accountPosts).toHaveBeenCalledOnce();
  await click("Music"); expect(url()).toBe("/@ogrex?source=shared&tab=music");
  const music = box.querySelector("[data-music]");
  await click("Track fragment"); expect(box.querySelector("[data-music]")).toBe(music);
  await click("Photos"); expect(url()).toBe("/@ogrex?source=shared&tab=photos");
  await click("Browser back"); expect(selected()).toBe("Music");
  await click("Browser forward"); expect(selected()).toBe("Photos");
  await click("Posts"); expect(url()).toBe("/@ogrex?source=shared");
  expect(resolveHandleProfile).toHaveBeenCalledOnce(); expect(mocks.indexer.accountPosts).toHaveBeenCalledOnce();
  await act(async () => background[0]!({ items: [{postId:"done",contentHash:"hash"} as PostView], nextCursor:null }));
  expect(box.querySelector('[data-post="done"]')).toBeTruthy();
});
it.each(["posts", "photos", "music", "videos", "spaces", "groups", "about", "images", "invalid"])("opens a copied profile URL directly in %s", async tab => {
  await mount(`/@ogrex?tab=${tab}`);
  const expected = tab === "groups" ? "Spaces" : tab === "images" ? "Photos" : tab === "invalid" ? "Posts" : tab[0]!.toUpperCase()+tab.slice(1);
  expect(selected()).toBe(expected);
});
it("verifies a different profile instead of carrying the previous account across navigation", async () => {
  await mount("/@ogrex?tab=music");
  const other = "1WhPkYjyS1ChEKmbxNAyFUHLuRVQCjNMF";
  vi.mocked(resolveHandleProfile).mockResolvedValue(other);
  await click("Other profile");
  expect(resolveHandleProfile).toHaveBeenLastCalledWith(mocks.protocol, "other");
  expect(mocks.indexer.accountPosts).toHaveBeenLastCalledWith(other, {limit:20});
  expect(selected()).toBe("Music");
});
