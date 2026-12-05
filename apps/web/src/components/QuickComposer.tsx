import { useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar, Icon } from "./Icon";
import { PublicJoinPrompt } from "./PublicJoinPrompt";
import { stageUploads } from "../features/composer/uploadSelection";

export function QuickComposer({ account, name, audience = "public" }: { account?: string; name?: string; audience?: "public" | "friends" }) {
  const navigate = useNavigate(), input = useRef<HTMLInputElement>(null);
  const to = `/compose?audience=${audience}`;
  if (!account) return <PublicJoinPrompt/>;
  return <div className="quick-composer">
    <Avatar account={account ?? ""} name={name}/>
    <div className="compose-entry"><Link className="compose-prompt" to={to}>What’s happening?</Link>
    <button type="button" className="quick-upload" aria-label="Upload image, video, or audio" onClick={() => input.current?.click()}><Icon name="photo" size={22}/><span>Upload</span></button></div>
    <input ref={input} type="file" className="visually-hidden" tabIndex={-1} accept="image/*,video/*,audio/*" multiple aria-label="Choose post attachments" onChange={event => {
      const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = "";
      if (files.length) navigate(`${to}&upload=${stageUploads(files)}`);
    }}/>
  </div>;
}
