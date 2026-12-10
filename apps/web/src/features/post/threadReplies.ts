import type { Page, PostView } from "../../api/indexer";

interface BranchPage extends Page<PostView> { cursors: string[] }
export interface ReplyThread { root: string; pages: Map<string, BranchPage> }
export const newReplyThread = (root: string): ReplyThread => ({ root, pages: new Map() });

/** Parent before child, with every descendant at the same visual depth. */
export function threadComments(thread: ReplyThread): PostView[] {
  const result: PostView[] = [], seen = new Set([thread.root]);
  const children = (parent: string) => [...(thread.pages.get(parent)?.items ?? [])];
  const stack = children(thread.root).reverse();
  while (stack.length) {
    const post = stack.pop()!;
    if (seen.has(post.postId)) continue;
    seen.add(post.postId); result.push(post);
    stack.push(...children(post.postId).reverse());
  }
  return result;
}

export function nextReplyBranch(thread: ReplyThread): { parent: string; cursor?: string } | undefined {
  if (!thread.pages.has(thread.root)) return { parent: thread.root };
  for (const post of threadComments(thread)) {
    if (post.replyCount > 0 && !thread.pages.has(post.postId)) return { parent: post.postId };
  }
  for (const parent of [thread.root, ...threadComments(thread).map(post => post.postId)]) {
    const cursor = thread.pages.get(parent)?.nextCursor;
    if (cursor) return { parent, cursor };
  }
}

export function mergeReplyPage(thread: ReplyThread, parent: string, page: Page<PostView>, cursor?: string, refresh = false): ReplyThread {
  const previous = thread.pages.get(parent);
  // Accept only direct children of the requested parent, even on a bad indexer response.
  const incoming = page.items.filter(post => post.replyTo === parent && post.postId !== thread.root && post.postId !== parent);
  const connected = incoming.some(post => previous?.items.some(old => old.postId === post.postId));
  const items = new Map((cursor ? previous?.items ?? [] : incoming).map(post => [post.postId, post]));
  if (cursor) for (const post of incoming) items.set(post.postId, post);
  else if (refresh && connected && page.nextCursor) for (const post of previous?.items ?? []) if (!items.has(post.postId)) items.set(post.postId, post);
  const cursors = [...new Set([...(cursor || refresh && connected ? previous?.cursors ?? [] : []), ...(cursor ? [cursor] : [])])];
  const next = refresh && connected && previous && previous.cursors.length && page.nextCursor ? previous.nextCursor : page.nextCursor;
  const nextCursor = next && !cursors.includes(next) ? next : null;
  const pages = new Map(thread.pages);
  pages.set(parent, { items: [...items.values()], nextCursor, cursors });
  return { ...thread, pages };
}
