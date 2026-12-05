import {Card,Button} from "../../components/ui";
import {useSettings} from "../../stores/settings";
import {hapticFeedback} from "../../util/haptics";
import {useDeviceNotifications} from "../notifications/useDeviceNotifications";
import {installPlatform} from "../../pwa/platform";

export function MobileSettings(){
  const strength=useSettings(s=>s.hapticStrength??3),update=useSettings(s=>s.update);
  const deviceLabel=installPlatform()==="desktop"?"Desktop":"Phone";
  const {service,ready,enabled,available,busy,checking,message,checkFailed,supported,toggle,retry}=useDeviceNotifications(deviceLabel);
  return <div className="stack"><Card title="Touch feedback"><p>Feel a pulse when you hold a post or chat message and as you slide onto each action.</p>
    <label htmlFor="mobile-haptics">Feedback strength: <strong>{["Off","Light","Medium","Strong"][strength]}</strong></label>
    <input id="mobile-haptics" type="range" min="0" max="3" step="1" value={strength} onChange={e=>{update({hapticStrength:Number(e.target.value)});hapticFeedback("open");}}/>
    <Button disabled={!strength||typeof navigator.vibrate!=="function"} onClick={()=>hapticFeedback("open")}>Test feedback</Button>
    <p className="hint">Stronger feedback uses longer pulses. Vibration depends on your phone and browser; iPhone browsers do not currently support this control.</p>
  </Card><Card title={`${deviceLabel} notifications`}><p>Receive chat and activity alerts even when OpenSocial is closed. Message text stays private.</p>
    <Button role="switch" aria-checked={enabled} aria-label={`${deviceLabel} notifications`} disabled={!supported||!service||!ready||(!enabled&&available===false)||busy||checking} onClick={()=>void toggle()}>{busy?"Updating…":checking?"Checking…":enabled?"On · Turn off":"Off · Turn on"}</Button>
    {supported&&service&&ready&&checkFailed&&<><Button disabled={busy||checking} onClick={retry}>Check again</Button><p className="hint">Refreshes the status without changing your notification setting.</p></>}
    {!supported&&<p className="hint">{deviceLabel==="Desktop"?"Notifications are unavailable in this browser. Open OpenSocial in a browser that supports desktop notifications.":"Open the installed OpenSocial app to enable notifications. On iPhone, add OpenSocial to your Home Screen and open it from there (iOS 16.4 or later)."}</p>}
    {!service&&<p className="hint">Unlock your account to manage notifications.</p>}
    {supported&&service&&!ready&&<p role="status">Connecting to Chats before checking notifications…</p>}
    {message&&<p role="status">{message}</p>}
  </Card></div>;
}
