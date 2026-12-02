import { createContext, lazy, Suspense, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import type { PostView } from "../../api/indexer";
import { useSession } from "../session";
import { KaiProvider } from "../kai/useKai";

const ConversationSheet = lazy(() => import("../post/ConversationSheet"));
export interface ConversationTarget { post: PostView; onChanged?: () => void }
interface Experience {
  assistantId?: string;
  openAssistant: (id: string) => void;
  closeAssistant: () => void;
  openConversation: (post: PostView, onChanged?: () => void) => void;
  chats: Map<string, string>;
}
const Context = createContext<Experience | undefined>(undefined);
export const usePostExperience = () => useContext(Context);

/** One contextual assistant and one discussion at a time, sharing the account's existing KAI session. */
export function PostExperienceProvider({ children }: { children: ReactNode }) {
  const [assistantId, setAssistantId] = useState<string>();
  const [conversation, setConversation] = useState<ConversationTarget>();
  const { pathname } = useLocation();
  const session = useSession();
  const chats = useRef(new Map<string, string>());
  useEffect(() => { setAssistantId(undefined); setConversation(undefined); }, [pathname]);
  useEffect(() => { chats.current.clear(); setAssistantId(undefined); setConversation(undefined); }, [session]);
  const value = useMemo<Experience>(() => ({
    assistantId, openAssistant: setAssistantId, closeAssistant: () => setAssistantId(undefined),
    openConversation: (post, onChanged) => setConversation({ post, onChanged }), chats: chats.current,
  }), [assistantId]);
  return <Context.Provider value={value}>
    <KaiProvider enabled={!!assistantId || pathname === "/kai" || pathname === "/account"}>
      {children}
      {conversation && <Suspense fallback={null}><ConversationSheet key={conversation.post.postId} target={conversation} onClose={() => setConversation(undefined)}/></Suspense>}
    </KaiProvider>
  </Context.Provider>;
}
