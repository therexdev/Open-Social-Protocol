import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { useLiveRefresh } from "../../api/liveUpdates";
import { Avatar, Icon } from "../../components/Icon";
import { Button, Notice, Spinner } from "../../components/ui";
import { markdownText } from "../../util/markdownText";
import { errorMessage } from "../../util/format";
import { useVault } from "../../vault/context";
import { PostCard } from "../feed/PostCard";
import { usePostContent } from "../feed/usePostContent";
import { useProfileName } from "../profile/useProfileName";
import { usePublishing } from "../composer/PublishingProvider";
import { PendingPosts } from "../composer/PendingPosts";
import { withoutMediaMarkers } from "../composer/mediaPlacement";
import { mergeReplyPage, newReplyThread, nextReplyBranch, threadComments } from "./threadReplies";

export function CommentSummary({ post }: { post: PostView }) {
  const content = usePostContent(post), name = useProfileName(post.author);
  const text = content && "content" in content
    ? markdownText(withoutMediaMarkers(content.content.text)).replace(/\s+/g, " ").trim().slice(0, 140) || "Attachment"
    : content && "message" in content ? content.message : "Loading comment…";
  return <><Avatar account={post.author} name={name} preview={false}/><span className="comment-summary-text"><strong>{name}</strong><span>{text}</span></span></>;
}

export function commentAnchor(postId: string) { return `conversation-comment-${postId}`; }
export function scrollToComment(scope: HTMLElement | null, postId: string) {
  const target = scope?.querySelector<HTMLElement>(`[id="${CSS.escape(commentAnchor(postId))}"]`);
  if (!target) return;
  const collapsed = target.closest<HTMLElement>(".comment-thread-children[hidden]");
  if (collapsed) {
    const toggle = scope?.querySelector<HTMLButtonElement>(`[aria-controls="${CSS.escape(collapsed.id)}"]`);
    if (!toggle) return;
    toggle.click();
    requestAnimationFrame(() => { if (scope?.isConnected) scrollToComment(scope, postId); });
    return;
  }
  // Scroll only this conversation; scrollIntoView can move the feed beneath a modal.
  const scroller = target.closest<HTMLElement>(".conversation-scroll") ?? scope;
  if (scroller) {
    const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 8;
    scroller.scrollTo?.({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  target.focus({ preventScroll: true });
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) target.animate?.([{ backgroundColor: "var(--surface-2)" }, { backgroundColor: "transparent" }], { duration: 1100 });
}

/** The loader follows on-chain replyTo edges; flattening changes presentation only. */
export function CommentThread({ post, onReply, onChanged, jump, revision = 0 }: {
  post: PostView; onReply: (post: PostView) => void; onChanged: () => void;
  jump: (id: string) => void; revision?: number;
}) {
  const { indexer } = useServices(), viewer = useVault(s => s.session?.identity.account);
  const publishing = usePublishing(), groupId = useId();
  const [expanded, setExpanded] = useState(false), [preview, setPreview] = useState<PostView>();
  const [thread, setThread] = useState(() => newReplyThread(post.postId));
  const [loading, setLoading] = useState(false), [error, setError] = useState("");
  const current = useRef(thread), busy = useRef(false), generation = useRef(0), refreshOffset = useRef(0);
  const pendingParents = useRef<string[]>([]);
  current.current = thread;
  useEffect(() => {
    const version = ++generation.current;
    setPreview(undefined); setError(""); busy.current = false;
    const fresh = newReplyThread(post.postId); current.current = fresh; setThread(fresh);
    return () => { if (generation.current === version) generation.current++; };
  }, [indexer, viewer, post.postId]);
  useEffect(() => {
    if (!post.replyCount || expanded) return;
    let active = true;
    void indexer.replies(post.postId, { viewer, limit: 1 }).then(page => {
      if (active) setPreview(page.items.find(item => item.replyTo === post.postId));
    }).catch(() => { /* The expansion control still provides retry and error feedback. */ });
    return () => { active = false; };
  }, [indexer, viewer, post.postId, post.replyCount, expanded, revision]);

  const read = useCallback(async (refresh = false) => {
    if (busy.current) return;
    busy.current = true; setLoading(true); setError("");
    const version = generation.current;
    let next = current.current;
    try {
      const known = [...next.pages.keys()].filter(id => id !== post.postId);
      // Bound background reads as well as expansion, even for very large threads.
      const parents = refresh ? [...new Set([post.postId, ...pendingParents.current, ...Array.from({ length: Math.min(3, known.length) }, (_, i) => known[(refreshOffset.current + i) % known.length]!)])].slice(0, 4) : [];
      if (known.length) refreshOffset.current = (refreshOffset.current + 3) % known.length;
      for (let i = 0; i < 4; i++) {
        const branch = refresh ? parents[i] ? { parent: parents[i]! } : undefined : nextReplyBranch(next);
        if (!branch) break;
        const page = await indexer.replies(branch.parent, { viewer, limit: 10, ...("cursor" in branch && branch.cursor ? { cursor: branch.cursor as string } : {}) });
        if (generation.current !== version) return;
        next = mergeReplyPage(next, branch.parent, page, "cursor" in branch ? branch.cursor as string : undefined, refresh);
        current.current = next; setThread(next);
      }
    } catch (cause) { if (generation.current === version) setError(errorMessage(cause)); }
    finally { if (generation.current === version) { busy.current = false; setLoading(false); } }
  }, [indexer, viewer, post.postId]);
  useEffect(() => { if (expanded) void read(current.current.pages.size > 0); }, [expanded, read]);
  useEffect(() => { if (expanded && revision) void read(true); }, [revision]);
  useLiveRefresh(indexer, () => read(true), expanded);
  const comments = threadComments(thread), byId = new Map([post, ...comments].map(item => [item.postId, item]));
  const pending = publishing.posts.filter(draft => !draft.edit && byId.has(draft.replyTo ?? ""));
  pendingParents.current = [...new Set(pending.map(draft => draft.replyTo!).filter(Boolean))];
  useEffect(() => {
    if (!pending.length) return;
    const timer = window.setInterval(() => { if (document.visibilityState !== "hidden") void read(true); }, 3000);
    return () => clearInterval(timer);
  }, [pending.length, read]);
  const show = () => setExpanded(true), toggle = () => setExpanded(value => !value);
  return <section className="comment-thread" aria-label="Comment thread">
    <div id={commentAnchor(post.postId)} className="comment-anchor" tabIndex={-1}>
      <PostCard post={post} onChanged={() => { onChanged(); if (expanded) void read(true); }} comment={{ onReply: () => { show(); onReply(post); }, onReplies: toggle }}/>
    </div>
    {(post.replyCount > 0 || comments.length > 0 || expanded || pending.length > 0) && <button type="button" className="comment-thread-preview" aria-expanded={expanded} aria-controls={groupId} onClick={toggle}>
      {!expanded && (preview ?? comments[0]) ? <CommentSummary post={(preview ?? comments[0])!}/> : <Icon name="message" size={17}/>}
      <span className="comment-thread-toggle">{expanded ? "Hide replies" : `View ${post.replyCount || comments.length || ""} ${post.replyCount === 1 ? "reply" : "replies"}`}</span><Icon name="chevron" size={16}/>
    </button>}
    <div id={groupId} className="comment-thread-children" hidden={!expanded}>
      {comments.map(comment => <div key={comment.postId} id={commentAnchor(comment.postId)} className="comment-anchor" tabIndex={-1}>
        <PostCard post={comment} onChanged={() => { onChanged(); void read(true); }} comment={{
          onReply: () => onReply(comment), onReplies: () => { void read(); },
          reference: <button type="button" className="comment-reply-reference" onClick={() => jump(comment.replyTo)}><Icon name="back" size={14}/><span>Replying to</span>{byId.get(comment.replyTo) ? <CommentSummary post={byId.get(comment.replyTo)!}/> : <span>comment</span>}</button>,
        }}/>
      </div>)}
      <PendingPosts posts={pending} indexed={comments}/>
      {error && <Notice kind="error">{error} <Button onClick={() => void read(!nextReplyBranch(current.current))}>Retry replies</Button></Notice>}
      {loading && <Spinner label="Loading replies"/>}
      {!loading && !error && !comments.length && !pending.length && <p className="hint">No replies yet. Be the first to reply.</p>}
      {!loading && nextReplyBranch(thread) && <Button variant="ghost" onClick={() => void read()}>Load more replies in this thread</Button>}
    </div>
  </section>;
}
