import { appPath } from "../util/appPath";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Icon } from "../components/Icon";
import { InstallButton } from "./PwaControls";
import { usePwa } from "./state";
import { installPlatform } from "./platform";

const dismissalKey = "osp:install-prompt-dismissed-until";
export function dismissInstallPrompt() {
  try { localStorage.setItem(dismissalKey, String(Date.now() + 7 * 86400000)); } catch { /* Remember this visit through the event below. */ }
  window.dispatchEvent(new Event("osp:install-prompt-dismissed"));
}
export function MobileInstallPrompt({ blocked }: { blocked: boolean }) {
  const { installed } = usePwa(), location = useLocation();
  const [ready, setReady] = useState(false), [dismissed, setDismissed] = useState(() => {
    try { return Number(localStorage.getItem(dismissalKey) ?? 0) > Date.now(); } catch { return false; }
  });
  const [mobile, setMobile] = useState(() => window.matchMedia?.("(max-width: 760px)").matches ?? false);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 3000);
    const media = window.matchMedia?.("(max-width: 760px)");
    const changed = () => setMobile(media?.matches ?? false);
    const dismiss = () => setDismissed(true);
    const focus = () => queueMicrotask(() => setEditing(!!document.activeElement?.closest("input,textarea,select,[contenteditable]")));
    media?.addEventListener("change", changed); window.addEventListener("osp:install-prompt-dismissed", dismiss);
    document.addEventListener("focusin", focus); document.addEventListener("focusout", focus);
    return () => { window.clearTimeout(timer); media?.removeEventListener("change", changed); window.removeEventListener("osp:install-prompt-dismissed", dismiss); document.removeEventListener("focusin", focus); document.removeEventListener("focusout", focus); };
  }, []);
  const platform = installPlatform();
  if (!ready || !mobile || installed || dismissed || blocked || editing || /^\/(welcome|recover|compose|kai|chats|messages|videos)(\/|$)/.test(location.pathname)) return null;
  return <aside className="mobile-install-prompt" aria-label="Install OpenSocial" role="region">
    <img className="mobile-install-icon" src={appPath("icons/os-icon-192-1e8b1cd9058a.png")} width={56} height={56} alt=""/>
    <div className="mobile-install-copy"><strong>Take OpenSocial with you</strong><p>{platform === "ios" ? "Add OpenSocial to your iPhone’s Home Screen for its own app window." : "Install OpenSocial on your phone. Open it from your Home Screen."}</p><InstallButton label={platform === "ios" ? "How to install" : "Install app"}/></div>
    <button type="button" className="icon-button mobile-install-close" aria-label="Close install suggestion" onClick={dismissInstallPrompt}><Icon name="close"/></button>
  </aside>;
}
