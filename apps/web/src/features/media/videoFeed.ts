import { isClipLocation, LIFECYCLE } from "@osp/sdk";
import type { FeedQuery, Page, PostView } from "../../api/indexer";

export const isVideoMedia = (media: { mime: string; locations: string[] }) =>
  media.mime.startsWith("video/") && isClipLocation(media.locations[0]);

/** Filter ledger metadata before opening bodies or fetching media. Older indexers
 * work without a backend update. Private envelopes are checked locally. */
export async function loadVideoPage(
  load: (query: FeedQuery) => Promise<Page<PostView>>, query: FeedQuery, progress?: (items: PostView[]) => void,
): Promise<Page<PostView>> {
  if (query.scope === "friends" && !query.viewer) return { items: [], nextCursor: null };
  let cursor = query.cursor;
  const visited = new Set<string | undefined>();
  const items = new Map<string, PostView>();
  for (let pages = 0; pages < 5; pages++) {
    visited.add(cursor);
    const page = await load({ ...query, media: "video", cursor, limit: 60, deferContent: true });
    for (const post of page.items) {
      if (post.state !== LIFECYCLE.ACTIVE || post.replyTo || post.galleryOnly) continue;
      if (post.audience === 0 ? post.media.some(isVideoMedia) : !!query.viewer) items.set(post.postId, post);
    }
    const next = page.nextCursor && !visited.has(page.nextCursor) ? page.nextCursor : null;
    if (items.size) progress?.([...items.values()]);
    if (items.size >= 3 || !next || pages === 4) return { items: [...items.values()], nextCursor: next };
    cursor = next;
  }
  return { items: [], nextCursor: null };
}
