import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PostView } from "../../api/indexer";
import type { OpenedContent } from "../../api/decrypt";
import PostKaiPanel from "./PostKaiPanel";

const h = vi.hoisted(() => ({ client: undefined as any, chats: new Map<string,string>(), refresh: vi.fn(), redraw: vi.fn() }));
vi.mock("./useKai", () => ({ useKai: () => ({ client: h.client, overview: { models: [{ model: "gpt-oss", available: true }] }, loading: false, error: "", refresh: h.refresh, redraw: h.redraw }) }));
vi.mock("../feed/PostExperience", () => ({ usePostExperience: () => ({ chats: h.chats }) }));
vi.mock("../session", () => ({ useSession: () => ({ identity: { account: "alice" } }) }));
vi.mock("../../api/services", () => ({ useServices: () => ({ indexer: {}, resolved: {} }) }));
let root: Root, box: HTMLDivElement;
beforeEach(() => {
  h.chats.clear(); vi.clearAllMocks();
  const state = { messages: [], savedChats: [] as any[], activeChatId: "post-chat", pendingChat: undefined };
  h.client = { state, chatBusy: false, newChat: vi.fn(async () => { state.savedChats.push({ id: "post-chat", messages: [] }); }),
    renameChat: vi.fn(), selectChat: vi.fn(), chat: vi.fn().mockResolvedValue({}) };
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); });
async function render(audience = 0) {
  await act(async () => root.render(<MemoryRouter><PostKaiPanel post={{ postId: "one", contentHash: "version", author: "bob", audience } as PostView}
    content={{ text: "The source text", media: [] } as unknown as OpenedContent} name="Bob"/></MemoryRouter>));
}
it("waits for an explicit send and starts a separate saved chat for the post", async () => {
  await render();
  expect(box.textContent).not.toContain("Back to post");
  expect(box.textContent).not.toContain("Saved chats");
  expect(h.client.newChat).not.toHaveBeenCalled(); expect(h.client.chat).not.toHaveBeenCalled();
  await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent === "Explain")!.click());
  expect(h.client.chat).not.toHaveBeenCalled();
  await act(async () => box.querySelector<HTMLButtonElement>('[aria-label="Send post question"]')!.click());
  expect(h.client.newChat).toHaveBeenCalledTimes(1); expect(h.client.renameChat).toHaveBeenCalled();
  expect(h.client.chat).toHaveBeenCalledWith(expect.stringContaining("The source text"), "gpt-oss");
  expect(h.chats.get("one:version")).toBe("post-chat");
});
it("does not send a private post to KAI until the reader explicitly opts in", async () => {
  await render(1);
  await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent === "Explain")!.click());
  const send = box.querySelector<HTMLButtonElement>('[aria-label="Send post question"]')!;
  expect(send.disabled).toBe(true); expect(h.client.chat).not.toHaveBeenCalled();
  await act(async () => box.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  expect(send.disabled).toBe(false);
  await act(async () => send.click()); expect(h.client.chat).toHaveBeenCalledTimes(1);
});
it("keeps the mobile keyboard closed when the back of the post appears", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  try { await render(); expect(document.activeElement).not.toBe(box.querySelector("textarea")); }
  finally { vi.unstubAllGlobals(); }
});
