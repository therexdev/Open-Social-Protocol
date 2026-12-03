import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { PostView } from "../../api/indexer";
import ConversationSheet from "./ConversationSheet";

const post = { postId: "one", audience: 0, replyCount: 0, state: 0 } as PostView;
const services = { indexer: { post: async () => post } };
vi.mock("../../api/services", () => ({ useServices: () => services }));
vi.mock("../../vault/context", () => ({ useVault: (select: (state: object) => unknown) => select({}) }));
vi.mock("../session", () => ({ useCanAct: () => ({ ok: false, reason: "Join to reply" }) }));
vi.mock("../feed/FeedPage", () => ({ usePagedPosts: () => ({ items: [], loading: false, refresh: vi.fn(), hasMore: false }) }));
vi.mock("../feed/PostCard", () => ({ PostCard: () => null }));
vi.mock("../feed/usePostContent", () => ({ usePostContent: () => ({ status: "plain", content: { text: "The original post" } }) }));
vi.mock("../composer/PublishingProvider", () => ({ usePublishing: () => ({ posts: [] }) }));
vi.mock("../composer/PendingPosts", () => ({ PendingPosts: () => null }));
vi.mock("./PrivateReply", () => ({ PrivateReply: () => null }));

it("expands over the existing feed and restores its focus and scroll lock when closed", async () => {
  const show = vi.fn(function(this: HTMLDialogElement) { this.setAttribute("open", ""); });
  const close = vi.fn(function(this: HTMLDialogElement) { this.removeAttribute("open"); });
  Object.defineProperties(HTMLDialogElement.prototype, { showModal: { configurable: true, value: show }, close: { configurable: true, value: close } });
  function Page() { const [open, setOpen] = useState(false); return <><input defaultValue="Kept draft"/><button id="open" onClick={() => setOpen(true)}>Comments</button>{open && <ConversationSheet target={{ post }} onClose={() => setOpen(false)}/>}</>; }
  const box = document.createElement("div"); document.body.append(box); const root = createRoot(box);
  try {
    await act(async () => root.render(<MemoryRouter><Page/></MemoryRouter>));
    const feed = box.querySelector("input"), trigger = box.querySelector<HTMLButtonElement>("#open")!; trigger.focus();
    await act(async () => trigger.click());
    expect(show).toHaveBeenCalledTimes(1); expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.querySelector(".conversation-original")?.textContent).toContain("The original post");
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Expand conversation"]')!.click());
    expect(document.querySelector(".conversation-sheet")?.classList.contains("is-expanded")).toBe(true);
    expect(document.querySelector('[aria-label="Close conversation"]')).toBeNull();
    expect(document.querySelector(".conversation-heading")?.textContent).not.toContain("Open post");
    // A downward drag from anywhere in the header dismisses even an expanded sheet.
    const top = document.querySelector(".conversation-top")!;
    const pointer = (type: string, y: number) => {
      const event = new Event(type, { bubbles: true });
      Object.assign(event, { button: 0, pointerId: 1, clientX: 100, clientY: y });
      top.dispatchEvent(event);
    };
    await act(async () => { pointer("pointerdown", 100); pointer("pointermove", 125); });
    expect(document.querySelector<HTMLElement>(".conversation-sheet")?.style.transform).toBe("translateY(25px)");
    await act(async () => pointer("pointerup", 125));
    expect(document.querySelector(".conversation-sheet")).not.toBeNull();
    expect(document.querySelector<HTMLElement>(".conversation-sheet")?.style.transform).toBe("");
    await act(async () => { pointer("pointerdown", 100); pointer("pointermove", 200); pointer("pointerup", 200); });
    expect(document.querySelector(".conversation-sheet")).toBeNull(); expect(box.querySelector("input")).toBe(feed);
    expect(feed?.value).toBe("Kept draft"); expect(document.documentElement.style.overflow).toBe(""); expect(document.activeElement).toBe(trigger);
  } finally { await act(async () => root.unmount()); box.remove(); Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal"); Reflect.deleteProperty(HTMLDialogElement.prototype, "close"); }
});
