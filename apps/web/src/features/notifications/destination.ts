import { toBase64url } from "@osp/sdk";
import type { NotificationView } from "../../api/indexer";
import { bytesOf } from "../../util/bytes";

/** Keep alert cards and their destinations together; links never come from supplied URLs. */
export function notificationDestination(n: NotificationView): string {
  const profile = `/u/${encodeURIComponent(n.actor)}`;
  if (n.kind === "friend_request") return `/friends?tab=requests#friend-request-${encodeURIComponent(n.actor)}`;
  if (n.kind === "friend_accepted") return profile;
  if (n.kind === "recovery" || n.kind === "device") return "/settings?section=devices";
  if (n.postId) {
    const target = bytesOf(n.postId);
    if (target.length === 65 && target[0] === 2) return `/music/${toBase64url(target.slice(1, 33))}#track-comments`;
    if (target.length === 33 && target[0] === 1) return `/music/${toBase64url(target.slice(1))}`;
    // Replies are posts of their own. Opening that ID lands on the actual comment.
    const reply = n.kind === "reply" && typeof n.data?.replyId === "string" ? n.data.replyId : undefined;
    return `/post/${encodeURIComponent(reply || n.postId)}${n.kind === "reply" && !reply ? "#post-comments" : ""}`;
  }
  if (n.kind === "role") return "/spaces";
  return profile;
}
