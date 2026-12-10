import { withoutMediaMarkers } from "../composer/mediaPlacement";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { LIFECYCLE } from "@osp/sdk";
import { useServices } from "../../api/services";
import type { PostView } from "../../api/indexer";
import { subscribeLiveUpdates } from "../../api/liveUpdates";
import { Icon } from "../../components/Icon";
import { Button, Empty, Notice, Spinner } from "../../components/ui";
import { useVault } from "../../vault/context";
import { errorMessage } from "../../util/format";
import { useCanAct } from "../session";
import { usePagedPosts } from "../feed/FeedPage";
import { usePostContent } from "../feed/usePostContent";
import type { ConversationTarget } from "../feed/PostExperience";
import { usePublishing } from "../composer/PublishingProvider";
import { PendingPosts } from "../composer/PendingPosts";
import { ReplyEditor } from "./ReplyEditor";
import { PostMarkdown } from "../../components/PostMarkdown";
import { CommentThread, CommentSummary, scrollToComment } from "./CommentThread";
import "./comments.css";

/** Read and reply without replacing or remounting the underlying feed. */
export default function ConversationSheet({ target, onClose }: { target: ConversationTarget; onClose: () => void }) {
  const { indexer } = useServices();
  const session = useVault(s => s.session);
  const viewer = session?.identity.account;
  const can = useCanAct(), publishing = usePublishing();
  const [post, setPost] = useState(target.post), [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false), [replying, setReplying] = useState<string>();
  const [editors, setEditors] = useState<PostView[]>([]), [revision, setRevision] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [checking, setChecking] = useState(true), [checkVersion, setCheckVersion] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null), dragged = useRef(false), title = useId();
  const drag = useRef<{ x: number; y: number; at: number; pointerId: number } | undefined>(undefined);
  const opened = usePostContent(post);
  const snippet = opened ? "content" in opened ? withoutMediaMarkers(opened.content.text) : "message" in opened ? opened.message : "This post is unavailable." : "Opening the original post…";
  const pending = publishing.posts.filter(draft => draft.replyTo === post.postId && !draft.edit);
  const replies = usePagedPosts(cursor => indexer.replies(post.postId, { viewer, ...(cursor && { cursor }), limit: 10 }), [indexer, post.postId, viewer], { indexer });
  const jump = (id: string) => scrollToComment(dialog.current, id);
  const startReply = (reply: PostView) => {
    if (!can.ok || post.state !== LIFECYCLE.ACTIVE || reply.state !== LIFECYCLE.ACTIVE) return;
    setExpanded(true);
    setEditors(current => current.some(item => item.postId === reply.postId) ? current : [...current, reply]);
    setReplying(reply.postId);
  };
  const closeEditor = (id: string) => {
    setEditors(current => current.filter(item => item.postId !== id));
    setReplying(current => current === id ? undefined : current);
  };
  useEffect(() => {
    let alive = true, request = 0;
    setChecking(true); setError("");
    const refresh = () => { const version = ++request; return indexer.post(target.post.postId, viewer).then(found => {
      if (!alive || version !== request) return;
      if (found?.postId === target.post.postId) { setPost(found); setError(""); }
      else setError("This conversation is no longer available.");
    }).catch(cause => { if (alive && version === request) setError(errorMessage(cause)); }).finally(() => { if (alive && version === request) setChecking(false); }); };
    void refresh();
    const stop = subscribeLiveUpdates(indexer, () => { void refresh(); });
    return () => { alive = false; stop(); };
  }, [indexer, target.post.postId, viewer, checkVersion]);
  useEffect(() => {
    const el = dialog.current, previous = document.activeElement as HTMLElement | null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    el?.showModal?.();
    return () => { el?.close?.(); document.documentElement.style.overflow = overflow; previous?.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport, el = dialog.current;
    if (!el) return;
    const update = () => {
      const height = viewport?.height ?? window.innerHeight;
      const bottom = Math.max(0, window.innerHeight - height - (viewport?.offsetTop ?? 0));
      el.style.setProperty("--comments-height", `${height}px`);
      el.style.setProperty("--comments-bottom", `${bottom}px`);
      setKeyboard(window.innerHeight - height > 120);
    };
    update(); viewport?.addEventListener("resize", update); viewport?.addEventListener("scroll", update); window.addEventListener("resize", update);
    return () => { viewport?.removeEventListener("resize", update); viewport?.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, []);
  useEffect(() => {
    if (!pending.length) return;
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") { void replies.refresh(true); target.onChanged?.(); } }, 3000);
    return () => clearInterval(timer);
  }, [pending.length, replies.refresh, target.onChanged]);
  return createPortal(<dialog ref={dialog} className={`conversation-sheet${expanded ? " is-expanded" : ""}${replying ? " is-writing" : ""}${keyboard ? " has-keyboard" : ""}`} aria-labelledby={title} data-no-swipe
    onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientY < rect.top || event.clientX < rect.left || event.clientX > rect.right) onClose(); } }}>
    <div className="conversation-top"
      onPointerDown={event => {
        if (event.button !== 0 || event.isPrimary === false) return;
        drag.current = { x: event.clientX, y: event.clientY, at: performance.now(), pointerId: event.pointerId };
        dragged.current = false;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={event => {
        if (!drag.current || drag.current.pointerId !== event.pointerId || !dialog.current) return;
        const distance = event.clientY - drag.current.y;
        if (Math.abs(distance) > 8) dragged.current = true;
        if (distance > 0 && distance > Math.abs(event.clientX - drag.current.x)) {
          dialog.current.classList.add("is-dragging");
          dialog.current.style.transform = `translateY(${distance}px)`;
        }
      }}
      onPointerUp={event => {
        const start = drag.current;
        drag.current = undefined;
        dialog.current?.classList.remove("is-dragging");
        dialog.current?.style.removeProperty("transform");
        if (!start || start.pointerId !== event.pointerId) return;
        const distance = event.clientY - start.y, vertical = Math.abs(distance) > Math.abs(event.clientX - start.x);
        if (vertical && Math.abs(distance) > 8) dragged.current = true;
        if (vertical && (distance >= 70 || distance > 30 && distance / Math.max(1, performance.now() - start.at) > .5)) onClose();
        else if (vertical && distance < -30) setExpanded(true);
      }}
      onPointerCancel={() => { drag.current = undefined; dialog.current?.classList.remove("is-dragging"); dialog.current?.style.removeProperty("transform"); }}>
      <button type="button" className="conversation-grab" aria-label={expanded ? "Collapse conversation" : "Expand conversation"} aria-expanded={expanded} title="Drag down to close. Press Escape to close."
        onClick={() => { if (dragged.current) { dragged.current = false; return; } setExpanded(value => !value); }}><span/></button>
      <header className="conversation-heading"><div><h2 id={title}>Conversation</h2><span>{post.replyCount} {post.replyCount === 1 ? "reply" : "replies"}</span></div></header>
    </div>
    <div className="conversation-original"><Icon name={post.audience === 0 ? "globe" : "lock"} size={16}/><div className="conversation-snippet"><PostMarkdown text={snippet}/></div></div>
    <div className="conversation-scroll">
      {error && <Notice kind="error">{error} <Button onClick={() => setCheckVersion(value => value + 1)}>Retry</Button></Notice>}
      {replies.error && <Notice kind="error">{replies.error} <Button onClick={() => void replies.refresh()}>Retry</Button></Notice>}
      <PendingPosts posts={pending} indexed={replies.items}/>
      {!replies.loading && !replies.items.length && !pending.length && <Empty>Start the conversation.</Empty>}
      <div className="conversation-replies">{replies.items.map(reply => <CommentThread key={`${viewer ?? "public"}:${reply.postId}`} post={reply} onReply={startReply} jump={jump} revision={revision} onChanged={() => { void replies.refresh(true); target.onChanged?.(); }}/>)}</div>
      {replies.loading && <Spinner label="Loading replies"/>}
      {replies.hasMore && <Button onClick={() => void replies.more()} disabled={replies.loading}>Load more replies</Button>}
    </div>
    <div className="conversation-reply-dock">
      {can.ok && post.state === LIFECYCLE.ACTIVE ? <>
        {editors.map(reply => <div key={`${viewer ?? "public"}:${reply.postId}`} className="conversation-editor-slot" hidden={replying !== reply.postId}>
          {reply.postId !== post.postId && <button type="button" className="conversation-replying-to" onClick={() => jump(reply.postId)}><span>Replying to</span><CommentSummary post={reply}/></button>}
          <ReplyEditor postId={reply.postId} active={replying === reply.postId} onCancel={() => closeEditor(reply.postId)} onSubmitted={() => { closeEditor(reply.postId); setRevision(value => value + 1); void replies.refresh(true); target.onChanged?.(); }}/>
        </div>)}
        {!replying && <button type="button" className="conversation-compose-prompt" disabled={checking || !!error} onClick={() => startReply(post)}><Icon name="message"/><span>Join the conversation…</span><Icon name="edit" size={18}/></button>}
        </>
        : <p className="hint">{can.reason || "This post is no longer accepting replies."} {!viewer && <Link to="/welcome" onClick={onClose}>Join Open Social</Link>}</p>}
    </div>
  </dialog>, document.body);
}
