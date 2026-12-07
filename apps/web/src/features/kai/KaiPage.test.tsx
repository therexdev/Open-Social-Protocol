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
it("uses one chat composer, shows Saved and uploads, and keeps the warning on the welcome screen",async()=>{
 await act(async()=>render());expect(host.querySelector(".kai-modes")).toBeNull();expect(host.querySelector(".kai-image-panel")).toBeNull();
 expect(host.textContent).toContain("Saved");expect(host.querySelector('button[aria-label="Upload files"]')).not.toBeNull();expect(host.querySelector(".kai-welcome .kai-disclaimer")).not.toBeNull();
 h.value.client.state.messages=[{role:"user",content:"Hello"}];await act(async()=>render());expect(host.querySelector(".kai-disclaimer")).toBeNull();
});
it("routes image requests through chat and derives portrait and high definition options",async()=>{
 h.value.client.chatImage=vi.fn().mockResolvedValue(undefined);await act(async()=>render());await act(async()=>input("kai-message","Create a portrait high def picture of a robot"));
 await act(async()=>host.querySelector<HTMLFormElement>(".kai-compose")!.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));
 expect(h.value.client.chatImage).toHaveBeenCalledWith("Create a portrait high def picture of a robot",false,{size:"2048x3072",reference:undefined},[]);
});
