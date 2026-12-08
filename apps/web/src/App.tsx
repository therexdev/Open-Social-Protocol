import { ImagesPage } from "./features/media/ImagesPage";
const gamePages = () => import("./features/games/Games");
const GamesPage = lazy(() => gamePages().then(m => ({ default: m.GamesPage })));
const ClaimsPage = lazy(() => gamePages().then(m => ({ default: m.ClaimsPage })));
const ClaimPage = lazy(() => gamePages().then(m => ({ default: m.ClaimPage })));
const NewClaimPage = lazy(() => gamePages().then(m => ({ default: m.NewClaimPage })));
import { MusicPage } from "./features/music/MusicPage";
import { MusicDeliverySync } from "./features/music/MusicDeliverySync";
import { SpacesPage, CollectionPage } from "./features/library/LibraryPages";
/** Routes and the account gate: empty vault -> onboarding, locked -> unlock screen, unlocked -> app. */
import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { ServicesProvider, useServices, type ServicesProviderProps } from "./api/services";
import { BrowserPluginPage } from "./features/plugin/BrowserPluginPage";
import { AboutPage } from "./features/about/AboutPage";
import { PeoplePage } from "./features/people/PeopleSearch";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { ComposerPage } from "./features/composer/ComposerPage";
import { PublishingProvider } from "./features/composer/PublishingProvider";
import { FeedPage } from "./features/feed/FeedPage";
import { VideosPage } from "./features/media/VideosPage";
import { HashtagPage } from "./features/feed/HashtagPage";
import { FriendsPage } from "./features/friends/FriendsPage";
import { NotificationsPage } from "./features/notifications/NotificationsPage";
import { OnboardingPage } from "./features/onboarding/OnboardingPage";
import { UnlockScreen } from "./features/onboarding/UnlockScreen";
import { PostPage } from "./features/post/PostPage";
import { ProfilePage } from "./features/profile/ProfilePage";
import { HandleProfilePage } from "./features/profile/HandleProfilePage";
import { RecoveryPage } from "./features/recovery/RecoveryPage";
import {ChatProvider} from "./features/chat/ChatProvider";
import {ChatPage} from "./features/chat/ChatPage";
import { TokensPage } from "./features/tokens/TokensPage";
import { WalletPage } from "./features/wallet/WalletPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { AccountAccessPage } from "./features/accounts/AccountAccessPage";
import { LinkedAccountsPage } from "./features/accounts/LinkedAccountsPage";
import { HostedSessionEffects } from "./features/accounts/HostedSessionEffects";
import { useAccount } from "./stores/account";
import { useSettings } from "./stores/settings";
import { VaultProvider, useVault } from "./vault/context";
import { useVault as defaultVault, type VaultStore } from "./vault/store";

/** Pages that need an account: onboarding when none exists, unlock when locked. */
function RequireAccount({ children }: { children: ReactNode }) {
  const status = useVault((s) => s.status);
  const location = useLocation();
  if (status === "loading") return <Spinner label="Opening your vault" />;
  if (status === "empty")
    return <Navigate to="/welcome" replace state={{ from: location.pathname + location.search }} />;
  if (status === "locked") return <UnlockScreen />;
  return <>{children}</>;
}

/** Public reading does not create, unlock, or require an account. */
function Optional({ children }: { children: ReactNode }) {
  const status = useVault((s) => s.status);
  if (status === "loading") return <Spinner label="Opening your vault" />;
  return <>{children}</>;
}

function AccountEffects() {
  const status = useVault((s) => s.status);
  const account = useVault((s) => s.account);
  const setAutoLockMs = useVault((s) => s.setAutoLockMs);
  const autoLockMinutes = useSettings((s) => s.autoLockMinutes);
  const services = useServices();
  const check = useAccount((s) => s.check);
  const reset = useAccount((s) => s.reset);
  useEffect(() => {
    setAutoLockMs(autoLockMinutes * 60_000);
  }, [autoLockMinutes, setAutoLockMs]);
  const lastServices = useRef(services);
  useEffect(() => {
    // A network / endpoint change may point at a chain where the account is not registered: re-check.
    const force = lastServices.current !== services;
    lastServices.current = services;
    if (status === "empty") reset();
    if (status !== "unlocked" || !account) return;
    void check(services, account, force);
    const retry = () => {
      if (document.visibilityState !== "hidden") void check(services, account);
    };
    const timer = window.setInterval(retry, 30_000);
    window.addEventListener("focus", retry);
    window.addEventListener("online", retry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", retry);
      window.removeEventListener("online", retry);
    };
  }, [status, account, services, check, reset]);
  return null;
}

function OwnProfile() {
  const account = useVault((s) => s.account);
  return account ? (
    <Navigate to={`/u/${account}`} replace />
  ) : (
    <Navigate to="/welcome" replace state={{ from: "/me" }} />
  );
}

function PushAccountSync(){
  const account=useVault(s=>s.account),status=useVault(s=>s.status);
  useEffect(()=>{if(status==="loading")return;let active=true;if("serviceWorker" in navigator)void navigator.serviceWorker.getRegistration().then(registration=>{if(active)registration?.active?.postMessage({type:"PUSH_CURRENT_ACCOUNT",account:account??null});});return()=>{active=false;};},[account,status]);
  return null;
}

function LegacyChatsRedirect() {
  const location = useLocation();
  const path = location.pathname.replace(/^\/messages(?=\/|$)/, "/chats").replace(/^\/chats\/legacy(?:\/.*)?$/, "/chats");
  return <Navigate replace to={`${path}${location.search}${location.hash}`}/>;
}

function LegacyGroupsRedirect() {
  const location = useLocation();
  return <Navigate replace to={`/spaces${location.search}${location.hash}`}/>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/games" element={<Optional><Suspense fallback={<Spinner label="Opening game"/>}><GamesPage/></Suspense></Optional>}/>
      <Route path="/games/claims" element={<Optional><Suspense fallback={<Spinner label="Opening game"/>}><ClaimsPage/></Suspense></Optional>}/>
      <Route path="/games/claims/new" element={<RequireAccount><Suspense fallback={<Spinner label="Opening game"/>}><NewClaimPage/></Suspense></RequireAccount>}/>
      <Route path="/games/claims/:id" element={<Optional><Suspense fallback={<Spinner label="Opening game"/>}><ClaimPage/></Suspense></Optional>}/>
      <Route path="/images" element={<Optional><ImagesPage/></Optional>}/>
      <Route element={<RequireAccount><Outlet/></RequireAccount>}>
        <Route path="/kai" element={<KaiPage/>}/>
        <Route path="/account" element={<AccountPage/>}/>
      </Route>
      <Route
        path="/music/:id"
        element={
          <Optional>
            <MusicPage />
          </Optional>
        }
      />
      <Route
        path="/spaces"
        element={
          <RequireAccount>
            <SpacesPage />
          </RequireAccount>
        }
      />
      <Route
        path="/collections/:id"
        element={
          <Optional>
            <CollectionPage />
          </Optional>
        }
      />
      <Route path="/browser-plugin" element={<BrowserPluginPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/people" element={<PeoplePage />} />
      <Route path="/videos" element={<Optional><VideosPage/></Optional>} />
      <Route
        path="/tags/:tag"
        element={
          <Optional>
            <HashtagPage />
          </Optional>
        }
      />
      <Route
        path="/me"
        element={
          <RequireAccount>
            <OwnProfile />
          </RequireAccount>
        }
      />
      <Route path="/welcome" element={<OnboardingPage />} />
      <Route path="/account-access" element={<AccountAccessPage />} />
      <Route path="/linked-accounts" element={<RequireAccount><LinkedAccountsPage /></RequireAccount>} />
      <Route path="/recover" element={<RecoveryPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route
        path="/"
        element={
          <Optional>
            <FeedPage />
          </Optional>
        }
      />
      <Route
        path="/post/:postId"
        element={
          <Optional>
            <PostPage />
          </Optional>
        }
      />
      <Route
        path="/u/:account"
        element={
          <Optional>
            <ProfilePage />
          </Optional>
        }
      />
      <Route
        path="/compose"
        element={
          <RequireAccount>
            <ComposerPage />
          </RequireAccount>
        }
      />
      <Route
        path="/friends"
        element={
          <RequireAccount>
            <FriendsPage />
          </RequireAccount>
        }
      />
      <Route
        path="/notifications"
        element={
          <RequireAccount>
            <NotificationsPage />
          </RequireAccount>
        }
      />
      <Route
        path="/chats"
        element={
          <RequireAccount>
            <ChatPage />
          </RequireAccount>
        }
      />
      <Route path="/groups" element={<LegacyGroupsRedirect/>}/>
      <Route path="/messages/*" element={<LegacyChatsRedirect/>}/>
      <Route path="/chats/legacy/*" element={<LegacyChatsRedirect/>}/>
      <Route
        path="/tokens"
        element={
          <RequireAccount>
            <TokensPage />
          </RequireAccount>
        }
      />
      <Route
        path="/wallet"
        element={
          <RequireAccount>
            <WalletPage />
          </RequireAccount>
        }
      />
      <Route path="/:profileHandle" element={<Optional><HandleProfilePage/></Optional>}/>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export interface AppProps {
  vault?: VaultStore;
  /** Test hooks: settings store and service factory (fake indexer / provider). */
  settings?: ServicesProviderProps["store"];
  services?: ServicesProviderProps["factory"];
}

export function App({ vault = defaultVault, settings, services }: AppProps) {
  useEffect(() => {
    if (vault.getState().status === "loading") void vault.getState().init();
  }, [vault]);
  return (
    <VaultProvider store={vault}>
      <ServicesProvider
        {...(settings && { store: settings })}
        {...(services && { factory: services })}
      >
        <PublishingProvider>
          <ChatProvider><PushAccountSync/>
            <AccountEffects />
            <HostedSessionEffects />
            <MusicDeliverySync />
            <PostExperienceProvider>
              <Layout><AppRoutes /></Layout>
            </PostExperienceProvider>
          </ChatProvider>
        </PublishingProvider>
      </ServicesProvider>
    </VaultProvider>
  );
}
import { KaiPage } from "./features/kai/KaiPage";
import "./features/kai/kai.css";
import { AccountPage } from "./features/members/AccountPage";
import { PostExperienceProvider } from "./features/feed/PostExperience";
