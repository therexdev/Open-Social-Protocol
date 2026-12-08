import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AUDIENCE } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { Avatar, Icon } from "../../components/Icon";
import { Button, AccountLink } from "../../components/ui";
import { useSession } from "../session";
import { useProfileName } from "../profile/useProfileName";
import { audienceLabel } from "../feed/PostCard";
import type { DraftRecord } from "../../vault/store";
import { usePublishing } from "./PublishingProvider";
import { indexedDraft, removeDraft } from "./drafts";
export { indexedDraft } from "./drafts";
import { QuotePreview } from "../feed/QuotePreview";
import { withoutMediaMarkers } from "./mediaPlacement";
import { PostText } from "../feed/PostText";
import { MediaPhoto } from "../../components/MediaPhoto";

function PendingEdit({ draft }: { draft: DraftRecord }) {
  const publishing = usePublishing(), session = useSession();
  const [error, setError] = useState(""), [discarding, setDiscarding] = useState(false);
  const failed = draft.state === "failed", unknown = draft.state === "unknown";
  const conflict = failed && draft.lastError?.startsWith("This post changed after the editor opened.");
  const discard = async () => {
    if (!session || discarding) return;
    setDiscarding(true); setError("");
    try { await removeDraft(session, draft.id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setDiscarding(false); }
  };
  return <aside className="post pending-post pending-edit" aria-label={`Your edit: ${failed ? "not saved" : draft.state === "published" ? "saved" : "saving"}`}>
    <div className="pending-edit-status" role="status"><Icon name={failed ? "info" : draft.state === "published" ? "check" : "clock"} size={18}/><strong>{failed ? "Edit not saved" : unknown ? "Edit still confirming" : draft.state === "published" ? "Edit saved · updating your feed" : "Saving your edit…"}</strong></div>
    {conflict ? <p>The published post has a newer version. Your changes are saved in Unsent drafts for review.</p> : draft.lastError ? <p>{draft.lastError}</p> : unknown ? <p>Your changes are saved while we check confirmation.</p> : null}
    <div className="row">
      <Link className="btn btn-ghost" to={`/post/${draft.edit!.postId}`}>Open current post</Link>
      {unknown && <Button variant="ghost" onClick={() => void publishing.check()}>Check status</Button>}
      {failed && <>
        {!conflict && <Button onClick={() => { setError(""); void publishing.start({ draft }).catch(cause => setError(cause instanceof Error ? cause.message : String(cause))); }}>Try again</Button>}
        <Link className="btn btn-ghost" to={`/compose?draft=${draft.id}`}>Review saved edit</Link>
        <Button variant="ghost" disabled={!session || discarding} onClick={() => void discard()}>Discard edit</Button>
      </>}
    </div>
    {error && <p role="alert">{error}</p>}
  </aside>;
}

function PendingPost({ draft }: { draft: DraftRecord }) {
  const name = useProfileName(draft.account), publishing = usePublishing();
  const [localError, setLocalError] = useState("");
  const failed = draft.state === "failed", unknown = draft.state === "unknown";
  const progress = publishing.progress?.[draft.id];
  const active = !failed && !unknown && draft.state !== "published";
  const percent = progress?.totalBytes ? Math.floor(progress.uploadedBytes / progress.totalBytes * 100) : 0;
  const size = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MiB` : `${(n / 1024).toFixed(1)} KiB`;
  return <article className={`post pending-post ${failed ? "post-needs-attention" : ""}`} aria-label={`Your ${draft.edit ? "edit" : "post"}: ${failed ? "not sent" : draft.state === "published" ? "published" : "posting"}`}>
    <header className="post-header">
      <Avatar account={draft.account} name={name}/>
      <div className="post-heading"><AccountLink account={draft.account} name={name} className="post-author"/>
        <span className="post-meta pending-status" role="status">{active && <span className="spinner" aria-hidden="true"/>}{failed ? "Not sent · saved on this device" : unknown ? "Still confirming · saved on this device" : draft.state === "published" ? "Published · updating your feed" : progress?.stage === "uploading" ? `Uploading · ${percent}%` : progress?.stage === "publishing" ? "Publishing post…" : draft.state === "queued" && !progress ? draft.lastError ? "Waiting to send…" : "Queued to send…" : "Preparing post…"}</span>
      </div>
      <span className={`chip chip-${draft.audience === AUDIENCE.EVERYONE ? "public" : "friends"}`}><Icon name={draft.audience === AUDIENCE.EVERYONE ? "globe" : "lock"} size={13}/>{audienceLabel(draft.audience)}</span>
    </header>
    {active && progress && progress.totalBytes > 0 && <div className="pending-upload" aria-label="Upload progress">
      <progress max={progress.totalBytes} value={progress.uploadedBytes} aria-label="Uploaded bytes"/>
      <p className="hint">{size(progress.uploadedBytes)} of {size(progress.totalBytes)} uploaded · {size(Math.max(0, progress.totalBytes - progress.uploadedBytes))} left</p>
      {progress.stage === "publishing" && <p className="hint">Upload complete. Waiting for the post to confirm.</p>}
    </div>}
    {draft.serverJob && draft.state !== "published" && <p className="hint" role="status">Received by server. You can close the app; storage and publishing will finish in the background.</p>}
    {draft.media && draft.media.length > 3 && <p className="hint">+{draft.media.length - 3} more attachments</p>}
    {draft.edit && <p className="muted">Your updated post</p>}
    {draft.replyTo && <p className="muted">Reply to <Link to={`/post/${draft.replyTo}`}>a post</Link></p>}
    <div className="post-body"><PostText text={withoutMediaMarkers(draft.text)}/>
      {draft.media?.slice(0, 3).map((m,i) => (m.url.startsWith("osp-clip://") || m.url.startsWith("osp-file:")) ? <p key={m.url} className="hint"><Icon name={m.mime.startsWith("video/") ? "camera" : "mic"}/> {m.mime.startsWith("video/") ? "Video" : "Audio recording"} · {(m.size / 1024).toFixed(0)} KiB</p> : (m.url.startsWith("ipfs://") || m.url.startsWith("osp-photo://")) ? <MediaPhoto key={`${m.url}:${i}`} location={m.url} hash={m.contentHash} mime={m.mime} thumbnail={m.videoPoster} alt={m.altText} encryption={m.encryption}/> : <p key={`${m.url}:${i}`}><a href={m.url} target="_blank" rel="noreferrer noopener">{m.altText || m.url}</a></p>)}
    </div>
    {draft.quote && <QuotePreview quote={draft.quote}/>}
    {draft.state === "queued" && draft.lastError && <footer className="pending-actions" role="status"><p>{draft.lastError}</p><Link to="/compose">View posting queue</Link></footer>}
    {(failed || unknown) && <footer className="pending-actions">
      <p>{localError || (failed ? draft.lastError : "You can keep browsing. We’re checking whether your post was published.")}</p>
      <div className="row">
        {unknown && <Button variant="ghost" onClick={() => void publishing.check()}>Check status</Button>}
        <Button onClick={() => { setLocalError(""); void publishing.start({ draft }).catch(error => setLocalError(error instanceof Error ? error.message : String(error))); }}>{unknown ? "Try again safely" : "Try again"}</Button>
        {failed && <Link className="btn btn-ghost" to={`/compose?draft=${draft.id}`}>Edit saved post</Link>}
      </div>
    </footer>}
  </article>;
}
export function PendingPosts({ posts, indexed }: { posts: DraftRecord[]; indexed: PostView[] }) {
  const session = useSession();
  useEffect(() => {
    if (!session) return;
    for (const draft of posts) if (indexedDraft(draft, indexed)) void removeDraft(session, draft.id).catch(() => undefined);
  }, [session, posts, indexed]);
  return <div className="post-list pending-posts">{posts.filter(d => !indexedDraft(d, indexed)).map(d => d.edit ? <PendingEdit key={d.id} draft={d}/> : <PendingPost key={d.id} draft={d}/>)}</div>;
}
