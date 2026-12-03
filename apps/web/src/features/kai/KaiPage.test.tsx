import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KaiPage } from "./KaiPage";
const h = vi.hoisted(() => ({ value: {} as any }));
vi.mock("./useKai", () => ({ useKai: () => h.value }));
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  const client = { state: { messages: [], draft: "", activeChatId: "one" }, chatBusy: false, savedChats: () => [], save: vi.fn().mockResolvedValue(undefined), generateImage: vi.fn().mockResolvedValue(undefined) };
  h.value = { client, overview: { models: [{ model: "gpt-oss", available: true, label: "GPT OSS" }], imageModels: [{ model: "akash-flux2-klein-4b", available: false, creditsPerImage: "17.5" }] }, loading: false, refreshing: false, refresh: vi.fn().mockResolvedValue(undefined), redraw: vi.fn(), setError: vi.fn() };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = () => root.render(<MemoryRouter><KaiPage/></MemoryRouter>);
const mode = (name: string) => [...host.querySelectorAll<HTMLButtonElement>(".kai-modes button")].find(b => b.textContent === name)!;
function input(id: string, value: string) {
  const el = host.querySelector<HTMLTextAreaElement>(`#${id}`)!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
it("shows the image model and truthful availability, with a retry, while chat remains usable", async () => {
  await act(async () => render());
  await act(async () => mode("Images").click());
  expect(host.querySelector(".kai-image-panel")!.hasAttribute("hidden")).toBe(false);
  expect(host.querySelector("#kai-image-model")!.textContent).toBe("FLUX.2 klein 4B");
  expect(host.textContent).toContain("temporarily unavailable");
  const generate = host.querySelector<HTMLButtonElement>('.kai-image-panel button[type="submit"]')!;
  await act(async () => input("kai-image-prompt", "A green robot")); expect(generate.disabled).toBe(true);
  h.value.overview.imageModels[0].available = true; await act(async () => render());
  expect(generate.disabled).toBe(false);
  await act(async () => mode("Chat").click());
  expect(host.querySelector(".kai-conversation")!.hasAttribute("hidden")).toBe(false);
  expect(host.querySelector<HTMLSelectElement>("#kai-model")!.value).toBe("gpt-oss");
});
it("keeps both drafts when switching modes and disables generation during a shared request", async () => {
  await act(async () => render());
  await act(async () => input("kai-message", "My chat draft"));
  await act(async () => mode("Images").click());
  await act(async () => input("kai-image-prompt", "My image draft"));
  await act(async () => mode("Chat").click());
  expect(host.querySelector<HTMLTextAreaElement>("#kai-message")!.value).toBe("My chat draft");
  await act(async () => mode("Images").click());
  expect(host.querySelector<HTMLTextAreaElement>("#kai-image-prompt")!.value).toBe("My image draft");
  h.value.client.chatBusy = true; h.value.overview.imageModels[0].available = true; await act(async () => render());
  expect(host.querySelector<HTMLButtonElement>('.kai-image-panel button[type="submit"]')!.disabled).toBe(true);
});
