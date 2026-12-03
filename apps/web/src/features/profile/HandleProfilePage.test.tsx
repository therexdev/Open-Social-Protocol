import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { HandleProfilePage } from "./HandleProfilePage";
import { profileRedirectState, resolveHandleProfile } from "./profileHandle";
import type { ProtocolClient } from "@osp/sdk";

const mocks = vi.hoisted(() => ({ services: { protocol: {} } }));
vi.mock("../../api/services", () => ({ useServices: () => mocks.services }));
vi.mock("./profileHandle", async original => ({ ...await original<typeof import("./profileHandle")>(), resolveHandleProfile: vi.fn() }));
vi.mock("./ProfilePage", () => ({ ProfilePage: ({ resolvedAccount }: { resolvedAccount: string }) => <div data-account={resolvedAccount}>Public profile</div> }));
let root: Root, box: HTMLDivElement;
afterEach(async () => { await act(async () => root?.unmount()); vi.clearAllMocks(); });
async function mount(state?: unknown) {
  box = document.createElement("div"); root = createRoot(box);
  await act(async () => root.render(<MemoryRouter initialEntries={[{ pathname: "/@Mike-Milas", state }]}><Routes>
    <Route path="/:profileHandle" element={<HandleProfilePage/>}/>
  </Routes></MemoryRouter>));
}
it("opens an @handle URL for visitors without creating an account", async () => {
  vi.mocked(resolveHandleProfile).mockResolvedValue("wallet-address"); await mount();
  expect(resolveHandleProfile).toHaveBeenCalledWith(expect.anything(), "mike-milas");
  expect(box.querySelector("[data-account]")?.getAttribute("data-account")).toBe("wallet-address");
});
it("does not show a profile for an unlinked handle", async () => {
  vi.mocked(resolveHandleProfile).mockResolvedValue(undefined); await mount();
  expect(box.textContent).toContain("Handle not linked"); expect(box.querySelector("[data-account]")).toBeNull();
});
it("allows retry after an RPC outage", async () => {
  vi.mocked(resolveHandleProfile).mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce("wallet-address"); await mount();
  expect(box.textContent).toContain("Profile lookup unavailable");
  await act(async () => box.querySelector("button")!.click());
  expect(box.querySelector("[data-account]")).toBeTruthy();
});
it("reuses a fresh verified redirect without showing Finding profile or querying the same handle again", async () => {
  const state = profileRedirectState(mocks.services.protocol as ProtocolClient, "verified-wallet", "mike-milas");
  await mount(state);
  expect(box.textContent).toBe("Public profile");
  expect(box.querySelector("[data-account]")?.getAttribute("data-account")).toBe("verified-wallet");
  expect(resolveHandleProfile).not.toHaveBeenCalled();
  await act(async () => root.unmount());
  // A later visit with the same history token must verify again.
  vi.mocked(resolveHandleProfile).mockResolvedValue("current-wallet");
  await mount(state);
  expect(resolveHandleProfile).toHaveBeenCalledOnce();
  expect(box.querySelector("[data-account]")?.getAttribute("data-account")).toBe("current-wallet");
});
it("does not trust an account or a forged redirect token in navigation state", async () => {
  vi.mocked(resolveHandleProfile).mockResolvedValue("current-wallet");
  await mount({ profileRedirect: "forged", account: "wrong-wallet" });
  expect(resolveHandleProfile).toHaveBeenCalledOnce();
  expect(box.querySelector("[data-account]")?.getAttribute("data-account")).toBe("current-wallet");
});
