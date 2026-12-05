import {useEffect,useRef,useState} from "react";
import {useChat} from "../chat/ChatProvider";
import {ChatApiError} from "../chat/service";

function needsPushUpdate(error:unknown){return error instanceof ChatApiError&&(error.status===404||error.code==="push_unavailable");}
export function useDeviceNotifications(deviceLabel="Phone"){
  const serverUpdateMessage=`${deviceLabel} notifications need a server update. Please try again after the update is installed.`;
  const notificationError=(error:unknown)=>needsPushUpdate(error)?serverUpdateMessage:error instanceof ChatApiError?error.message:"Could not connect to notifications. Check your connection and try again.";
  const {service,snapshot}=useChat();
  const active=useRef(service);active.current=service;
  const [enabled,setEnabled]=useState(false),[available,setAvailable]=useState<boolean>(),[busy,setBusy]=useState(false),[checking,setChecking]=useState(false),[message,setMessage]=useState(""),[checkFailed,setCheckFailed]=useState(false),[checkVersion,setCheckVersion]=useState(0);
  const updating=useRef(false),operation=useRef(0);
  const supported=window.isSecureContext!==false&&typeof Notification!=="undefined"&&"serviceWorker" in navigator&&"PushManager" in window;
  useEffect(()=>{active.current=service;return()=>{if(active.current===service)active.current=undefined;};},[service]);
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
        setMessage(!status.available?serverUpdateMessage:connected?`${deviceLabel} notifications are on for this account on this device.`:Notification.permission==="granted"?`Your ${deviceLabel.toLowerCase()} allows notifications. Tap Turn on to connect this device to your account.`:Notification.permission==="denied"?"Notifications are blocked. Allow them in this device’s app or browser settings, then try again.":`${deviceLabel} notifications are off on this device. Tap Turn on to enable them.`);
      }
    }).catch(error=>{if(current()){setAvailable(needsPushUpdate(error)?false:undefined);setCheckFailed(true);setMessage(notificationError(error));}}).finally(()=>{if(current())setChecking(false);});return()=>{alive=false;};
  },[service,snapshot.ready,snapshot.connected,supported,checkVersion,deviceLabel]);
  async function toggle(){
    if(!service||updating.current)return;const owner=service;operation.current++;updating.current=true;setBusy(true);setChecking(false);setCheckFailed(false);setMessage("");
    try{
      // Request permission in the user's click, before any network await (iOS requirement).
      const permission=!enabled?Notification.requestPermission():Promise.resolve(Notification.permission);
      const granted=await permission;
      if(active.current!==owner)return;
      if(granted!=="granted"&&!enabled)throw Error(granted==="denied"?"Notifications are blocked. Allow them in this device’s app or browser settings, then try again.":"Notifications were not enabled. You can try again whenever you’re ready.");
      const registration=await navigator.serviceWorker.ready;
      if(active.current!==owner)return;
      if(enabled){
        const subscription=await registration.pushManager.getSubscription();await subscription?.unsubscribe();
        await service?.api("/push",undefined,"DELETE").catch(()=>{});
        if(active.current!==owner)return;registration.active?.postMessage({type:"PUSH_ACCOUNT",account:null});setEnabled(false);setMessage(`${deviceLabel} notifications are off on this device.`);
      }else{
        const status=await service!.api("/push");if(active.current!==owner)return;if(!status.available){setAvailable(false);throw Error(serverUpdateMessage);}
        const key=Uint8Array.from(atob(status.publicKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
        const existing=await registration.pushManager.getSubscription();
        if(active.current!==owner)return;
        const subscription=existing??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        if(active.current!==owner){if(!existing)await subscription.unsubscribe();return;}
        try{await service!.api("/push",subscription.toJSON());}catch(e){if(!existing)await subscription.unsubscribe();throw e;}
        if(active.current!==owner)return;registration.active?.postMessage({type:"PUSH_ACCOUNT",account:service!.me.account});setEnabled(true);setMessage(`${deviceLabel} notifications are on for this account on this device.`);
      }
    }catch(e){if(active.current===owner){if(needsPushUpdate(e))setAvailable(false);setCheckFailed(true);setMessage(e instanceof ChatApiError?notificationError(e):e instanceof Error?e.message:notificationError(e));}}finally{if(active.current===owner){updating.current=false;setBusy(false);}}
  }
  return {service,ready:snapshot.ready,enabled,available,busy,checking,message,checkFailed,supported,toggle,retry:()=>setCheckVersion(value=>value+1)};
}
