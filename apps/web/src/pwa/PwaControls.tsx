import { useState } from "react";
import { Button, ConfirmDialog } from "../components/ui";
import { Icon } from "../components/Icon";
import { dismissInstallPrompt } from "./MobileInstallPrompt";
import { applyUpdate, usePwa } from "./state";
import { installPlatform } from "./platform";
export function InstallButton({label}:{label?:string} = {}) {
  const { prompt, installed } = usePwa();
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const platform = installPlatform();
  if (installed) return <span className="installed-label"><Icon name="check" /> App installed</span>;
  return <><Button variant="ghost" className="install-button" busy={busy} onClick={async () => {
    if (!prompt) { setHelp(true); return; }
    setBusy(true);
    try { await prompt.prompt(); const choice = await prompt.userChoice; if (choice.outcome === "dismissed") dismissInstallPrompt(); else usePwa.setState({installed:true}); } catch { setHelp(true); }
    finally { usePwa.setState({ prompt: undefined }); setBusy(false); }
  }}><Icon name={platform === "ios" ? "plus" : "download"} /> {label ?? (platform === "ios" ? "Add to Home Screen" : "Install app")}</Button>
  <ConfirmDialog open={help} title={platform === "ios" ? "Add OpenSocial to your Home Screen" : "Install OpenSocial"} confirmLabel="Got it" cancelLabel="Close" onConfirm={() => setHelp(false)} onCancel={() => setHelp(false)}>
    {platform === "ios" ? <><p>Open <strong>opensocial.online</strong> in Safari, then:</p><ol className="install-steps"><li>Open the <strong>Share</strong> menu <Icon name="upload" size={18}/>.</li><li>Choose <strong>Add to Home Screen</strong>. It may be under More.</li><li>If shown, turn on <strong>Open as Web App</strong>, then tap <strong>Add</strong>.</li><li>Open <strong>OpenSocial</strong> from your Home Screen.</li></ol></> : <><p>Keep OpenSocial one tap away in its own app window.</p><ol className="install-steps"><li>Open your browser’s <strong>menu</strong>.</li><li>Choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>.</li><li>Confirm installation, then open <strong>OpenSocial</strong>.</li></ol></>}
    <p className="muted">You can also keep using OpenSocial in your browser.</p>
  </ConfirmDialog></>;
}
export function PwaStatus() {
  const { offline, updateAvailable } = usePwa();
  const [review, setReview] = useState(false);
  return <>{offline && <div className="banner banner-info" role="status">You’re offline. Your account is still on this device. Reconnect to load posts or publish.</div>}{updateAvailable && <div className="banner update-banner" role="status"><span>A fresh version is ready.</span><Button variant="ghost" onClick={() => setReview(true)}>Update app</Button></div>}<ConfirmDialog open={review} title="Update Open Social?" confirmLabel="Update and reload" onCancel={() => setReview(false)} onConfirm={applyUpdate}><p>Finish or copy anything you’re writing first. Updating reloads this tab.</p></ConfirmDialog></>;
}
