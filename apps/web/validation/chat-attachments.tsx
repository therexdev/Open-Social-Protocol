// Local browser fixture: production UI with synthetic account and transports.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { identityFromSeed, newChatGroup, type ChatAttachment, type ChatMessage } from "@osp/sdk";
import { ChatPage } from "../src/features/chat/ChatPage";
import { ChatContext } from "../src/features/chat/ChatProvider";
import { emptyChatSnapshot } from "../src/features/chat/service";
import { roomKey } from "../src/features/chat/store";
import { PendingPosts } from "../src/features/composer/PendingPosts";
import { ServicesProvider } from "../src/api/services";
import { VaultProvider } from "../src/vault/context";
import { createVaultStore, type DraftRecord } from "../src/vault/store";
import { applyAppearance } from "../src/theme/appearance";
import "../src/styles.css";
import "../src/glass.css";
import "../src/theme/appearance.css";
import "../src/theme/refractive.css";
import "../src/alive.css";

if (location.hostname !== "127.0.0.1") throw Error("Run the synthetic fixture locally.");
applyAppearance(new URLSearchParams(location.search).get("theme") ?? "green");
const me = identityFromSeed(new Uint8Array(32).fill(71)), group = newChatGroup(me.account, "Builders", []);
const first = { id: "first", name: "first.png", mime: "image/png", size: 1 } as ChatAttachment;
const savedEdit = { id: "saved-edit", account: me.account, text: "These are the saved unsent changes.", audience: 0, mediaUrls: [], state: "failed",
  edit: { postId: "original", previousVersion: "old", versionNumber: 2 },
  lastError: "This post changed after the editor opened. Your draft is saved. Open the latest version before editing again." } as DraftRecord;
const state = (window as any).attachmentValidation = { sent: [] as any[], drafts: [savedEdit], downloads: [] as string[] };
let redraw: (() => void) | undefined;
const session = { identity: me, drafts: { load: async () => ({ drafts: state.drafts }), save: async (value: { drafts: DraftRecord[] }) => { state.drafts = value.drafts; redraw?.(); } } };
const vault = createVaultStore(); vault.setState({ status: "unlocked", account: me.account, session: session as any });
const snapshot = { ...emptyChatSnapshot(), ready: true, groups: [group] };
if (new URLSearchParams(location.search).get("view") === "message") {
  snapshot.rooms[roomKey(group.id, group.channels[0]!.id)] = { messages: [{ id: "hold-message", sender: me.account, device: "fixture", createdAt: 1, sequence: 1,
    text: "Hold this message, slide across the actions, then lift.", state: "sent", reactions: {} } as ChatMessage], cursor: 1, oldest: 1, hasMore: false, events: {} };
}
const service = { me, loadDraft: async () => ({ text: "A message with two photos", attachments: [first] }), saveDraft: async () => {},
  open: async () => {}, closeRoom: () => {}, read: async () => {}, typing: async () => {},
  upload: async (_group: string, _channel: string, file: File) => ({ ...first, id: file.name, name: file.name, mime: file.type, size: file.size }),
  attachment: async (attachment: ChatAttachment) => { state.downloads.push(attachment.id); return new Blob([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII="), c => c.charCodeAt(0))], { type: "image/png" }); },
  snapshot,
  send: async (...args: any[]) => { state.sent.push(args); return "sent-message"; } };
const factory = (resolved: any) => ({ resolved, indexer: { configured: false, graph: async () => ({ friends: [], blocked: [], following: [], pendingIncoming: [], pendingOutgoing: [] }), profile: async () => undefined } as any });
function Harness() {
  const [, update] = useState(0);
  useEffect(() => { redraw = () => update(value => value + 1); return () => { redraw = undefined; }; }, []);
  return new URLSearchParams(location.search).get("view") === "edit"
    ? <main className="main"><div className="page"><PendingPosts posts={state.drafts} indexed={[]}/><article className="post">A single published post stays here.</article></div></main>
    : <ChatContext.Provider value={{ service: service as any, snapshot }}><ChatPage/></ChatContext.Provider>;
}
createRoot(document.getElementById("root")!).render(<MemoryRouter initialEntries={[`/chats?group=${group.id}`]}><VaultProvider store={vault}><ServicesProvider factory={factory}><Harness/></ServicesProvider></VaultProvider></MemoryRouter>);
