import { LIFECYCLE } from "@osp/sdk";
import type { FeedQuery, Page, PostView } from "../../api/indexer";

export const isImageMedia = (media: { mime: string; locations: string[] }) => media.mime.startsWith("image/") && media.locations.length > 0;

/** Use existing feed reads, filtering public metadata before opening private envelopes locally. */
export async function loadImagePage(load: (query: FeedQuery) => Promise<Page<PostView>>, query: FeedQuery, progress?: (items: PostView[]) => void): Promise<Page<PostView>> {
  if (query.scope === "friends" && !query.viewer) return { items: [], nextCursor: null };
  const visited = new Set<string | undefined>(), items = new Map<string, PostView>();
  let cursor = query.cursor;
  for (let pageNumber = 0; pageNumber < 5; pageNumber++) {
    visited.add(cursor);
    const page = await load({ ...query, media: "image", cursor, limit: 60, deferContent: true });
    for (const post of page.items) {
      if (post.state !== LIFECYCLE.ACTIVE || post.replyTo) continue;
      if (post.audience === 0 ? post.media.some(isImageMedia) : !!query.viewer) items.set(post.postId, post);
    }
    const next = page.nextCursor && !visited.has(page.nextCursor) ? page.nextCursor : null;
    if (items.size) progress?.([...items.values()]);
    if (items.size >= 6 || !next || pageNumber === 4) return { items: [...items.values()], nextCursor: next };
    cursor = next;
  }
  return { items: [], nextCursor: null };
}
