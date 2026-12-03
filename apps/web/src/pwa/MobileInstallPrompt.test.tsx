import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MobileInstallPrompt } from "./MobileInstallPrompt";
import { usePwa } from "./state";
let box: HTMLDivElement, root: Root;
beforeEach(() => { vi.useFakeTimers(); localStorage.removeItem("osp:install-prompt-dismissed-until"); usePwa.setState({ installed: false, prompt: undefined }); vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })); box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function render(path = "/", blocked = false) { await act(async () => root.render(<MemoryRouter initialEntries={[path]}><MobileInstallPrompt blocked={blocked}/></MemoryRouter>)); }
it("waits eight seconds then shows the updated install icon and remembers dismissal", async () => {
  await render(); expect(box.querySelector("aside")).toBeNull();
  await act(async () => vi.advanceTimersByTime(8000)); expect(box.querySelector("aside")).not.toBeNull();
  expect(box.querySelector("img")!.src).toContain("os-icon-192-1e8b1cd9058a.png");
  await act(async () => box.querySelector<HTMLButtonElement>('[aria-label="Close install suggestion"]')!.click());
  expect(box.querySelector("aside")).toBeNull(); expect(Number(localStorage.getItem("osp:install-prompt-dismissed-until"))).toBeGreaterThan(Date.now()+6*86400000);
});
it("does not show an installation suggestion in an installed app", async () => {
  usePwa.setState({ installed: true }); await render(); await act(async () => vi.advanceTimersByTime(8000)); expect(box.querySelector("aside")).toBeNull();
});
it("keeps the install suggestion out of the KAI and scrolling experience", async () => {
  await render("/kai"); await act(async () => vi.advanceTimersByTime(8000)); expect(box.querySelector("aside")).toBeNull();
});
it("stays hidden on desktop", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  await render(); await act(async () => vi.advanceTimersByTime(8000)); expect(box.querySelector("aside")).toBeNull();
});
