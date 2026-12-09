import { useEffect, useRef, useState } from "react";
import type { ChatAttachment } from "@osp/sdk";
import { Icon } from "../../components/Icon";
import type { ChatService } from "./service";

export interface UploadPreview { id: string; file: File }
function Preview({ attachment, file, service, uploading = false, onRemove }: { attachment?: ChatAttachment; file?: File; service: ChatService; uploading?: boolean; onRemove?: () => void }) {
  const element = useRef<HTMLElement>(null), [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<{ source: File | ChatAttachment; url: string }>(), [failed, setFailed] = useState(false);
  const source = file ?? attachment!, name = file?.name ?? attachment!.name, mime = file?.type || attachment?.mime || "application/octet-stream";
  const image = mime.startsWith("image/"), video = mime.startsWith("video/"), media = image || video;
  useEffect(() => {
    if (!media || !element.current) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); } },
      { root: element.current.closest(".chat-attachment-drafts"), rootMargin: "80px" });
    observer.observe(element.current); return () => observer.disconnect();
  }, [media]);
  useEffect(() => {
    if (!visible || !media) return;
    let alive = true, object = ""; setFailed(false);
    void (async () => {
      try {
        const blob = file ?? await service.attachment(attachment!);
        if (!alive) return;
        object = URL.createObjectURL(blob); setPreview({ source, url: object });
      } catch { if (alive) setFailed(true); }
    })();
    return () => { alive = false; if (object) URL.revokeObjectURL(object); };
  }, [visible, media, file, attachment, service]);
  const url = preview?.source === source && !failed ? preview.url : undefined;
  return <figure ref={element} className={`chat-draft-attachment${uploading ? " is-uploading" : ""}`} title={name}>
    <div className="chat-draft-square">
      {url && image ? <img src={url} alt={name} draggable={false} onError={() => setFailed(true)}/> : url && video
        ? <><video src={url} aria-label={`Video preview: ${name}`} muted playsInline preload="metadata" onError={() => setFailed(true)} onLoadedMetadata={event => { const video = event.currentTarget; if (Number.isFinite(video.duration) && video.duration > 0) video.currentTime = Math.min(.1, video.duration / 2); }}/><span className="chat-draft-video" aria-hidden="true"><Icon name="camera" size={15}/></span></>
        : <span className="chat-draft-placeholder"><Icon name={video ? "camera" : image ? "photo" : mime.startsWith("audio/") ? "mic" : "download"} size={24}/></span>}
      {uploading && <span className="chat-draft-uploading" role="status" aria-label={`Uploading ${name}`}><span className="spinner"/></span>}
      {onRemove && <button type="button" className="chat-draft-remove" aria-label={`Remove ${name}`} onClick={onRemove}><Icon name="close" size={14}/></button>}
    </div>
    <figcaption>{name}</figcaption>
  </figure>;
}

/** Object URLs stay local; restored drafts use the existing verified decryption path. */
export function ChatAttachmentTray({ attachments, uploads, sources, service, onRemove }: { attachments: ChatAttachment[]; uploads: UploadPreview[]; sources: Map<string, File>; service: ChatService; onRemove: (id: string) => void }) {
  if (!attachments.length && !uploads.length) return null;
  return <div className="chat-attachment-drafts" role="region" aria-label="Attachments to send" tabIndex={0} data-no-swipe>
    {attachments.map(attachment => <Preview key={attachment.id} attachment={attachment} file={sources.get(attachment.id)} service={service} onRemove={() => onRemove(attachment.id)}/>)}
    {uploads.map(upload => <Preview key={upload.id} file={upload.file} service={service} uploading/>)}
  </div>;
}
