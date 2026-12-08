import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { newChatGroup, Signer, type ChatAttachment } from "@osp/sdk";
import { ChatPage } from "./ChatPage";
import { emptyChatSnapshot } from "./service";

const fixture = vi.hoisted(() => ({ service: undefined as any, snapshot: undefined as any }));
vi.mock("./ChatProvider", () => ({ useChat: () => fixture }));
vi.mock("../session", () => ({ useMe: () => fixture.service.me }));
vi.mock("../messages/useMessagePeople", () => ({ useMessagePeople: () => ({ name: () => "Alex", friends: [], blocked: [] }) }));
vi.mock("../../api/services", () => ({ useServices: () => ({ resolved: { indexerUrl: "" } }) }));
vi.mock("../../components/Icon", () => ({ Icon: () => null, Avatar: () => null }));
vi.mock("../conversation/viewport", () => ({ useConversationViewport: () => {}, keepComposerFocus: () => {} }));
vi.mock("../conversation/sendMotion", () => ({ captureSendOrigin: () => undefined, revealSentMessage: () => () => {} }));

let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); vi.restoreAllMocks(); });

it.each(["", "A message with two photos"])("adds another attachment without sending the saved message %j", async text => {
  const account = Signer.fromSeed("chat-composer-button-fixture").getAddress(), group = newChatGroup(account, "Builders", []);
  const first = { id: "first", name: "first.png", mime: "image/png", size: 1 } as ChatAttachment;
  const second = { ...first, id: "second", name: "second.png" };
  const send = vi.fn().mockResolvedValue("sent"), upload = vi.fn().mockResolvedValue(second);
  fixture.service = { me: { account }, send, upload, loadDraft: async () => ({ text, attachments: [first] }),
    saveDraft: vi.fn().mockResolvedValue(undefined), open: vi.fn().mockResolvedValue(undefined), closeRoom: vi.fn(), read: vi.fn(), typing: vi.fn() };
  fixture.snapshot = { ...emptyChatSnapshot(), ready: true, groups: [group] };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<MemoryRouter initialEntries={[`/chats?group=${group.id}`]}><ChatPage/></MemoryRouter>));
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!, picker = vi.spyOn(input, "click").mockImplementation(() => {});
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Attach photos, videos or files"]')!.click());
  expect(picker).toHaveBeenCalledOnce(); expect(send).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe(text);
  expect(host.querySelector('[aria-label="Remove first.png"]')).not.toBeNull();
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "second.png", { type: "image/png" })] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  expect(upload).toHaveBeenCalledOnce(); expect(send).not.toHaveBeenCalled();
  expect(host.querySelector('[aria-label="Remove second.png"]')).not.toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.click());
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0]![2].content).toMatchObject({ text, attachments: [first, second] });
});
