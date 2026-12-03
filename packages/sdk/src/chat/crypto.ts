/** Random device keys and Vodozemac Olm/Megolm; no account-seed message keys. */
import type * as Olm from "@towns-protocol/vodozemac";
import type { SignerInterface } from "koilib";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { canonicalJson, fromBase64url, toBase64url, utf8 } from "../encoding.js";
import { randomBytes } from "../crypto/keys.js";
import { chatId, chatDeliveryEpoch, signChat, verifyChat, unsignedChatDevice, unsignedChatEvent, type ChatDevice, type ChatPrekey, type ChatRecipients, type ChatWireEvent, type ChatPlainEvent, type ChatKeyPacket, type ChatAttachment } from "./model.js";

let initialized: Promise<typeof Olm> | undefined;
export function chatOlm() { return initialized ??= import("@towns-protocol/vodozemac").then(async lib => { await lib.initAsync(); return lib; }).catch(error => { initialized = undefined; throw error; }); }
export interface ChatCryptoFile {
  device: ChatDevice; pickleKey: string; account: string; prekeys: ChatPrekey[];
  pairs: Record<string, { pickle: string; sessionId: string; identityKey: string }>;
  outgoing: Record<string, { pickle: string; id: string; epoch: string; createdAt: number; count: number }>;
  incoming: Record<string, { pickle: string; epoch: string; sender: string; device: string; group: string; channel: string }>;
  seen: Record<string, string>;
}
export async function createChatCrypto(chainId: string, signer: SignerInterface, label: string): Promise<ChatCryptoFile> {
  const lib = await chatOlm(), account = new lib.Account(), pickleKey = randomBytes(32);
  try {
    const record = { account: signer.getAddress(), id: chatId(), label: label.slice(0,60), identityKey: account.curve25519_key, createdAt: Date.now() };
    const device: ChatDevice = { ...record, signature: await signChat(chainId, "device", record, signer) };
    const file: ChatCryptoFile = { device, pickleKey: toBase64url(pickleKey), account: account.pickle(pickleKey), prekeys: [], pairs: {}, outgoing: {}, incoming: {}, seen: {} };
    await replenishChatPrekeys(file, chainId, signer, 32); return file;
  } finally { account.free(); pickleKey.fill(0); }
}
export async function replenishChatPrekeys(file: ChatCryptoFile, chainId: string, signer: SignerInterface, count: number): Promise<void> {
  if (count <= 0) return;
  const lib = await chatOlm(), key = fromBase64url(file.pickleKey), account = lib.Account.from_pickle(file.account, key);
  try {
    const generated = account.generate_one_time_keys(Math.min(32, count)); generated.free();
    const keys = account.one_time_keys as Map<string, string>;
    const next: ChatPrekey[] = [];
    for (const [id, value] of keys.entries()) {
      const proof = { device: file.device.id, id, key: value };
      next.push({ ...proof, signature: await signChat(chainId, "prekey", proof, signer) });
    }
    account.mark_keys_as_published(); file.account = account.pickle(key); file.prekeys = next;
  } finally { account.free(); key.fill(0); }
}
export function verifyChatDevice(chainId: string, d: ChatDevice): boolean { return verifyChat(chainId, "device", unsignedChatDevice(d), d.signature, d.account); }
export function verifyChatPrekey(chainId: string, d: ChatDevice, p: ChatPrekey): boolean {
  const { signature, ...proof } = p;
  return p.device === d.id && verifyChatDevice(chainId, d) && verifyChat(chainId, "prekey", proof, signature, d.account);
}
export type ChatEventHeader = Pick<ChatWireEvent, "id" | "group" | "channel" | "sender" | "device" | "action" | "target" | "createdAt">;
function header(e: ChatEventHeader): ChatEventHeader { return { id: e.id, group: e.group, channel: e.channel, sender: e.sender, device: e.device, action: e.action, ...(e.target && { target: e.target }), createdAt: e.createdAt }; }

/** Caller atomically saves the mutated crypto file AND exact outbox bytes before HTTP. */
export async function encryptChatEvent(file: ChatCryptoFile, chainId: string, signer: SignerInterface, recipients: ChatRecipients,
  head: ChatEventHeader, body: ChatPlainEvent, claim: (device: ChatDevice) => Promise<ChatPrekey>): Promise<ChatWireEvent> {
  if(head.group!==recipients.group.id||head.channel!==recipients.channel.id||recipients.epoch!==chatDeliveryEpoch(recipients.group,recipients.channel.id,recipients.devices,recipients.deliveryVersion??1))throw Error("The encryption audience or permission version changed.");
  const lib = await chatOlm(), pickleKey = fromBase64url(file.pickleKey), slot = `${head.group}:${head.channel}`;
  const prior = file.outgoing[slot];
  const rotate = !prior || prior.epoch !== recipients.epoch || prior.count >= 100 || Date.now() - prior.createdAt > 60 * 60_000;
  const session = rotate ? new lib.GroupSession(lib.GroupSessionVersion.V1) : lib.GroupSession.from_pickle(prior.pickle, pickleKey);
  const packets: ChatKeyPacket[] = [];
  try {
    if (rotate) {
      const sessionKey = session.session_key;
      const inbound = new lib.InboundGroupSession(sessionKey, lib.GroupSessionVersion.V1);
      try { file.incoming[session.session_id] = { pickle: inbound.pickle(pickleKey), epoch: recipients.epoch, sender: head.sender, device: head.device, group: head.group, channel: head.channel }; } finally { inbound.free(); }
      for (const device of recipients.devices) {
        if (device.id === file.device.id) continue;
        if (!verifyChatDevice(chainId, device)) throw new Error("A member's encryption device could not be authenticated");
        let prekey: ChatPrekey | undefined;
        let pair: Olm.Session;
        const priorPair = file.pairs[device.id];
        if (priorPair && priorPair.identityKey === device.identityKey) pair = lib.Session.from_pickle(priorPair.pickle, pickleKey);
        else {
          prekey = await claim(device);
          if (!verifyChatPrekey(chainId, device, prekey)) throw new Error("A member's encryption key could not be authenticated");
          const account = lib.Account.from_pickle(file.account, pickleKey);
          try { pair = account.create_outbound_session(device.identityKey, prekey.key, lib.SessionConfigVersion.V1); file.account = account.pickle(pickleKey); } finally { account.free(); }
        }
        try {
          const message = pair.encrypt(JSON.stringify({ domain: "osp/chat-session/v1", group: head.group, channel: head.channel, epoch: recipients.epoch, sessionId: session.session_id, sessionKey }));
          try { packets.push({ device: device.id, account: device.account, identityKey: file.device.identityKey, sessionId: pair.session_id, type: message.message_type, body: toBase64url(message.ciphertext), ...(prekey && { prekey }), deviceProof: device }); } finally { message.free(); }
          file.pairs[device.id] = { pickle: pair.pickle(pickleKey), sessionId: pair.session_id, identityKey: device.identityKey };
          file.pairs[`${device.id}:${pair.session_id}`] = file.pairs[device.id]!;
        } finally { pair.free(); }
      }
    }
    const ciphertext = session.encrypt(JSON.stringify({ header: header(head), body }));
    file.outgoing[slot] = { pickle: session.pickle(pickleKey), id: session.session_id, epoch: recipients.epoch, createdAt: rotate ? Date.now() : prior.createdAt, count: rotate ? 1 : prior.count + 1 };
    const unsigned = { ...header(head), identityKey: file.device.identityKey, epoch: recipients.epoch, groupSession: session.session_id, ciphertext, keys: packets, recipients: recipients.devices.map(d => d.id).sort(), ...(body.content?.attachments?.length && { attachments: body.content.attachments.map(a=>a.id) }) };
    return { ...unsigned, signature: await signChat(chainId, "event", unsigned, signer) };
  } finally { session.free(); pickleKey.fill(0); }
}

export async function decryptChatEvent(file: ChatCryptoFile, chainId: string, event: ChatWireEvent, keyEvent?: ChatWireEvent): Promise<ChatPlainEvent> {
  if (!verifyChat(chainId, "event", unsignedChatEvent(event), event.signature, event.sender)) throw new Error("Message signature does not match its author");
  if (!event.recipients.includes(file.device.id)) throw new Error("This message was sent before this browser was linked");
  const lib = await chatOlm(), pickleKey = fromBase64url(file.pickleKey);
  try {
    if (!file.incoming[event.groupSession]) {
      const grant = keyEvent ?? event;
      if (grant.sender !== event.sender || grant.device !== event.device || grant.group !== event.group || grant.channel !== event.channel || grant.epoch !== event.epoch || grant.groupSession !== event.groupSession
        || !verifyChat(chainId, "event", unsignedChatEvent(grant), grant.signature, grant.sender)) throw new Error("Invalid conversation key delivery");
      const packet = grant.keys.find(k => k.device === file.device.id && k.account === file.device.account);
      if (!packet || packet.identityKey !== grant.identityKey) throw new Error("The conversation key is not available on this browser");
      const wire = new lib.OlmMessage(packet.type, fromBase64url(packet.body));
      let pair: Olm.Session | undefined, plaintext: string;
      const priorPair = file.pairs[`${grant.device}:${packet.sessionId}`] ?? file.pairs[grant.device];
      try {
        if (priorPair && priorPair.sessionId === packet.sessionId && priorPair.identityKey === grant.identityKey) { pair = lib.Session.from_pickle(priorPair.pickle, pickleKey); plaintext = pair.decrypt(wire); }
        else {
          if (packet.type !== 0) throw new Error("The initial device key delivery is missing");
          const account = lib.Account.from_pickle(file.account, pickleKey);
          try {
            const result = account.create_inbound_session(grant.identityKey, wire);
            try { pair = result.session; plaintext = result.plaintext; } finally { result.free(); }
            file.account = account.pickle(pickleKey);
          } finally { account.free(); }
        }
        const decoded = JSON.parse(plaintext!);
        if (decoded.domain !== "osp/chat-session/v1" || decoded.group !== event.group || decoded.channel !== event.channel || decoded.epoch !== event.epoch || decoded.sessionId !== event.groupSession) throw new Error("Conversation key belongs to a different channel");
        const inbound = new lib.InboundGroupSession(decoded.sessionKey, lib.GroupSessionVersion.V1);
        try {
          if (inbound.session_id !== event.groupSession) throw new Error("Conversation key does not match the message");
          file.incoming[event.groupSession] = { pickle: inbound.pickle(pickleKey), epoch: event.epoch, sender: event.sender, device: event.device, group: event.group, channel: event.channel };
          file.pairs[grant.device] = { pickle: pair!.pickle(pickleKey), sessionId: pair!.session_id, identityKey: grant.identityKey };
          file.pairs[`${grant.device}:${pair!.session_id}`] = file.pairs[grant.device]!;
        } finally { inbound.free(); }
      } finally { pair?.free(); wire.free(); }
    }
    const saved = file.incoming[event.groupSession]!;
    if (saved.sender !== event.sender || saved.device !== event.device || saved.epoch !== event.epoch || saved.group !== event.group || saved.channel !== event.channel) throw new Error("Message session has an invalid channel binding");
    const inbound = lib.InboundGroupSession.from_pickle(saved.pickle, pickleKey);
    try {
      const decrypted = inbound.decrypt(event.ciphertext);
      try {
        const decoded = JSON.parse(decrypted.plaintext);
        if (canonicalJson(decoded.header) !== canonicalJson(header(event))) throw new Error("Message authentication context does not match");
        if(canonicalJson(decoded.body?.content?.attachments?.map((a:ChatAttachment)=>a.id)??[])!==canonicalJson(event.attachments??[]))throw Error("The encrypted attachments do not match the authorized upload list");
        const index = `${event.groupSession}:${decrypted.message_index}`;
        if (file.seen[index] && file.seen[index] !== event.id) throw new Error("Duplicate encryption index with a different message ID");
        file.seen[index] = event.id;
        saved.pickle = inbound.pickle(pickleKey);
        return decoded.body as ChatPlainEvent;
      } finally { decrypted.free(); }
    } finally { inbound.free(); }
  } finally { pickleKey.fill(0); }
}

export function encryptChatFile(bytes: Uint8Array, name: string, mime: string): { attachment: ChatAttachment; ciphertext: Uint8Array } {
  const id = chatId(), key = randomBytes(32), nonce = randomBytes(24);
  try {
    const ciphertext = xchacha20poly1305(key, nonce, utf8(`osp/chat-attachment/v1:${id}`)).encrypt(bytes);
    return { attachment: { id, name, mime, size: bytes.length, key: toBase64url(key), nonce: toBase64url(nonce), digest: toBase64url(sha256(ciphertext)) }, ciphertext };
  } finally { key.fill(0); }
}
export function decryptChatFile(bytes: Uint8Array, attachment: ChatAttachment): Uint8Array {
  if (toBase64url(sha256(bytes)) !== attachment.digest) throw new Error("Attachment is incomplete or has changed");
  const key = fromBase64url(attachment.key);
  try { return xchacha20poly1305(key, fromBase64url(attachment.nonce), utf8(`osp/chat-attachment/v1:${attachment.id}`)).decrypt(bytes); }
  finally { key.fill(0); }
}
