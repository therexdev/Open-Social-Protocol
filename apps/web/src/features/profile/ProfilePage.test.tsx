import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ProfilePage } from "./ProfilePage";
import { copyText } from "../../util/clipboard";
const self = "1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4";
const peer = "1WhPkYjyS1ChEKmbxNAyFUHLuRVQCjNMF";
const mocks = vi.hoisted(() => ({ blocked: [] as string[], editable: false }));
vi.mock("../../api/services", () => ({ useServices: () => ({ indexer: { configured: true } }) }));
vi.mock("../../vault/context", () => ({ useVault: (selector: any) => selector({ account: "1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4", status: "unlocked" }) }));
vi.mock("../music/MusicSection", () => ({ MusicSection: ({ owner }: { owner: string }) => <div data-music-owner={owner}>Profile music</div> }));
vi.mock("../session", () => ({ useCanAct: () => ({ ok: true }), useSubmitContext: () => undefined }));
vi.mock("./useProfileName", () => ({ useProfileInfo: () => ({ displayName: "Jim", registered: true, ...(mocks.editable && { view: { counts: {} }, document: { handle: "ogrex" } }) }) }));
vi.mock("./ProfileEditor", () => ({ ProfileEditor: ({ onDone }: { onDone: (handle: string) => void }) => <button onClick={() => onDone("ogrex")}>Finish edit</button> }));
vi.mock("../feed/FeedPage", () => ({ usePagedPosts: () => ({ items: [], loading: false }) }));
vi.mock("../friends/RelationshipActions", () => ({ RelationshipActions: () => null, useGraph: () => ({ graph: { blocked: mocks.blocked }, refresh: vi.fn() }) }));
vi.mock("../../util/clipboard", () => ({ copyText: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../../stores/toasts", () => ({ toast: vi.fn() }));
let root: Root, box: HTMLDivElement;
afterEach(async () => { await act(async () => root?.unmount()); box?.remove(); mocks.blocked = []; mocks.editable = false; vi.mocked(copyText).mockClear(); vi.unstubAllGlobals(); });
async function mount(account: string) {
  box = document.createElement("div"); root = createRoot(box);
  await act(async () => root.render(<MemoryRouter initialEntries={[`/u/${account}`]}><Routes><Route path="/u/:account" element={<ProfilePage />} /></Routes></MemoryRouter>));
}
it("links another profile directly to its message recipient", async () => {
  await mount(peer);
  expect(box.querySelector(`a[href="/chats?to=${peer}"]`)?.textContent).toBe("Message");
});
it("does not offer messaging your own profile", async () => {
  await mount(self); expect(box.querySelector('a[href^="/chats"]')).toBeNull();
});
it("does not offer a message shortcut for a blocked profile", async () => {
  mocks.blocked = [peer]; await mount(peer); expect(box.querySelector('a[href^="/chats"]')).toBeNull();
});

it("opens Music for the selected personal profile", async () => {
  await mount(peer);
  const tab = [...box.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(x => x.textContent === "Music");
  expect(tab).toBeDefined();
  await act(async () => tab!.click());
  expect(box.querySelector("[data-music-owner]")?.getAttribute("data-music-owner")).toBe(peer);
  expect(tab!.getAttribute("aria-selected")).toBe("true");
});
it("uses the requested mobile order and keeps the existing desktop order", async () => {
  let changed!: () => void;
  const query = { matches: true, addEventListener: (_: string, fn: () => void) => { changed = fn; }, removeEventListener() {} };
  vi.stubGlobal("matchMedia", () => query);
  await mount(peer);
  const labels = () => [...box.querySelectorAll('[role="tab"]')].map(tab => tab.textContent);
  expect(labels()).toEqual(["Posts", "Groups", "About", "Photos", "Music", "Videos"]);
  expect(box.querySelectorAll('[role="tab"] svg.icon')).toHaveLength(6);
  expect([...box.querySelectorAll('[role="tab"]')].map(tab => tab.getAttribute("title"))).toEqual(labels());
  query.matches = false; await act(async () => changed());
  expect(labels()).toEqual(["Posts", "Photos", "Music", "Videos", "Groups", "About"]);
});
it("copies the visible wallet address in the header and About view without separate copy buttons", async () => {
  await mount(self);
  const address = box.querySelector<HTMLButtonElement>(".profile-identity .profile-copy-link")!;
  expect(address.textContent).toBe(self);
  await act(async () => address.click());
  expect(copyText).toHaveBeenLastCalledWith(self);
  expect(box.textContent).not.toContain("Copy address");
  expect(box.textContent).not.toContain("Copy profile link");
  await act(async () => [...box.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(tab => tab.title === "About")!.click());
  const addresses = box.querySelectorAll<HTMLButtonElement>(".profile-copy-link");
  await act(async () => addresses[addresses.length - 1]!.click());
  expect(copyText).toHaveBeenCalledTimes(2);
  expect(copyText).toHaveBeenLastCalledWith(self);
});
it("keeps the current handle route and selected tab when an edit finishes without changing the handle", async () => {
  function Location() { const location = useLocation(); return <output>{location.key}:{location.pathname}{location.search}{location.hash}</output>; }
  mocks.editable = true;
  box = document.createElement("div"); root = createRoot(box);
  await act(async () => root.render(<MemoryRouter initialEntries={["/@ogrex?tab=music#track"]}>
    <ProfilePage resolvedAccount={self} resolvedHandle="ogrex"/><Location/>
  </MemoryRouter>));
  const before = box.querySelector("output")!.textContent;
  await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent === "Edit profile")!.click());
  await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent === "Finish edit")!.click());
  expect(box.querySelector("output")!.textContent).toBe(before);
  expect(box.querySelector("[data-music-owner]")?.getAttribute("data-music-owner")).toBe(self);
});
