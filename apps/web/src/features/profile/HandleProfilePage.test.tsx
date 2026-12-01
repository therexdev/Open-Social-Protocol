import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { HandleProfilePage } from "./HandleProfilePage";
import { resolveHandleProfile } from "./profileHandle";

const mocks = vi.hoisted(() => ({ services: { protocol: {} } }));
vi.mock("../../api/services", () => ({ useServices: () => mocks.services }));
vi.mock("./profileHandle", () => ({ resolveHandleProfile: vi.fn() }));
vi.mock("./ProfilePage", () => ({ ProfilePage: ({ resolvedAccount }: { resolvedAccount: string }) => <div data-account={resolvedAccount}>Public profile</div> }));
let root: Root, box: HTMLDivElement;
afterEach(async () => { await act(async () => root?.unmount()); vi.clearAllMocks(); });
async function mount() {
  box = document.createElement("div"); root = createRoot(box);
  await act(async () => root.render(<MemoryRouter initialEntries={["/@Mike-Milas"]}><Routes>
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
