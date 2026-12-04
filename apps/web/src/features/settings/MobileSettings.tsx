import {useEffect,useRef,useState} from "react";
import {Card,Button} from "../../components/ui";
import {useSettings} from "../../stores/settings";
import {hapticFeedback} from "../../util/haptics";
import {useChat} from "../chat/ChatProvider";
import {ChatApiError} from "../chat/service";

const serverUpdateMessage="Phone notifications need a server update. Please try again after the update is installed.";
function needsPushUpdate(error:unknown){return error instanceof ChatApiError&&(error.status===404||error.code==="push_unavailable");}
function notificationError(error:unknown){return needsPushUpdate(error)?serverUpdateMessage:error instanceof ChatApiError?error.message:"Could not connect to notifications. Check your connection and try again.";}

export function MobileSettings(){
  const strength=useSettings(s=>s.hapticStrength??3),update=useSettings(s=>s.update);
  const {service,snapshot}=useChat();
  const active=useRef(service);active.current=service;
  const [enabled,setEnabled]=useState(false),[available,setAvailable]=useState<boolean>(),[busy,setBusy]=useState(false),[checking,setChecking]=useState(false),[message,setMessage]=useState(""),[checkFailed,setCheckFailed]=useState(false),[checkVersion,setCheckVersion]=useState(0);
  const updating=useRef(false),operation=useRef(0);
  const supported=typeof Notification!=="undefined"&&"serviceWorker" in navigator&&"PushManager" in window;
  useEffect(()=>{operation.current++;updating.current=false;setAvailable(undefined);setEnabled(false);setBusy(false);setMessage("");setCheckFailed(false);},[service,supported]);
  useEffect(()=>{
    const refresh=()=>{if(!updating.current)setCheckVersion(value=>value+1);};
    window.addEventListener("online",refresh);window.addEventListener("focus",refresh);
    return()=>{window.removeEventListener("online",refresh);window.removeEventListener("focus",refresh);};
  },[]);
  useEffect(()=>{let alive=true;
    if(!service||!snapshot.ready||!supported||updating.current){setChecking(false);return;}
    const id=++operation.current,current=()=>alive&&operation.current===id;
    setChecking(true);setMessage("");
    void Promise.all([service.api("/push"),navigator.serviceWorker.getRegistration()]).then(async([status,registration])=>{
      const subscription=await registration?.pushManager.getSubscription();
      if(current()){
        const connected=!!subscription&&status.enabled&&Notification.permission==="granted";
        setAvailable(status.available===true);setEnabled(connected);setCheckFailed(!status.available);
        setMessage(!status.available?serverUpdateMessage:connected?"Phone notifications are on for this account on this device.":Notification.permission==="granted"?"Your phone allows notifications. Tap Turn on to connect this device to your account.":Notification.permission==="denied"?"Notifications are blocked. Allow them in your phone’s app or browser settings, then try again.":"Phone notifications are off on this device. Tap Turn on to enable them.");
      }
    }).catch(error=>{if(current()){setAvailable(needsPushUpdate(error)?false:undefined);setCheckFailed(true);setMessage(notificationError(error));}}).finally(()=>{if(current())setChecking(false);});return()=>{alive=false;};
  },[service,snapshot.ready,snapshot.connected,supported,checkVersion]);
  async function toggle(){
    if(!service||updating.current)return;const owner=service;operation.current++;updating.current=true;setBusy(true);setChecking(false);setCheckFailed(false);setMessage("");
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
        const status=await service!.api("/push");if(active.current!==owner)return;if(!status.available){setAvailable(false);throw Error(serverUpdateMessage);}
        const key=Uint8Array.from(atob(status.publicKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
        const existing=await registration.pushManager.getSubscription();
        const subscription=existing??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        try{await service!.api("/push",subscription.toJSON());}catch(e){if(!existing)await subscription.unsubscribe();throw e;}
        if(active.current!==owner)return;registration.active?.postMessage({type:"PUSH_ACCOUNT",account:service!.me.account});setEnabled(true);setMessage("Phone notifications are on for this account on this device.");
      }
    }catch(e){if(active.current===owner){if(needsPushUpdate(e))setAvailable(false);setCheckFailed(true);setMessage(e instanceof ChatApiError?notificationError(e):e instanceof Error?e.message:notificationError(e));}}finally{if(active.current===owner){updating.current=false;setBusy(false);}}
  }
  return <div className="stack"><Card title="Touch feedback"><p>Feel a pulse when you hold a post or chat message and as you slide onto each action.</p>
    <label htmlFor="mobile-haptics">Feedback strength: <strong>{["Off","Light","Medium","Strong"][strength]}</strong></label>
    <input id="mobile-haptics" type="range" min="0" max="3" step="1" value={strength} onChange={e=>{update({hapticStrength:Number(e.target.value)});hapticFeedback("open");}}/>
    <Button disabled={!strength||typeof navigator.vibrate!=="function"} onClick={()=>hapticFeedback("open")}>Test feedback</Button>
    <p className="hint">Stronger feedback uses longer pulses. Vibration depends on your phone and browser; iPhone browsers do not currently support this control.</p>
  </Card><Card title="Phone notifications"><p>Receive chat and activity notifications when OpenSocial is closed. Message text stays private.</p>
    <Button role="switch" aria-checked={enabled} aria-label="Phone notifications" disabled={!supported||!service||!snapshot.ready||(!enabled&&available===false)||busy||checking} onClick={()=>void toggle()}>{busy?"Updating…":checking?"Checking…":enabled?"On · Turn off":"Off · Turn on"}</Button>
    {supported&&service&&snapshot.ready&&checkFailed&&<><Button disabled={busy||checking} onClick={()=>setCheckVersion(value=>value+1)}>Check again</Button><p className="hint">Refreshes the status without changing your notification setting.</p></>}
    {!supported&&<p className="hint">Open the installed OpenSocial app to enable notifications. On iPhone, add OpenSocial to your Home Screen and open it from there (iOS 16.4 or later).</p>}
    {!service&&<p className="hint">Unlock your account to manage phone notifications.</p>}
    {supported&&service&&!snapshot.ready&&<p role="status">Connecting to Chats before checking notifications…</p>}
    {message&&<p role="status">{message}</p>}
  </Card></div>;
}
