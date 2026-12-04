import {useEffect,useRef,useState} from "react";
import {Card,Button} from "../../components/ui";
import {useSettings} from "../../stores/settings";
import {hapticFeedback} from "../../util/haptics";
import {useChat} from "../chat/ChatProvider";

export function MobileSettings(){
  const strength=useSettings(s=>s.hapticStrength??3),update=useSettings(s=>s.update);
  const {service,snapshot}=useChat();
  const active=useRef(service);active.current=service;
  const [enabled,setEnabled]=useState(false),[available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const supported=typeof Notification!=="undefined"&&"serviceWorker" in navigator&&"PushManager" in window;
  useEffect(()=>{let alive=true;setAvailable(false);setEnabled(false);setBusy(false);setMessage("");
    if(!service||!snapshot.ready||!supported)return;
    void Promise.all([service.api("/push"),navigator.serviceWorker.getRegistration()]).then(async([status,registration])=>{
      const subscription=await registration?.pushManager.getSubscription();
      if(alive){setAvailable(status.available);setEnabled(!!subscription&&status.enabled&&Notification.permission==="granted");if(!status.available)setMessage("Phone notifications will be available after the server update.");}
    }).catch(()=>{if(alive)setMessage("Could not check notifications. Try again when Chats reconnects.");});return()=>{alive=false;};
  },[service,snapshot.ready,supported]);
  async function toggle(){
    if(!service&&!enabled)return;const owner=service;setBusy(true);setMessage("");
    try{
      // Request permission in the user's click, before any network await (iOS requirement).
      const permission=!enabled?Notification.requestPermission():Promise.resolve(Notification.permission);
      if(await permission!=="granted"&&!enabled)throw Error("Notifications are blocked. Allow them in your phone’s app or browser settings, then try again.");
      const registration=await navigator.serviceWorker.ready;
      if(active.current!==owner)return;
      if(enabled){
        const subscription=await registration.pushManager.getSubscription();await subscription?.unsubscribe();
        await service?.api("/push",undefined,"DELETE").catch(()=>{});
        if(active.current!==owner)return;registration.active?.postMessage({type:"PUSH_ACCOUNT",account:null});setEnabled(false);setMessage("Phone notifications are off on this device.");
      }else{
        const status=await service!.api("/push");if(!status.available)throw Error("Phone notifications need the server update.");
        const key=Uint8Array.from(atob(status.publicKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
        const existing=await registration.pushManager.getSubscription();
        const subscription=existing??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        try{await service!.api("/push",subscription.toJSON());}catch(e){if(!existing)await subscription.unsubscribe();throw e;}
        if(active.current!==owner)return;registration.active?.postMessage({type:"PUSH_ACCOUNT",account:service!.me.account});setEnabled(true);setMessage("Phone notifications are on for this account on this device.");
      }
    }catch(e){if(active.current===owner)setMessage((e as Error).message);}finally{if(active.current===owner)setBusy(false);}
  }
  return <div className="stack"><Card title="Touch feedback"><p>Feel a pulse when you hold a post or chat message and as you slide onto each action.</p>
    <label htmlFor="mobile-haptics">Feedback strength: <strong>{["Off","Light","Medium","Strong"][strength]}</strong></label>
    <input id="mobile-haptics" type="range" min="0" max="3" step="1" value={strength} onChange={e=>{update({hapticStrength:Number(e.target.value)});hapticFeedback("open");}}/>
    <Button disabled={!strength||typeof navigator.vibrate!=="function"} onClick={()=>hapticFeedback("open")}>Test feedback</Button>
    <p className="hint">Stronger feedback uses longer pulses. Vibration depends on your phone and browser; iPhone browsers do not currently support this control.</p>
  </Card><Card title="Phone notifications"><p>Receive chat and activity notifications when OpenSocial is closed. Message text stays private.</p>
    <Button role="switch" aria-checked={enabled} aria-label="Phone notifications" disabled={!supported||!service||!snapshot.ready||(!enabled&&!available)||busy} onClick={()=>void toggle()}>{busy?"Updating…":enabled?"On · Turn off":"Off · Turn on"}</Button>
    {!supported&&<p className="hint">Open the installed OpenSocial app to enable notifications. On iPhone, add OpenSocial to your Home Screen and open it from there (iOS 16.4 or later).</p>}
    {!service&&<p className="hint">Unlock your account to manage phone notifications.</p>}
    {message&&<p role="status">{message}</p>}
  </Card></div>;
}
