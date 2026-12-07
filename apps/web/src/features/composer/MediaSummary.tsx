import { Icon } from "../../components/Icon";
import { Button } from "../../components/ui";
import type { MediaAttachment } from "./publish";
import "./media-editor.css";

/** Uploading stays part of the normal post. Per-item fields live in Edit Media. */
export function MediaSummary({ media, previews, onEdit, disabled }: {
  media: MediaAttachment[];
  previews: Map<string, string>;
  onEdit: () => void;
  disabled?: boolean;
}) {
  if (!media.length) return null;
  return <section className="composer-media-summary" aria-label="Post attachments">
    <div className="composer-media-heading">
      <span>{media.length} {media.length === 1 ? "attachment" : "attachments"}</span>
      <Button className="composer-edit-media" disabled={disabled} aria-haspopup="dialog" onClick={onEdit}>
        <Icon name="edit" size={17}/>Edit Media
      </Button>
    </div>
    <div className="composer-media-strip" aria-hidden="true">
      {media.slice(0, 3).map(item => <span className="composer-media-thumb" key={item.id ?? item.url}>
        {item.mime.startsWith("image/") && previews.get(item.url)
          ? <img src={previews.get(item.url)} alt="" decoding="async"/>
          : <Icon name={item.mime.startsWith("video/") ? "camera" : item.mime.startsWith("audio/") ? "mic" : "photo"} size={24}/>}
      </span>)}
      {media.length > 3 && <span className="composer-media-more">+{media.length - 3}</span>}
    </div>
  </section>;
}
