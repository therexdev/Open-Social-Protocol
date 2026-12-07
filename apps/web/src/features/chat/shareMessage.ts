import {channelCan, type ChatChannel, type ChatGroup, type ChatMessage} from "@osp/sdk";
import {appPath} from "../../util/appPath";
import {uploadKind} from "../composer/uploadSelection";
import type {ChatService} from "./service";
import {roomKey} from "./store";

export interface ChatPost {text: string; files: File[]}

export function canShareChatMessage(group: ChatGroup, channel: ChatChannel, message: ChatMessage, account: string): boolean {
  return !message.deleted && message.state === "sent" && !!(message.text.trim() || message.attachments?.length)
    && channelCan(group, channel, account, "view");
}

export function publicChatChannel(group: ChatGroup, channel: ChatChannel): boolean {
  return group.kind === "group" && !group.closed && !!group.discovery?.listed && !!group.discovery.links
    && channel.permissions.view.everyone;
}

export function chatPostName(group: ChatGroup, channel: ChatChannel, account: string, name: (account: string) => string): string {
  if (group.kind === "direct") return name(group.members.find(member => member.account !== account)?.account ?? account);
  return group.channels.length > 1 || channel.name !== "General" ? `${group.name} / ${channel.name}` : group.name;
}

export function chatPostText(text: string, name: string, joinUrl?: string): string {
  // A chat name is a label, not authored Markdown or an extra paragraph.
  const label = name.replace(/[\r\n]+/g, " ").trim() || "Private";
  const chat = /\bchat$/i.test(label) ? label : `${label} Chat`;
  const literal = chat.replace(/[\\`*_[\]<>~#!]/g, "\\$&");
  return `${text.trim()}${text.trim() ? "\n\n" : ""}Posted in ${literal}.${joinUrl ? ` Join the Conversation: ${joinUrl}` : ""}`;
}

/** Decrypt only the selected message's media. Never copy chat keys or private file URLs into a post. */
export async function prepareChatPost(service: ChatService, group: ChatGroup, channel: ChatChannel, message: ChatMessage, name: (account: string) => string, origin = location.origin): Promise<ChatPost> {
  const account = service.me.account;
  const contents = JSON.stringify([message.text, message.attachments]);
  const current = () => {
    const latest = service.snapshot.groups.find(item => item.id === group.id);
    const room = latest?.channels.find(item => item.id === channel.id);
    const selected = service.snapshot.rooms[roomKey(group.id, channel.id)]?.messages.find(item => item.id === message.id);
    if (!latest || !room || !selected || !canShareChatMessage(latest, room, selected, account)) throw Error("This message is no longer available to share.");
    if (JSON.stringify([selected.text, selected.attachments]) !== contents) throw Error("This message changed. Please share it again.");
    return {group: latest, channel: room, message: selected};
  };
  current();
  for (const attachment of message.attachments ?? []) {
    try { uploadKind(new File([], attachment.name, {type: attachment.mime})); }
    catch { throw Error(`“${attachment.name}” cannot be added to a post. Posts support photos, videos and audio.`); }
  }
  const files: File[] = [];
  for (const attachment of message.attachments ?? []) {
    const blob = await service.attachment(attachment);
    current();
    files.push(new File([blob], attachment.name, {type: blob.type || attachment.mime}));
  }
  let selected = current(), joinUrl: string | undefined;
  if (publicChatChannel(selected.group, selected.channel) && !selected.group.updating && !selected.group.pending) {
    // Read an existing link; sharing never creates, replaces or enables one.
    const invite = await service.api(`/groups/${encodeURIComponent(group.id)}/invite`).catch(() => undefined);
    selected = current();
    if (publicChatChannel(selected.group, selected.channel) && !selected.group.updating && !selected.group.pending
      && typeof invite?.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(invite.token)) {
      joinUrl = `${origin}${appPath("chats")}?${new URLSearchParams({join: invite.token, channel: channel.id})}`;
    }
  }
  return {text: chatPostText(message.text, chatPostName(selected.group, selected.channel, account, name), joinUrl), files};
}

// The URL carries only a random handoff ID. Message contents and decrypted Files stay in memory.
let staged: (ChatPost & {id: string; account: string; expires: number}) | undefined;
export function stageChatPost(account: string, post: ChatPost): string {
  const id = crypto.randomUUID();
  staged = {...post, id, account, expires: Date.now() + 10 * 60_000};
  return id;
}
export function getStagedChatPost(id: string | null, account?: string): ChatPost | undefined {
  if (staged && staged.expires <= Date.now()) staged = undefined;
  return staged?.id === id && staged.account === account ? staged : undefined;
}
export function clearStagedChatPost(id: string | null): void {
  if (staged?.id === id) staged = undefined;
}
