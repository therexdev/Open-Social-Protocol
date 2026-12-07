import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { AUDIENCE } from "@osp/sdk";
import { Button, Field } from "../../components/ui";
import { MediaPhoto } from "../../components/MediaPhoto";
import { ClipPlayer } from "../media/ClipPlayer";
import { AccountPicker } from "../library/AccountPicker";
import { toBase64url } from "../../util/bytes";
import type { MediaAttachment } from "./publish";
import "./media-editor.css";
export function MediaEditor({ media, previews, disabled, parentAudience, parentSelected, space, onChange, onRemove, onClose, onVisibility }: {
  media: MediaAttachment[]; previews: Map<string,string>; disabled: boolean; parentAudience: number; parentSelected: string[]; space: boolean;
  onChange: (media: MediaAttachment[]) => void; onRemove: (index: number) => void; onClose: () => void;
  onVisibility: (index: number, change: Partial<MediaAttachment>) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const el = dialog.current!, previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (typeof el.showModal === "function") el.showModal();
    else { el.setAttribute("open", ""); el.querySelector<HTMLButtonElement>("button")?.focus(); }
    return () => {
      if (el.open && typeof el.close === "function") el.close();
      document.body.style.overflow = overflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, []);
  const patch = (index: number, value: Partial<MediaAttachment>) => onChange(media.map((item,i) => i === index ? { ...item,...value } : item));
  const move = (index: number, delta: number) => { const next = [...media]; [next[index],next[index + delta]] = [next[index + delta]!,next[index]!]; onChange(next); };
  return createPortal(<dialog ref={dialog} className="dialog media-edit-dialog" aria-labelledby={heading} aria-modal="true" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="media-edit-header"><div><h2 id={heading}>Edit Media</h2><span className="muted">{media.length} {media.length === 1 ? "attachment" : "attachments"}</span></div><Button variant="primary" onClick={onClose}>Done</Button></header>
    <ol className="media-edit-feed" aria-label="Selected media">{media.map((item,index) => <li className="media-edit-item" key={item.id ?? item.url}>
      <div className="media-edit-item-heading"><strong>Media {index + 1}</strong><div className="media-edit-item-actions"><Button variant="ghost" disabled={disabled || !index} aria-label={`Move media ${index + 1} earlier`} onClick={() => move(index,-1)}>↑</Button><Button variant="ghost" disabled={disabled || index === media.length - 1} aria-label={`Move media ${index + 1} later`} onClick={() => move(index,1)}>↓</Button><Button variant="ghost" disabled={disabled || !!item.child} aria-label={`Remove media ${index + 1}`} onClick={() => onRemove(index)}>Remove</Button></div></div>
      <div className="media-edit-visual">{previews.has(item.url) ? item.mime.startsWith("image/") ? <img className="media-edit-preview" src={previews.get(item.url)} alt={item.altText ?? ""} loading="lazy" decoding="async"/> : item.mime.startsWith("video/") ? <video className="media-edit-preview" controls playsInline preload="none" src={previews.get(item.url)}/> : <audio controls preload="none" src={previews.get(item.url)}/> : item.mime.startsWith("image/") ? <MediaPhoto location={item.url} hash={toBase64url(item.contentHash)} mime={item.mime} alt={item.altText} encryption={item.encryption} preview={false}/> : <ClipPlayer media={item}/>}</div>
      <Field label={<span>Caption<span className="visually-hidden"> for media {index + 1}</span></span>}>{id => <textarea id={id} aria-label={`Caption for media ${index + 1}`} placeholder="Add a caption…" value={item.caption ?? ""} maxLength={10_000} rows={2} disabled={disabled} onChange={event => patch(index,{caption:event.target.value})}/>}</Field>
      <details className="media-edit-options"><summary>Accessibility text</summary>
        <Field label="Accessibility text (optional)">{id => <input id={id} maxLength={160} value={item.altText ?? ""} disabled={disabled} onChange={event => patch(index,{altText:event.target.value})}/>}</Field>
      </details>
      {!space && media.length > 1 && <details className="media-edit-options"><summary>Who can see this media</summary><select aria-label={`Audience for media ${index + 1}`} disabled={disabled} value={item.followParent === false ? item.audience ?? parentAudience : "follow"} onChange={event => void onVisibility(index,event.target.value === "follow" ? {followParent:true,audience:undefined,selectedAccounts:parentSelected} : {followParent:false,audience:Number(event.target.value),selectedAccounts:item.selectedAccounts ?? parentSelected})}>
        <option value="follow">Same as post</option><option value={AUDIENCE.EVERYONE}>Public</option><option value={AUDIENCE.FRIENDS}>Private · friends</option><option value={AUDIENCE.CUSTOM}>Private · selected people</option>
      </select>{item.followParent === false && item.audience === AUDIENCE.CUSTOM && <AccountPicker value={item.selectedAccounts ?? []} disabled={disabled} onChange={accounts => patch(index,{selectedAccounts:accounts})}/>}</details>}
    </li>)}</ol>
  </dialog>,document.body);
}
