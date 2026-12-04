import {useLinkPreview,LinkPreview} from "../links/LinkPreview";
import { QuotePreview } from "../feed/QuotePreview";
import { markdownText } from "../../util/markdownText";
import { ZoomableImage } from "../../components/ZoomableImage";
import { MediaCapture, readRecording, type CapturedMedia, type ClipKind } from "../media/MediaCapture";
import { ClipPlayer } from "../media/ClipPlayer";
import { uploadKind } from "./uploadSelection";
import { prepareClip, prepareVideoClip } from "../media/clipArchive";
import { uploadHostedRecording } from "../media/hostedRecording";
import { isClipLocation } from "@osp/sdk";
import { createVideoPoster } from "../media/videoPoster";
import { GroupPicker } from "./GroupPicker";
import { AccountPicker } from "../library/AccountPicker";
import { prepareArchivedPhoto } from "./archivePhoto";
/** Text + audience + optional media reference, ending in an explicit confirmation dialog. */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AUDIENCE, LIMITS, POST_TEXT_MAX_CHARACTERS, voiceStorageUnits, validatePoll, PHOTO_MAX_BYTES, HOSTED_MEDIA_DEFAULT_MAX_BYTES, HOSTED_FILE_MAX_BYTES, MUSIC_MAX_BYTES, VOICE_MAX_BYTES, photoCost, requirePhotoLibrary } from "@osp/sdk";
import { usesExternalMedia } from "../../api/mediaStorage";
import { Button, ConfirmDialog, Field, Notice } from "../../components/ui";
import { errorMessage } from "../../util/format";
import type { DraftRecord } from "../../vault/store";
import { newDraft } from "./drafts";
import { buildContent, estimateEnvelopeBytes, type MediaAttachment } from "./publish";
import { usePublish } from "./usePublish";
import { useCanAct } from "../session";
import { useVault } from "../../vault/context";
import { bytesOf } from "../../util/bytes";
import { audienceLabel } from "../feed/PostCard";
import { Avatar, Icon } from "../../components/Icon";
import { useServices } from "../../api/services";
import { useVaultStore } from "../../vault/context";
import { preparePhotoWithPreview } from "./preparePhoto";
import { PhotoReadError } from "./preparePhoto";
import { MediaPhoto } from "../../components/MediaPhoto";
import { toBase64url } from "../../util/bytes";
import { RichPostEditor } from "./LazyRichPostEditor";
import { PostMarkdown } from "../../components/PostMarkdown";

export interface ComposerFormProps {
  quote?: DraftRecord["quote"];
  onClose?: () => void;
  replyGuard?: { parentHash: string; friendsEpoch?: number };
  /** Existing draft to resume (keeps its attempt id). */
  draft?: DraftRecord;
  replyTo?: string;
  edit?: DraftRecord["edit"] & { text: string; audience: number; media?: MediaAttachment[]; linkPreview?: DraftRecord["linkPreview"] };
  initialMode?: "post" | ClipKind;
  initialFiles?: File[];
  defaultAudience?: number;
  selectedAccounts?: string[];
  collectionId?: string;
  galleryOnly?: boolean;
  audienceLocked?: boolean;
  compact?: boolean;
  onSubmitted?: (draft: DraftRecord) => void;
  onCancel?: () => void;
}

export function ComposerForm({ draft, quote: initialQuote, onClose, replyTo, replyGuard, edit, initialMode = "post", initialFiles, defaultAudience = AUDIENCE.EVERYONE, selectedAccounts = [], collectionId: fixedCollectionId, galleryOnly = false, audienceLocked = false, compact = false, onSubmitted, onCancel }: ComposerFormProps) {
  const account = useVault((s) => s.account) ?? "";
  const session = useVault(s => s.session), vault = useVaultStore();
  const { resolved, protocol } = useServices();
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadController = useRef<AbortController | undefined>(undefined);
  const initialSelectionStarted = useRef(false);
  const recordMenu = useRef<HTMLDetailsElement>(null);
  const formattingId = useId();
  const [formattingVisible, setFormattingVisible] = useState(false);
  const previews = useRef(new Map<string,string>());
  const [uploadStatus,setUploadStatus] = useState("");
  const [fileReadFailed,setFileReadFailed] = useState(false);
  const can = useCanAct();
  const { start, ready } = usePublish();
  const [pollEnabled, setPollEnabled] = useState(!!draft?.poll);
  const [pollOptions, setPollOptions] = useState(draft?.poll?.options ?? ["", ""]);
  const [pollHours, setPollHours] = useState(24);
  const [text, setText] = useState(draft?.text ?? edit?.text ?? "");
  const [audience, setAudience] = useState<number>(draft?.audience ?? edit?.audience ?? defaultAudience);
  const [groupAudience, setGroupAudience] = useState(false);
  const [chosenGroup, setChosenGroup] = useState("");
  const collectionId = fixedCollectionId ?? draft?.collectionId ?? (groupAudience ? chosenGroup || undefined : undefined);
  const needsGroup = groupAudience && !collectionId;
  const [selected,setSelected] = useState(draft?.selectedAccounts ?? selectedAccounts);
  const [quote, setQuote] = useState(draft?.quote ?? initialQuote);
  const [alsoPost,setAlsoPost] = useState(!galleryOnly);
  const [media, setMedia] = useState<MediaAttachment[]>(draft?.media?.map(m => ({ ...m, contentHash: bytesOf(m.contentHash) })) ?? edit?.media ?? []);
  const link = useLinkPreview(text,media.length>0,draft?.linkPreview !== undefined ? draft.linkPreview : edit?.linkPreview);
  const [recordingKind, setRecordingKind] = useState<ClipKind | undefined>(initialMode === "post" ? undefined : initialMode);
  const [capturing, setCapturing] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [confirm, setConfirm] = useState<DraftRecord | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => () => { uploadController.current?.abort(); for (const url of previews.current.values()) URL.revokeObjectURL(url); previews.current.clear(); },[session]);
  useEffect(() => { setAttaching(false); setUploadStatus(""); if (!session) { setMedia([]); setRecordingKind(undefined); setConfirm(undefined); } },[session]);

  useEffect(() => {
    if (draft) {
      setText(draft.text);
      setPollEnabled(!!draft.poll);
      setPollOptions(draft.poll?.options ?? ["", ""]);
      setAudience(draft.audience);
      setMedia(draft.media?.map(m => ({ ...m, contentHash: bytesOf(m.contentHash) })) ?? []);
    }
  }, [draft]);

  const encrypted = audience !== AUDIENCE.EVERYONE;
  const bytes = useMemo(() => {
    try {
      return estimateEnvelopeBytes(buildContent({ text, media, linkPreview: link.stored, createdAt: Date.now() }), encrypted);
    } catch {
      return Number.POSITIVE_INFINITY;
    }
  }, [text, media, encrypted, link.stored]);
  const hosted = !!protocol && usesExternalMedia(protocol);
  const photoUnits = hosted ? 0 : media.reduce((sum, m) => sum + (m.archiveBytes && m.url.startsWith("osp-photo://") ? photoCost(m.size) : 0) + (m.videoPoster?.archiveBytes ? photoCost(m.videoPoster.size) : 0), 0);
  const voiceUnits = hosted ? 0 : media.filter(m => m.archiveBytes && m.url.startsWith("osp-clip://") && m.mime.startsWith("audio/")).reduce((sum, m) => sum + voiceStorageUnits(m.size), 0);
  const videoUploads = media.filter(m => m.archiveBytes && m.url.startsWith("osp-clip://") && m.mime.startsWith("video/")).length;
  const tokenFree = resolved.deployment?.economy === "token-free";
  const currency = resolved.network === "mainnet" ? "KOIN" : "tKOIN";
  const remaining = pollEnabled ? 500 - text.length : hosted ? POST_TEXT_MAX_CHARACTERS - text.length : LIMITS.maxEnvelopeBytes - bytes;
  const tooLong = remaining < 0;

  const addUploads = async (files: File[], recording?: CapturedMedia) => {
    if (!can.ok || busy || !session || !protocol || !resolved.deployment || uploadController.current || !files.length) return;
    if (media.length + files.length > LIMITS.maxMediaRefs) { setError(`Choose at most ${LIMITS.maxMediaRefs - media.length} more attachments.`); return; }
    const controller = new AbortController(); uploadController.current = controller;
    const check = () => { if (controller.signal.aborted || vault.getState().session !== session) throw Error("Upload cancelled."); };
    setAttaching(true); setError(undefined); setFileReadFailed(false);
    try {
      // Validate every selection before starting a mixed-file upload.
      const kinds = files.map(uploadKind);
      if (galleryOnly && kinds.some(kind => kind !== "image")) throw Error("Choose images for your photo library.");
      for (let i = 0; i < files.length; i++) {
        check();
        const file = files[i]!, kind = kinds[i]!;
        setUploadStatus(`Preparing attachment ${i + 1} of ${files.length}…`);
        let item: MediaAttachment, preview: Blob;
        if (kind === "image") {
          await requirePhotoLibrary(protocol); check();
          const { bytes, thumbnail } = await preparePhotoWithPreview(file, controller.signal, (hosted ? HOSTED_MEDIA_DEFAULT_MAX_BYTES : PHOTO_MAX_BYTES) - (encrypted ? 16 : 0));
          check();
          item = prepareArchivedPhoto(bytes, protocol, encrypted);
          if (thumbnail) {
            const photo = prepareArchivedPhoto(thumbnail, protocol, encrypted);
            item.videoPoster = { ...photo, contentHash: toBase64url(photo.contentHash) };
          }
          preview = new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
        } else {
          const value = recording ?? await readRecording(file, controller.signal, kind, hosted ? HOSTED_FILE_MAX_BYTES : kind === "video" ? MUSIC_MAX_BYTES : VOICE_MAX_BYTES, hosted);
          check();
          if (hosted) item = await uploadHostedRecording(value, { client: protocol, signer: session.identity.signer, payment: resolved.payment }, session.identity.account, encrypted, check,
            (received, total) => setUploadStatus(received < total ? `Uploading attachment ${i + 1} of ${files.length} · ${Math.round(received / total * 100)}%` : "Finishing upload…"), controller.signal);
          else {
            const bytes = new Uint8Array(await value.file.arrayBuffer()); check();
            const source = { bytes, mime: value.mime, durationMs: value.durationMs };
            item = kind === "video" ? await prepareVideoClip(source, protocol, encrypted) : prepareClip(source, kind, protocol, encrypted);
          }
          check();
          if (kind === "video") {
            const poster = await createVideoPoster(value.file, controller.signal); check();
            if (poster) {
              const photo = prepareArchivedPhoto(poster, protocol, encrypted);
              item.videoPoster = { ...photo, contentHash: toBase64url(photo.contentHash) };
            }
          }
          preview = value.file;
        }
        check();
        const previous = previews.current.get(item.url); if (previous) URL.revokeObjectURL(previous);
        previews.current.set(item.url, URL.createObjectURL(preview));
        setMedia(items => [...items, item]);
      }
      if (recording) setRecordingKind(undefined);
    } catch (error) {
      if (!controller.signal.aborted && vault.getState().session === session) { setError(errorMessage(error)); setFileReadFailed(error instanceof PhotoReadError); }
    } finally {
      if (uploadController.current === controller) {
        uploadController.current = undefined;
        setAttaching(false); setUploadStatus("");
      }
    }
  };
  // Defer until after StrictMode's setup/cleanup probe so a selection uploads once.
  useEffect(() => {
    if (!initialFiles?.length || !can.ok || !session || !protocol || !resolved.deployment || initialSelectionStarted.current) return;
    const timer = window.setTimeout(() => { initialSelectionStarted.current = true; void addUploads(initialFiles); }, 0);
    return () => window.clearTimeout(timer);
  }, [initialFiles, can.ok, session, protocol, resolved.deployment]);

  const removeMedia = (index: number) => {
    const item = media[index], preview = item && previews.current.get(item.url);
    if (preview) { URL.revokeObjectURL(preview); previews.current.delete(item!.url); }
    setMedia(list => list.filter((_,i) => i !== index));
  };

  const prepare = async () => {
    setError(undefined);
    if (!can.ok) {
      setError(can.reason);
      return;
    }
    if (attaching || capturing || needsGroup || link.loading) return;
    if ((galleryOnly || text.trim().length === 0) && !media.length && !quote) {
      setError(galleryOnly ? "Add a photo first." : "Write something or upload a file first.");
      return;
    }
    setBusy(true);
    try {
      const record: DraftRecord = draft
        ? { ...draft, text, audience, mediaUrls: media.map((m) => m.url), updatedAt: Date.now() }
        : newDraft(account, { text, audience, mediaUrls: media.map((m) => m.url), ...(replyTo && { replyTo }), ...(edit && { edit: { postId: edit.postId, previousVersion: edit.previousVersion, versionNumber: edit.versionNumber } }) });
      record.linkPreview = link.stored;
      record.quote = quote;
      record.selectedAccounts = selected;
      record.replyGuard = draft?.replyGuard ?? replyGuard;
      record.collectionId = draft?.collectionId ?? collectionId;
      record.galleryOnly = draft?.galleryOnly ?? (edit ? galleryOnly : galleryOnly && !alsoPost);
      if (pollEnabled) {
        const poll = { question: text.trim(), options: pollOptions.map(o => o.trim()), closes_at: draft?.poll?.closes_at ?? String(Date.now() + pollHours * 3600000) };
        if (!markdownText(poll.question).trim()) throw Error("Write a poll question first.");
        const answers = poll.options.map(option => markdownText(option).normalize("NFC").trim().replace(/\s+/g," ").toLowerCase());
        if (answers.some(answer => !answer)) throw Error("Write text for each answer.");
        if (new Set(answers).size !== answers.length) throw Error("Each answer must read differently.");
        validatePoll(poll);
        record.poll = poll;
      } else delete record.poll;
      setConfirm(record);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    try {
      const accepted = await start({ draft: confirm, media });
      setConfirm(undefined);
      setText("");
      setPollEnabled(false);
      setPollOptions(["", ""]);
      setMedia([]);
      setRecordingKind(undefined);
      for (const url of previews.current.values()) URL.revokeObjectURL(url); previews.current.clear();
      onSubmitted?.(accepted);
    } catch (e) {
      setConfirm(undefined);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const friendsExplanation =
    "Only your friends can read this. It is encrypted on your device with a key shared with your friends; people you add as friends later also receive that key, so they can read all your earlier friends-only posts. Removing or blocking a friend switches to a new key for your later posts but cannot take back copies they already have.";
  const everyoneExplanation = "Anyone on the network, including people without an account, can read this. It is stored in the clear.";

  return (
    <form
      className={`composer ${compact ? "composer-compact" : ""}`.trim()}
      onSubmit={(e) => {
        e.preventDefault();
        void prepare();
      }}
    >
      {onClose && <Button variant="ghost" className="composer-close" aria-label="Close composer" onClick={onClose}><Icon name="close"/></Button>}
      <div className="composer-identity"><Avatar account={account}/><div className="composer-identity-controls"><div className="composer-author-row"><strong>You</strong><Field label="Who can read it">{id => <select id={id} value={groupAudience || collectionId ? "group" : audience} disabled={audienceLocked || !!fixedCollectionId || !!draft?.collectionId || pollEnabled || !!edit || !!draft?.edit || attaching || capturing || media.length > 0} onChange={event => {
        const group = event.target.value === "group";
        setGroupAudience(group);
        setAudience(group ? AUDIENCE.CUSTOM : Number(event.target.value));
      }}>
        <option value={AUDIENCE.EVERYONE}>Public</option><option value={AUDIENCE.FRIENDS}>Friends</option><option value={AUDIENCE.CUSTOM}>Private · selected people</option>
        {(collectionId || (!galleryOnly && !replyTo && !edit && !draft?.edit)) && <option value="group">Group</option>}
      </select>}</Field></div>
      <div className="composer-modes">
        {!galleryOnly && !edit && !draft?.edit && <details ref={recordMenu} className="composer-record-menu" onKeyDown={event => { if (event.key === "Escape" && recordMenu.current) { recordMenu.current.open = false; recordMenu.current.querySelector("summary")?.focus(); } }}>
          <summary className="btn btn-ghost" aria-label="Record audio or video"><Icon name="mic" size={17}/>Record<Icon name="chevron" size={14}/></summary>
          <div className="composer-record-options" role="group" aria-label="Recording options">
            {(["voice", "video"] as ClipKind[]).map(kind => <Button key={kind} variant="ghost" disabled={attaching || capturing || busy || needsGroup || !can.ok || media.length >= LIMITS.maxMediaRefs} onClick={() => { setRecordingKind(kind); setError(undefined); if (recordMenu.current) recordMenu.current.open = false; }}><Icon name={kind === "voice" ? "mic" : "camera"} size={18}/>{kind === "voice" ? "Audio" : "Video"}</Button>)}
          </div>
        </details>}
        <Button variant="ghost" className="composer-format-toggle" aria-label="Formatting options" title="Formatting options" aria-expanded={formattingVisible} aria-controls={formattingId} onClick={() => setFormattingVisible(value => !value)}><Icon name="chevron" size={18}/></Button>
      </div>
      </div></div>
      {groupAudience && !fixedCollectionId && !draft?.collectionId && <GroupPicker value={chosenGroup} onChange={setChosenGroup} disabled={attaching || busy || capturing || media.length > 0}/>}
      {audience === AUDIENCE.CUSTOM && !groupAudience && !audienceLocked && !replyGuard && !draft?.replyGuard && !collectionId && !draft?.collectionId && <AccountPicker value={selected} onChange={setSelected} disabled={busy || !!draft?.publication}/>}
      {collectionId && <p className="hint">Only current group members receive this post. Membership is checked again before publishing.</p>}
      {galleryOnly && !edit && <label className="gallery-also-post"><input type="checkbox" checked={alsoPost} onChange={e=>setAlsoPost(e.target.checked)}/>Also share as a post</label>}
      {media.length > 0 && <p className="hint">Remove attachments before changing who can see this post.</p>}
      {recordingKind && <div className="clip-compose">
        <div className="row row-between"><strong>{recordingKind === "video" ? "Record video" : "Record audio"}</strong><Button variant="ghost" disabled={attaching || capturing} aria-label="Close recording" onClick={() => setRecordingKind(undefined)}><Icon name="close" size={18}/></Button></div>
        <MediaCapture key={`${account}:${session ? "open" : "locked"}:${recordingKind}`} kind={recordingKind} hosted={hosted} recordingOnly onChange={value => { if (value) void addUploads([value.file], value); }} onBusyChange={setCapturing} disabled={!can.ok || needsGroup || attaching || busy}/>
      </div>}
      <div className="composer-content">
      <Field label={pollEnabled ? "Your poll question" : edit ? "Edit your post" : replyTo ? "Your reply" : <span className="visually-hidden">Write a post</span>} hint={hosted || pollEnabled ? tooLong ? `${(-remaining).toLocaleString()} characters over the limit` : `${remaining.toLocaleString()} characters left` : tooLong ? `${-remaining} bytes over the limit` : `${remaining} bytes left`}>
        {id => <RichPostEditor id={id} account={account} value={text} onValueChange={setText}
          maxLength={pollEnabled ? 500 : hosted ? POST_TEXT_MAX_CHARACTERS : LIMITS.maxEnvelopeBytes} invalid={tooLong}
          label={pollEnabled ? "Your poll question" : edit ? "Edit your post" : replyTo ? "Your reply" : "Write a post"}
          placeholder={pollEnabled ? "Ask a question…" : replyTo ? "Write a reply…" : "Write a post…"}
          formattingVisible={formattingVisible} formattingId={formattingId} required={!galleryOnly && !media.length && !quote}/>}
      </Field>
      </div>
      <details className="composer-privacy"><summary><Icon name={encrypted ? "lock" : "globe"} size={16}/>{encrypted ? collectionId || groupAudience ? "Only group members can read this post." : audience === AUDIENCE.CUSTOM ? "Only selected people can read this post." : "Only your friends can read this post." : "Anyone can read this post."}</summary><p>{audience === AUDIENCE.CUSTOM ? "Encrypted for selected accounts. Removing access creates a new version; earlier copies and keys cannot be taken back." : encrypted ? friendsExplanation : everyoneExplanation}</p></details>
      <div className="composer-tools">
        <Button disabled={attaching || capturing || busy || needsGroup || !can.ok || media.length >= LIMITS.maxMediaRefs} onClick={() => fileInput.current?.click()}><Icon name="upload" size={18}/>Upload</Button>
        {!galleryOnly && !collectionId && !edit && !draft?.edit && !replyTo && <Button variant={pollEnabled ? "primary" : "default"} disabled={encrypted || busy || attaching || capturing || !!draft?.publication} aria-pressed={pollEnabled} onClick={() => setPollEnabled(v => !v)}><Icon name="poll" size={18}/>Poll</Button>}
        <Button className="composer-submit" type="submit" variant="primary" busy={busy} disabled={link.loading || attaching || capturing || needsGroup || !ready || !can.ok || tooLong || ((galleryOnly || text.trim().length === 0) && !media.length && !quote)}>Post</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
      {quote && <div className="composer-quote"><QuotePreview quote={quote}/>{!edit && !draft?.edit && <Button variant="ghost" onClick={() => setQuote(undefined)}><Icon name="close" size={16}/>Remove shared post</Button>}</div>}
      {link.loading&&<div className="link-preview-loading" role="status">Loading link preview…<Button variant="ghost" aria-label="Remove link preview" onClick={link.dismiss}><Icon name="close" size={16}/></Button></div>}
      {link.preview&&<LinkPreview value={link.preview} onClose={link.dismiss}/>}
      {pollEnabled && <fieldset className="poll-editor"><legend>Poll answers</legend>
        <p className="hint">Use the post text as your question. Answers are public. Answering adds participation, not an upvote. The question and answers cannot be edited after publishing.</p>
        {pollOptions.map((option, i) => <div className="row" key={i}><Field label={`Answer ${i + 1}`}>{id => <RichPostEditor id={id} account={account} value={option} maxLength={120} compact formattingVisible={formattingVisible} label={`Answer ${i + 1}`} placeholder="Write an answer…" required onValueChange={value => setPollOptions(items => items.map((v,j) => j === i ? value : v))}/>}</Field>
          <Button variant="ghost" disabled={pollOptions.length <= 2} onClick={() => setPollOptions(items => items.filter((_, j) => j !== i))}>Remove answer {i + 1}</Button></div>)}
        <Button disabled={pollOptions.length >= 8} onClick={() => setPollOptions(items => [...items, ""])}>Add answer</Button>
        <Field label="Poll duration">{id => <select id={id} value={pollHours} disabled={!!draft?.poll} onChange={e => setPollHours(Number(e.target.value))}><option value={1}>1 hour</option><option value={24}>1 day</option><option value={72}>3 days</option><option value={168}>7 days</option></select>}</Field>
      </fieldset>}
      <div className={fileReadFailed || uploadStatus ? "photo-tools" : undefined}>

        <input ref={fileInput} className="visually-hidden" tabIndex={-1} type="file" accept={galleryOnly ? "image/*" : "image/*,video/*,audio/*"} multiple aria-label="Choose post attachments" disabled={attaching || capturing || busy || !can.ok} onChange={e => { const input = e.currentTarget; const files = Array.from(input.files ?? []); input.value = ""; void addUploads(files); }}/>
        {fileReadFailed && <Button variant="ghost" disabled={attaching || !can.ok} onClick={() => fileInput.current?.click()}>Choose from files</Button>}
        {uploadStatus && <span role="status">{uploadStatus}</span>}
        {attaching && uploadStatus && <Button variant="ghost" onClick={() => { uploadController.current?.abort(); uploadController.current = undefined; setAttaching(false); setUploadStatus(""); }}>Cancel upload</Button>}

      </div>
      {media.length > 0 && <div className="composer-photos">{media.map((m,i) => <div className="composer-photo" key={`${m.url}:${i}`}>
        {isClipLocation(m.url) ? previews.current.has(m.url) ? m.mime.startsWith("video/") ? <video controls playsInline preload="metadata" src={previews.current.get(m.url)} aria-label="Attached video"/> : <audio controls preload="metadata" src={previews.current.get(m.url)} aria-label="Attached audio"/> : <ClipPlayer media={m}/> : previews.current.has(m.url) ? <div className="ipfs-photo"><ZoomableImage src={previews.current.get(m.url)} alt={m.altText || "Attached photo"}/></div> : (m.url.startsWith("ipfs://") || m.url.startsWith("osp-photo://")) ? <MediaPhoto location={m.url} hash={toBase64url(m.contentHash)} mime={m.mime} encryption={m.encryption} alt={m.altText}/> : <span className="mono">{m.url}</span>}
        <Field label={`Attachment ${i + 1} description (optional)`}>{id => <input id={id} value={m.altText ?? ""} maxLength={160} onChange={e => setMedia(list => list.map((item,j) => j === i ? { ...item,altText: e.target.value } : item))}/>}</Field>
        <Button variant="ghost" disabled={attaching || capturing || busy} onClick={() => removeMedia(i)}>Remove attachment {i + 1}</Button>
      </div>)}</div>}
      {error && <Notice kind="error">{error}</Notice>}
      {!can.ok && <Notice kind="warning">{can.reason}</Notice>}
      <ConfirmDialog
        open={confirm !== undefined}
        title={edit ? "Publish this edit?" : replyTo ? "Publish this reply?" : "Publish this post?"}
        confirmLabel={busy ? "Saving…" : collectionId ? "Publish to group" : `Publish to ${audienceLabel(audience)}`}
        busy={busy}
        onCancel={() => setConfirm(undefined)}
        onConfirm={() => void send()}
      >
        {confirm && (
          <>
            <p>
              <strong>Audience: {confirm.collectionId ? "Group" : audienceLabel(confirm.audience)}.</strong> {confirm.collectionId ? "Only current members of this group receive the reading key." : confirm.audience === AUDIENCE.CUSTOM ? "Only you and the selected accounts can read the current version. Previous recipients may keep earlier versions." : confirm.audience === AUDIENCE.FRIENDS ? friendsExplanation : everyoneExplanation}
            </p>
            {!tokenFree && videoUploads > 0 && <p><strong>Video upload fee: {videoUploads * 100} {currency}.</strong> Confirming reserves the upload. A retry resumes the same file and payment.</p>}
            {!tokenFree && voiceUnits > 0 && <p>Voice storage: {voiceUnits} usage {voiceUnits === 1 ? "unit" : "units"}.</p>}
            {!tokenFree && photoUnits > 0 && <p>Photo storage: {photoUnits} usage {photoUnits === 1 ? "unit" : "units"}.</p>}
            {!tokenFree && <p>Publishing uses 1 usage unit.</p>}
            <p>{confirm.galleryOnly ? "Your photos will appear in your profile while saving finishes." : confirm.collectionId ? "Your post will appear in this group while publishing finishes." : "Your post will appear in your feed right away while it finishes publishing."} You can keep browsing.</p>
            <p>
              Publishing is permanent: the network records it and copies may be kept by anyone who can read it. You can edit or mark it deleted later, but
              earlier versions stay in the public history.
            </p>
            <div className="preview"><PostMarkdown text={text}/></div>
            {confirm.quote && <QuotePreview quote={confirm.quote}/>}
            {confirm.poll && <><ul>{confirm.poll.options.map((o, i) => <li key={i}><PostMarkdown text={o} inline/></li>)}</ul><p>Closes {new Date(Number(confirm.poll.closes_at)).toLocaleString()}. Answers are public and separate from upvotes and downvotes.</p></>}
          </>
        )}
      </ConfirmDialog>
    </form>
  );
}
