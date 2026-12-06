import { fromBase64url, toBase64url } from "./encoding.js";
import { formatWalletAmount } from "./wallet.js";

export interface NotificationTarget {
  kind: string;
  actor: string;
  postId?: string;
  data?: unknown;
}

function dataOf(n: NotificationTarget): Record<string, unknown> {
  return n.data && typeof n.data === "object" ? n.data as Record<string, unknown> : {};
}

function targetBytes(n: NotificationTarget): Uint8Array {
  try { return n.postId ? fromBase64url(n.postId) : new Uint8Array(); }
  catch { return new Uint8Array(); }
}

/** Shared by in-app cards and phone alerts. Destinations never come from event URLs. */
export function notificationDestination(n: NotificationTarget): string {
  const profile = `/u/${encodeURIComponent(n.actor)}`;
  if (n.kind === "friend_request") return `/friends?tab=requests#friend-request-${encodeURIComponent(n.actor)}`;
  if (n.kind === "friend_accepted") return profile;
  if (n.kind === "recovery" || n.kind === "device") return "/settings?section=devices";
  if (n.postId) {
    const target = targetBytes(n);
    if (target.length === 65 && target[0] === 2) return `/music/${toBase64url(target.slice(1, 33))}#track-comments`;
    if (target.length === 33 && target[0] === 1) return `/music/${toBase64url(target.slice(1))}`;
    const data = dataOf(n);
    const reply = n.kind === "reply" && typeof data.replyId === "string" ? data.replyId : undefined;
    return `/post/${encodeURIComponent(reply || n.postId)}${n.kind === "reply" && !reply ? "#post-comments" : ""}`;
  }
  if (n.kind === "role") return "/spaces";
  return profile;
}

export function notificationText(value: unknown, fallback: string, limit = 200): string {
  if (typeof value !== "string") return fallback;
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim().slice(0, limit) || fallback;
}

/** Event metadata only: no post bodies, private comments, keys or chat plaintext. */
export function notificationPreview(n: NotificationTarget & { id: string }, actorName?: string) {
  const actor = notificationText(actorName, "Someone", 80), data = dataOf(n), target = targetBytes(n);
  const subject = target.length === 65 && target[0] === 2 || data.comment ? "comment" : target.length === 33 && target[0] === 1 ? "track" : "post";
  const amount = typeof data.value === "string" && /^\d{1,20}$/.test(data.value) && BigInt(data.value) <= 0xffffffffffffffffn ? formatWalletAmount(data.value, 8) : undefined;
  const content: Record<string, [string, string]> = {
    friend_request: ["Friend request", `${actor} sent you a friend request.`],
    friend_accepted: ["Friend request accepted", `${actor} accepted your friend request.`],
    appreciation: ["Appreciation received", `${actor} sent you${amount ? ` ${amount} OSAT` : " appreciation"} for your ${subject}.`],
    reaction: ["New appreciation", `${actor} appreciated your ${subject}.`],
    reply: ["New reply", `${actor} replied to your ${subject}.`],
    keys: ["Private sharing", `${actor} shared access to private posts with you.`],
    role: ["Space update", `${actor} updated your role in a space.`],
    label: ["Post update", `${actor} added a label to your post.`],
    recovery: ["Account recovery", "Your account recovery was updated."],
    device: ["Account security", "A device linked to your account was updated."],
  };
  const [title, body] = Object.hasOwn(content, n.kind) ? content[n.kind]! : ["New activity", `${actor} shared an update with you.`];
  return { title: `Open Social · ${title}`, body, url: notificationDestination(n), tag: `opensocial-activity-${n.id}` };
}
