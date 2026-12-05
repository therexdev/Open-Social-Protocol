import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MobileInstallPrompt } from "./MobileInstallPrompt";
import { usePwa } from "./state";
let box: HTMLDivElement, root: Root;
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(navigator,"userAgent","get").mockReturnValue("Mozilla/5.0 Android"); localStorage.removeItem("osp:install-prompt-dismissed-until"); usePwa.setState({ installed: false, prompt: undefined }); vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })); box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
async function render(path = "/", blocked = false) { await act(async () => root.render(<MemoryRouter initialEntries={[path]}><MobileInstallPrompt blocked={blocked}/></MemoryRouter>)); }
it("shows a mobile installation suggestion after three seconds and remembers dismissal", async () => {
  await render(); expect(box.querySelector("aside")).toBeNull();
  await act(async () => vi.advanceTimersByTime(3000)); expect(box.querySelector("aside")).not.toBeNull();
  expect(box.querySelector("img")!.src).toContain("os-icon-192-1e8b1cd9058a.png");
  await act(async () => box.querySelector<HTMLButtonElement>('[aria-label="Close install suggestion"]')!.click());
  expect(box.querySelector("aside")).toBeNull(); expect(Number(localStorage.getItem("osp:install-prompt-dismissed-until"))).toBeGreaterThan(Date.now()+6*86400000);
});
it("opens iPhone Home Screen steps without pretending to offer a native install dialog", async () => {
  vi.spyOn(navigator,"userAgent","get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
  await render(); await act(async () => vi.advanceTimersByTime(3000));
  expect(box.textContent).toContain("iPhone’s Home Screen");
  await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent?.includes("How to install"))!.click());
  expect(box.querySelector("dialog")?.textContent).toContain("Add to Home Screen");
  expect(box.querySelector("dialog")?.textContent).toContain("Open as Web App");
});
it("uses Android's native install event from the click and hides the popup after acceptance", async () => {
  const prompt = Object.assign(new Event("beforeinstallprompt"), { prompt: vi.fn().mockResolvedValue(undefined), userChoice: Promise.resolve({outcome:"accepted" as const}) });
  usePwa.setState({prompt}); await render(); await act(async () => vi.advanceTimersByTime(3000));
  expect(prompt.prompt).not.toHaveBeenCalled();
  await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent?.includes("Install app"))!.click());
  expect(prompt.prompt).toHaveBeenCalledOnce(); expect(usePwa.getState().installed).toBe(true); expect(box.querySelector("aside")).toBeNull();
});
it("keeps installation suggestions out of an open chat", async () => {
  await render("/chats?group=one"); await act(async () => vi.advanceTimersByTime(3000)); expect(box.querySelector("aside")).toBeNull();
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
