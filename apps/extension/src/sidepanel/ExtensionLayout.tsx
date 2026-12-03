import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Avatar, Icon } from "../../../web/src/components/Icon";
import { HeaderOsat } from "../../../web/src/components/HeaderOsat";
import { Toasts } from "../../../web/src/components/Toasts";
import { Notice } from "../../../web/src/components/ui";
import { useServices } from "../../../web/src/api/services";
import { useVault } from "../../../web/src/vault/context";
import { useAccount } from "../../../web/src/stores/account";
import { useProfileName } from "../../../web/src/features/profile/useProfileName";
import { useNotificationsBadge } from "../../../web/src/features/notifications/badge";
import { FriendKeySync } from "../../../web/src/features/friends/FriendKeySync";
import { rpc } from "../shared/rpc";
import { FeedSwitch } from "../../../web/src/components/FeedSwitch";
import { FeedViewControl, useFeedView } from "../../../web/src/features/feed/FeedViewControl";

const primary = [{to:"/",label:"Feed",icon:"home"},{to:"/friends",label:"Friends",icon:"people"},{to:"/kai",label:"KAI",icon:"kai"},
  {to:"/messages",label:"Messages",icon:"message"},{to:"/me",label:"Profile",icon:"profile"}] as const;
const more = [{to:"/compose",label:"Create a post"},{to:"/videos",label:"Videos"},{to:"/images",label:"Images"},{to:"/groups",label:"Groups"},
  {to:"/people",label:"Find people"},{to:"/notifications",label:"Activity"},{to:"/wallet",label:"Wallet"},{to:"/account",label:"Membership & credits"},{to:"/tokens",label:"OSAT & rewards"},
  {to:"/settings",label:"Account & settings"},{to:"/connections",label:"Browser connections"},{to:"/browser-drafts",label:"Unfinished browser posts"},{to:"/browser-plugin",label:"Browser Plugin"},{to:"/about",label:"About the protocol"}];

export function ExtensionLayout({children}:{children:ReactNode}) {
  const location=useLocation(),vault=useVault(),name=useProfileName(vault.account||"");
  const {resolved}=useServices(),registration=useAccount(s=>s.registration),unread=useNotificationsBadge();
  const [menu,setMenu]=useState(false),[error,setError]=useState("");
  const {view,changeView}=useFeedView();
  const ownProfile=vault.account?`/u/${vault.account}`:"/me", feed=["/","/videos","/images"].includes(location.pathname);
  useEffect(()=>{setMenu(false);document.title="OpenSocial";window.scrollTo({top:0,behavior:"instant"});},[location.pathname]);
  return <div className={`extension-client${location.pathname==="/videos"?" client-videos":""}${location.pathname==="/kai"?" client-kai":""}`}>
    <header className="client-header"><Link to="/" className="client-brand" aria-label="OpenSocial home">Open<span>Social</span></Link>
      <HeaderOsat/><Link className="icon-button client-notifications" to="/notifications" aria-label={unread?`Notifications, ${unread} new`:"Notifications"}><Icon name="bell" size={20}/>{unread>0&&<span className="notification-count">{unread>99?"99+":unread}</span>}</Link>
      {vault.account&&<Link className="client-avatar" to={ownProfile} aria-label="View your profile"><Avatar account={vault.account} name={name} preview={false}/></Link>}
      <button className="icon-button" aria-label="More menu" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Icon name={menu?"close":"more"}/></button>
    </header>
    {feed&&<div className="client-feed-tools"><FeedSwitch/>{location.pathname==="/"&&<FeedViewControl view={view} onChange={changeView}/>}<Link className="icon-button" to="/compose" aria-label="Create a post"><Icon name="plus"/></Link></div>}
    <nav className="client-nav" aria-label="Browser tools navigation">{primary.map(item=><NavLink key={item.to} to={item.to==="/me"&&vault.account?`/u/${vault.account}`:item.to} end={item.to==="/"} className={({isActive})=>isActive?"active":""}><Icon name={item.icon} size={18}/><span>{item.label}</span></NavLink>)}</nav>
    {menu&&<section className="client-menu" aria-label="More navigation"><nav>{more.filter(item=>item.to!=="/tokens"||resolved.deployment?.economy!=="token-free").map(item=><Link key={item.to} to={item.to}>{item.label}{item.to==="/notifications"&&unread>0?` (${unread})`:""}</Link>)}</nav>
      <a href={chrome.runtime.getURL("src/permissions/index.html")} target="_blank" rel="noopener noreferrer">Microphone / camera permissions</a>
      {vault.status==="unlocked"?<button className="btn" onClick={()=>{vault.lock();void rpc("vault.lock").catch(e=>setError(e.message));setMenu(false);}}>Lock account and site connections</button>:<Link className="btn btn-primary" to="/welcome">{vault.account?"Unlock account":"Sign in"}</Link>}
    </section>}
    {vault.status!=="unlocked"&&<div className="client-account"><Link to="/welcome">{vault.account?"Unlock your account":"Sign in to post and join groups"}</Link></div>}
    <main className="client-main" id="main">
      {!resolved.deployed&&<Notice kind="warning">{resolved.deploymentMessage||"Protocol contracts are not deployed on this network."}</Notice>}
      {vault.status==="unlocked"&&registration==="unregistered"&&<Notice kind="warning">Register your account before posting. <Link to="/welcome">Continue registration</Link></Notice>}
      {error&&<Notice kind="error">{error}</Notice>}
      <FriendKeySync/>{children}
    </main><Toasts/>
  </div>;
}
