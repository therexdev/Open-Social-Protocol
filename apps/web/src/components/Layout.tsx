/** App shell: header, navigation (bottom bar on small screens), deployment banner, toasts. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { APP_NAME, DOCS } from "../config";
import { useServices } from "../api/services";
import { useAccount } from "../stores/account";
import { useVault } from "../vault/context";
import { useNotificationsBadge } from "../features/notifications/badge";
import { useTabNotificationCounter } from "../features/notifications/tabCounter";
import { DesktopNotificationPrompt } from "../features/notifications/DesktopNotificationPrompt";
import { FriendKeySync } from "../features/friends/FriendKeySync";
import { Avatar, BrandMark, Icon, type IconName } from "./Icon";
import { HeaderOsat } from "./HeaderOsat";
import { AnnouncementCarousel } from "./AnnouncementCarousel";
import { SocialRail } from "./SocialRail";
import { Button } from "./ui";
import { useSwipeTabs } from "./useSwipeTabs";
import { MobileInstallPrompt } from "../pwa/MobileInstallPrompt";
import { InstallButton, PwaStatus } from "../pwa/PwaControls";
import { useProfileName } from "../features/profile/useProfileName";
import { Toasts } from "./Toasts";
import { useSocialMetadata } from "../features/post/useSocialMetadata";
import { FeedSwitch } from "./FeedSwitch";
import { useMobileChrome } from "./useMobileChrome";
import { FeedViewControl, useFeedView } from "../features/feed/FeedViewControl";
import { PrivacyPolicyLink } from "./PrivacyNotice";
import {useChat} from "../features/chat/ChatProvider";
import {useSettings} from "../stores/settings";
import "./sidebar.css";
import {GlassBackdrop} from '../theme/GlassBackdrop';
import { ClaimsNavigation } from "../features/games/ClaimsNavigation";
import "../features/games/immersive.css";

function DeploymentBanner() {
  const { resolved } = useServices();
  if (resolved.deployed) return null;
  return (
    <div className="banner banner-warning" role="status">
      <strong>Protocol contracts are not deployed on {resolved.network} yet</strong> - see {DOCS.deployTestnet}. You can create and export your account and
      change Settings; posting, friends and other network actions are disabled until a deployment manifest exists.
    </div>
  );
}

function IndexerBanner() {
  const { resolved } = useServices();
  if (resolved.indexerUrl) return null;
  return (
    <div className="banner banner-info" role="status">
      No indexer is configured, so feeds and profiles cannot be loaded. Add one in <Link to="/settings">Settings</Link> (or run your own: apps/indexer).
    </div>
  );
}

/** Primary-journey step 2 is easy to skip; keep pointing at it until the account is on chain. */
function RegistrationBanner() {
  const status = useVault((s) => s.status);
  const registration = useAccount((s) => s.registration);
  const { resolved } = useServices();
  if (status !== "unlocked" || !resolved.deployed || registration !== "unregistered") return null;
  return (
    <div className="banner banner-warning" role="status">
      <strong>Your account is not registered on the network yet.</strong> Friends cannot share private posts with you and you cannot post until it is.{" "}
      <Link to="/welcome">Register now</Link>.
    </div>
  );
}

const primary = [
  { to: "/", label: "Feed", icon: "home" },
  { to: "/people", label: "Explore", icon: "compass" },
  { to: "/friends", label: "Friends", icon: "people" },
  { to: "/chats", label: "Chats", icon: "message" },
  { to: "/me", label: "Profile", icon: "profile" },
] as const;
const secondary = [
  { to: "/kai", label: "KAI", icon: "kai" },
  { to: "/account", label: "Members", icon: "badge" },
  { to: "/videos", label: "Videos", icon: "play" },
  { to: "/images", label: "Images", icon: "photo" },
  { to: "/groups", label: "Groups", icon: "people" },
  { to: "/games", label: "Games", icon: "games" },
  { to: "/notifications", label: "Activity", icon: "bell" },
  { to: "/tokens", label: "Tokens", icon: "token" },
  { to: "/wallet", label: "Wallet", icon: "wallet" },
  { to: "/browser-plugin", label: "Browser Plugin", icon: "puzzle" },
  { to: "/settings", label: "Settings", icon: "settings" },
  { to: "/about", label: "About Open Social", icon: "info" },
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { protocol, indexer } = useServices();
  const location = useLocation();
  const { view, changeView } = useFeedView();
  const pageTitle = location.pathname === "/" ? "Your Feed" : [...primary, ...secondary].find(item => item.to === location.pathname)?.label;
  const navigate = useNavigate();
  const status = useVault((s) => s.status);
  const account = useVault((s) => s.account);
  const lock = useVault((s) => s.lock);
  const unread = useNotificationsBadge();
  const {snapshot:chatSnapshot}=useChat();
  const chatUnread=chatSnapshot.groups.reduce((n,g)=>n+Object.values(g.counts??{}).reduce((s,c)=>s+c.unread,0),0);
  const [menuOpen, setMenuOpen] = useState(false);
  const sidebarCollapsed=useSettings(s=>s.sidebarCollapsed??false),updateSettings=useSettings(s=>s.update);
  const chromeHidden = useMobileChrome({
    enabled: !location.pathname.startsWith("/games") && !["/kai", "/chats", "/videos", "/compose", "/welcome", "/recover"].includes(location.pathname),
    resetKey: `${location.pathname}${location.search}`, blocked: menuOpen,
  });
  const [wide, setWide] = useState(() => window.matchMedia?.("(min-width: 1251px)").matches ?? false);
  useEffect(() => { const query = window.matchMedia?.("(min-width: 1251px)"); if (!query) return; const changed = () => setWide(query.matches); query.addEventListener("change", changed); return () => query.removeEventListener("change", changed); }, []);
  const menu = useRef<HTMLDialogElement>(null);
  const menuBody = useRef<HTMLDivElement>(null);
  const name = useProfileName(account ?? "");
  const ownProfile = account ? `/u/${account}` : "/me";
  const mobilePrimary = [primary[0], primary[2], secondary[0], primary[3], primary[4]];
  const mobilePages = ["/", "/friends", "/kai", "/chats", ownProfile];
  const swipe = useSwipeTabs(direction => {
    if (!window.matchMedia("(max-width: 760px)").matches || ["/kai","/chats"].includes(location.pathname)) return;
    const index = mobilePages.indexOf(location.pathname);
    const next = mobilePages[index + direction];
    if (index >= 0 && next) navigate(next);
  });
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  useEffect(() => {
    const dialog = menu.current;
    if (!dialog) return;
    if (menuOpen && !dialog.open) {
      dialog.showModal?.();
      if (menuBody.current) menuBody.current.scrollTop = 0;
    }
    if (!menuOpen && dialog.open) dialog.close?.();
  }, [menuOpen]);
  useEffect(() => {
    const path = location.pathname;
    const title = [...primary, ...secondary].find(item => item.to === path)?.label ?? (path.startsWith("/u/") || path.startsWith("/@") ? "Profile" : path === "/compose" ? "New post" : "Open Social");
    document.title = title === "Open Social" ? title : `${title} · Open Social`;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);
  useSocialMetadata(location.pathname, indexer);
  useTabNotificationCounter(status === "unlocked" ? unread + chatUnread : 0);
  const navItem = (item: { to: string; label: string; icon: IconName }, mobile = false) => {
    const profile = item.to === "/me";
    return <NavLink key={item.to} to={profile ? ownProfile : item.to} end={item.to === "/"} aria-label={item.to==="/chats"&&chatUnread?`Chats, ${chatUnread} unread messages`:item.to==="/notifications"&&unread?`Activity, ${unread} new notifications`:item.label} title={item.label} className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}><span className="nav-icon"><Icon name={item.icon} size={22} />{item.to === "/notifications" && unread > 0 && <span className="badge" aria-label={`${unread} new`}>{unread > 99 ? "99+" : unread}</span>}{item.to==="/chats"&&chatUnread>0&&<span className="badge" aria-label={`${chatUnread} unread messages`}>{chatUnread>99?"99+":chatUnread}</span>}</span><span className="nav-label">{mobile && profile ? "Profile" : item.label}</span></NavLink>;
  };
  const lockControl = status === "unlocked" ? <Button variant="ghost" onClick={() => lock()}><Icon name="lock"/> Lock account</Button> : status === "locked" ? <Link className="btn btn-ghost" to="/welcome" state={{ from: `${location.pathname}${location.search}${location.hash}` }}><Icon name="lock"/> Unlock account</Link> : <Link className="btn btn-primary" to="/welcome">Get started <Icon name="arrow" /></Link>;
  const fullWidth = location.pathname.startsWith("/games") || ["/chats", "/settings", "/welcome", "/compose", "/browser-plugin", "/kai", "/account", "/videos", "/images"].includes(location.pathname);
  if (/^\/games\/claims(?:\/|$)/.test(location.pathname)) return <div className="app app-claims">
    <GlassBackdrop/>
    <a className="skip-link" href="#main">Skip to game</a>
    <ClaimsNavigation/>
    <main id="main" className="claims-main" tabIndex={-1}>
      <FriendKeySync/>
      <div key={location.pathname} className="route-content">{children}</div>
    </main>
    <Toasts/>
  </div>;
  return <div className={`app ${sidebarCollapsed?"sidebar-collapsed":"sidebar-expanded"}${pageTitle ? " app-titled-page" : ""}${location.pathname === "/videos" ? " app-videos" : ""}${location.pathname === "/images" ? " app-images" : ""}${fullWidth ? " app-wide" : ""}${location.pathname === "/compose" ? " app-composing" : ""}${location.pathname === "/kai" ? " app-kai" : ""}${location.pathname==="/chats"?" app-chat":""}${location.pathname==="/chats"&&new URLSearchParams(location.search).has("group")?" chat-room-open":""}${chromeHidden ? " mobile-chrome-hidden" : ""}`}>
    <GlassBackdrop/>
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="sidebar">
      <div className="sidebar-header"><Link to="/" className="brand sidebar-brand" aria-label={`${APP_NAME} home`} title="OpenSocial home"><span className="sidebar-symbol"><BrandMark/></span><span className="sidebar-wordmark">Open<span className="brand-light">Social</span></span></Link><button type="button" className="sidebar-toggle" aria-label={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} title={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} aria-expanded={!sidebarCollapsed} aria-controls="desktop-nav" onClick={()=>updateSettings({sidebarCollapsed:!sidebarCollapsed})}><Icon name={sidebarCollapsed?"arrow":"back"} size={18}/></button></div>
      <nav id="desktop-nav" className="desktop-nav" aria-label="Primary">{[primary[0], secondary.find(item=>item.to==="/videos")!, secondary.find(item=>item.to==="/images")!, secondary.find(item=>item.to==="/groups")!, secondary.find(item=>item.to==="/games")!, primary[2], secondary[0], primary[3], primary[4], secondary.find(item=>item.to==="/wallet")!, secondary[1]].map(item => navItem(item))}</nav>
      <div className="sidebar-bottom">{navItem(secondary.find(item=>item.to==="/settings")!)}<button className="nav-item" aria-label="More" title="More" onClick={() => setMenuOpen(true)}><span className="nav-icon"><Icon name="more" size={22}/></span><span className="nav-label">More</span></button><Link className="btn btn-primary create-post" to="/compose" aria-label="Create a post" title="Create a post"><Icon name="plus" size={19}/><span className="nav-label">Create a post</span></Link><PrivacyPolicyLink footer /></div>
    </aside>
    <div className="app-workspace">
      <header className="topbar" inert={chromeHidden}>
        <Link to="/" className="brand mobile-brand" aria-label="OpenSocial home"><span>Open<span className="brand-light">Social</span></span></Link>
        {location.pathname === "/kai" && <Link to="/kai" className="kai-mobile-brand" aria-label="KAI"><Icon name="kai" size={25}/><strong>KAI</strong></Link>}
        <strong className="workspace-title">{pageTitle ?? "Open Social"}</strong>
        {location.pathname === "/" && <div className="header-feed-view"><FeedViewControl view={view} onChange={changeView}/></div>}
        <form className="header-search" role="search" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); navigate(`/people?q=${encodeURIComponent(String(data.get("q") ?? ""))}`); }}><Icon name="search"/><input name="q" aria-label="Find people by nickname" placeholder="Find your people…" maxLength={64}/><button type="submit" aria-label="Search people"><Icon name="arrow" size={18}/></button></form>
        <div className="topbar-actions">{status === "empty" && <Link className="btn btn-primary guest-join" to="/welcome" state={{ from: `${location.pathname}${location.search}${location.hash}` }}>Join Open Social</Link>}{status === "locked" && <Link className="btn btn-ghost header-unlock" to="/welcome" state={{ from: `${location.pathname}${location.search}${location.hash}` }}>Unlock</Link>}<HeaderOsat/>{["/", "/videos", "/images"].includes(location.pathname) && <FeedSwitch/>}<Link className="icon-button notification-link" to="/notifications" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}><Icon name="bell"/>{unread > 0 && <span className="notification-count" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}</Link>{account && <Link className="header-avatar" to={ownProfile} aria-label="View your profile" title="Your profile"><Avatar account={account} name={name} preview={false}/></Link>}<button type="button" className="icon-button mobile-more" aria-label="More menu" onClick={() => setMenuOpen(true)} aria-haspopup="dialog" aria-expanded={menuOpen}><Icon name="more"/></button></div>
      </header>
      <div className="app-banners"><DeploymentBanner/><IndexerBanner/><RegistrationBanner/><PwaStatus/><DesktopNotificationPrompt/></div>
      <div className="content-grid">
        <main id="main" className="main" tabIndex={-1} {...swipe}>
          <FriendKeySync/>
          {!location.pathname.startsWith("/games") && !["/kai","/account","/chats","/videos","/images","/notifications"].includes(location.pathname) && <AnnouncementCarousel/>}
          <div key={location.pathname} className="route-content">{children}</div>
        </main>
        {wide && !fullWidth && <SocialRail promotePlugin={false}/>}
      </div>
    </div>
    <nav className="mobile-nav" aria-label="Mobile navigation" inert={chromeHidden}>{mobilePrimary.map(item => navItem(item, true))}</nav>
    <dialog ref={menu} className="dialog more-menu" aria-labelledby="more-menu-title" onCancel={() => setMenuOpen(false)} onClose={() => setMenuOpen(false)}>
      <div className="page-header"><h2 id="more-menu-title">More to explore</h2><Button variant="ghost" aria-label="Close menu" onClick={() => setMenuOpen(false)}><Icon name="close"/></Button></div>
      <div ref={menuBody} className="more-menu-body">
        <nav aria-label="More navigation">{navItem(primary[1])}{secondary.filter(item => item.to !== "/tokens" || protocol?.deployment?.economy !== "token-free").map(item => navItem(item))}</nav>
        <div className="menu-footer"><InstallButton/>{lockControl}<PrivacyPolicyLink footer /></div>
      </div>
    </dialog>
    <MobileInstallPrompt blocked={chromeHidden || menuOpen || location.pathname === "/videos"}/>
    <Toasts/>
  </div>;
}
