import {useEffect,useState} from "react";
import {useLocation} from "react-router-dom";
import {Icon} from "../../components/Icon";
import {Button} from "../../components/ui";
import {useVault} from "../../vault/context";
import {safeLocalStorage} from "../../util/webStorage";
import {installPlatform} from "../../pwa/platform";
import {useDeviceNotifications} from "./useDeviceNotifications";
import "./desktop-notifications.css";

function Invitation({account}:{account:string}){
  const notifications=useDeviceNotifications("Desktop");
  const key=`osp:desktop-notification-suggestion:${account}`;
  const [dismissed,setDismissed]=useState(()=>Number(safeLocalStorage().getItem(key)??0)>Date.now());
  const [ready,setReady]=useState(false);
  useEffect(()=>{const timer=window.setTimeout(()=>setReady(true),4000);return()=>window.clearTimeout(timer);},[]);
  if(!ready||dismissed||!notifications.supported||notifications.enabled||!notifications.ready||notifications.available!==true||Notification.permission==="denied")return null;
  return <aside className="desktop-notification-prompt" aria-label="Enable desktop notifications">
    <span className="desktop-notification-icon" aria-hidden="true"><Icon name="bell" size={24}/></span>
    <div><strong>Stay in the loop</strong><p>Get chat and activity alerts on this computer. Message text stays private.</p>{notifications.checkFailed&&<p role="status">{notifications.message}</p>}</div>
    <div className="desktop-notification-actions"><Button variant="primary" busy={notifications.busy} disabled={notifications.checking} onClick={()=>void notifications.toggle()}>Enable notifications</Button><Button variant="ghost" disabled={notifications.busy} onClick={()=>{safeLocalStorage().setItem(key,String(Date.now()+7*86400000));setDismissed(true);}}>Not now</Button></div>
  </aside>;
}

export function DesktopNotificationPrompt(){
  const location=useLocation(),account=useVault(s=>s.status==="unlocked"?s.account:undefined);
  if(!account||installPlatform()!=="desktop"||/^\/(settings|welcome|recover)(\/|$)/.test(location.pathname))return null;
  return <Invitation key={account} account={account}/>;
}
