import { createContext, lazy, Suspense, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import type { PostView } from "../../api/indexer";
import { useSession } from "../session";
import { KaiProvider } from "../kai/useKai";
import { Button, Spinner } from "../../components/ui";

const ConversationSheet = lazy(() => import("../post/ConversationSheet"));
export interface ConversationTarget { post: PostView; onChanged?: () => void }
interface Experience {
  conversationOpen?: boolean;
  assistantId?: string;
  openAssistant: (id: string) => void;
  closeAssistant: () => void;
  openConversation: (post: PostView, onChanged?: () => void) => void;
  chats: Map<string, string>;
}
const Context = createContext<Experience | undefined>(undefined);
export const usePostExperience = () => useContext(Context);

/** A cold comments chunk must still acknowledge the first tap immediately. */
function ConversationLoading({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current, previous = document.activeElement as HTMLElement | null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    if (element?.showModal) element.showModal(); else element?.setAttribute("open", "");
    return () => {
      element?.close?.(); document.documentElement.style.overflow = overflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={dialog} className="conversation-sheet" aria-label="Opening conversation" data-no-swipe
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="conversation-heading"><h2>Conversation</h2><Button variant="ghost" onClick={onClose}>Cancel</Button></header>
    <Spinner label="Opening comments"/>
  </dialog>, document.body);
}

/** One contextual assistant and one discussion at a time, sharing the account's existing KAI session. */
export function PostExperienceProvider({ children }: { children: ReactNode }) {
  const location = useLocation(), navigate = useNavigate();
  const { pathname } = location;
  const assistantId = location.state?.ospAssistant as string | undefined;
  // A same-page history entry lets browser/Android Back dismiss the sheet while
  // keeping the feed mounted. Only serializable post data goes into history.
  const conversationPost = location.state?.ospConversation as PostView | undefined;
  const changed = useRef<ConversationTarget | undefined>(undefined);
  const conversation = conversationPost && { post: conversationPost, onChanged: changed.current?.post.postId === conversationPost.postId ? changed.current.onChanged : undefined };
  const session = useSession();
  const chats = useRef(new Map<string, string>());
  const previousSession = useRef(session);
  useEffect(() => {
    chats.current.clear();
    if (previousSession.current !== session && (conversationPost || assistantId)) {
      const { ospConversation: _closed, ospAssistant: _assistant, ...state } = location.state;
      navigate(`${pathname}${location.search}${location.hash}`, { replace: true, state });
    }
    previousSession.current = session;
  }, [session]);
  const value = useMemo<Experience>(() => ({
    conversationOpen: !!conversation,
    assistantId,
    openAssistant: id => navigate(`${pathname}${location.search}${location.hash}`, { state: { ...location.state, ospAssistant: id }, replace: !!assistantId, preventScrollReset: true }),
    closeAssistant: () => { if (assistantId) navigate(-1); },
    openConversation: (post, onChanged) => {
      changed.current = { post, onChanged };
      navigate(`${pathname}${location.search}${location.hash}`, { state: { ...location.state, ospConversation: post }, replace: !!conversationPost, preventScrollReset: true });
    }, chats: chats.current,
  }), [assistantId, location, navigate]);
  return <Context.Provider value={value}>
    <KaiProvider enabled={!!assistantId || pathname === "/kai" || pathname === "/account"}>
      {children}
      {conversation && <Suspense fallback={<ConversationLoading onClose={() => navigate(-1)}/>}><ConversationSheet key={conversation.post.postId} target={conversation} onClose={() => navigate(-1)}/></Suspense>}
    </KaiProvider>
  </Context.Provider>;
}
