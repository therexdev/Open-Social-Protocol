import type { ReactNode } from "react";
import { toast } from "../../stores/toasts";
import { copyText } from "../../util/clipboard";

export function ProfileCopyText({ text, label, copiedMessage, children }: { text: string; label: string; copiedMessage: string; children: ReactNode }) {
  return <button type="button" className="profile-copy-link" aria-label={label} title={label} onClick={async () => {
    try {
      await copyText(text);
      toast("success", copiedMessage);
    } catch {
      toast("error", "Could not copy", "Press and hold the text to select and copy it.");
    }
  }}>{children}</button>;
}
