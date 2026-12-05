import { copyText } from "../../util/clipboard";
import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import type { PostView } from "../../api/indexer";
import { Button } from "../../components/ui";
import { Icon } from "../../components/Icon";

export function postPermalink(postId: string): string {
  return `https://opensocial.online/post/${encodeURIComponent(postId)}`;
}

export function xShareUrl(postId: string): string {
  return `https://x.com/intent/post?${new URLSearchParams({ text: "Check out this post on OpenSocial", url: postPermalink(postId) })}`;
}

/** Copying a link is available to guests and for private posts; access stays unchanged. */
export interface ShareControl { open: () => void }
export function ShareMenu({ ref, post, canQuote, shareText, shareUrl, title = "Share this post" }: { ref?: Ref<ShareControl>; post: PostView; canQuote: boolean; shareText?: string; shareUrl?: string; title?: string }) {
  const [open, setOpen] = useState(false), [message, setMessage] = useState("");
  const trigger = useRef<HTMLDivElement>(null), menu = useRef<HTMLDialogElement>(null), id = useId();
  const close = (restore = true) => {
    const dialog = menu.current;
    if (dialog?.open) {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    }
    setOpen(false);
    if (restore) trigger.current?.querySelector("button")?.focus({ preventScroll: true });
  };
  const show = () => { setMessage(""); setOpen(true); };
  useImperativeHandle(ref, () => ({ open: show }));
  useEffect(() => {
    const dialog = menu.current;
    if (!open || !dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLElement>("[data-share-choice]")?.focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const items = Array.from(dialog.querySelectorAll<HTMLElement>("[data-share-choice]"));
      const current = items.indexOf(document.activeElement as HTMLElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
      items[next]?.focus({ preventScroll: true });
    };
    // Keep Escape scoped to this dialog when sharing a comment from a conversation.
    dialog.addEventListener("keydown", keydown);
    return () => {
      dialog.removeEventListener("keydown", keydown);
      if (dialog.open && typeof dialog.close === "function") dialog.close();
    };
  }, [open]);
  return <div className="share-control" ref={trigger}>
    <Button variant="ghost" className="engagement-icon" aria-label="Share post" title="Share" aria-haspopup="dialog" aria-expanded={open} aria-controls={id}
      onClick={() => open ? close() : show()}><Icon name="share" size={18}/></Button>
    {open && createPortal(<dialog className="share-menu share-dialog" id={id} ref={menu} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onClose={event => { event.stopPropagation(); close(); }}
      onClick={event => {
        event.stopPropagation();
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
      }}>
      <header className="share-dialog-heading"><h2 id={`${id}-title`}>{title}</h2><button type="button" className="icon-button" aria-label="Close share options" onClick={() => close()}><Icon name="close" size={18}/></button></header>
      <div className="share-dialog-choices">
        {canQuote ? <Link data-share-choice to={`/compose?quote=${encodeURIComponent(post.postId)}&version=${encodeURIComponent(post.contentHash)}`} onClick={() => close(false)}><Icon name="share" size={22}/><span><strong>Open Social</strong><small>Share with a post of your own</small></span></Link>
          : <p className="hint">Only public posts can be quoted. A private link keeps its reading permissions.</p>}
        <a data-share-choice href={shareText ? `https://x.com/intent/post?${new URLSearchParams({text:shareText,url:shareUrl ?? postPermalink(post.postId)})}` : xShareUrl(post.postId)} target="_blank" rel="noopener noreferrer" onClick={() => close()}><span aria-hidden="true" style={{fontSize:22}}>𝕏</span><span><strong>Share on X</strong><small>Open a draft with this post’s link</small></span></a>
        <button type="button" data-share-choice aria-label="Copy Link" onClick={() => {
          void copyText(shareUrl ?? postPermalink(post.postId)).then(() => { setMessage("Link copied"); close(); }, () => { setMessage("Could not copy the link. Open the post and copy its address."); close(); });
        }}><Icon name="link" size={22}/><span><strong>Copy Link</strong><small>Share a link anywhere</small></span></button>
      </div>
    </dialog>, document.body)}
    <span className="share-status" role="status">{message}</span>
  </div>;
}
