import {keepComposerFocus} from "../conversation/viewport";
import {captureSendOrigin,animateSentBubble,type SendOrigin} from "../conversation/sendMotion";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { PostView } from "../../api/indexer";
import type { OpenedContent } from "../../api/decrypt";
import { openPost } from "../../api/decrypt";
import { chainKeyVerifier } from "../../api/keyProvenance";
import { useServices } from "../../api/services";
import { PostMarkdown } from "../../components/PostMarkdown";
import { Icon } from "../../components/Icon";
import { Button, Notice, Spinner } from "../../components/ui";
import { useSession } from "../session";
import { usePostExperience } from "../feed/PostExperience";
import { useKai } from "./useKai";
import { KaiMarkdown } from "./KaiMarkdown";
import { postContextPrompt } from "./postContext";

export default function PostKaiPanel({ post, content, name }: { post: PostView; content: OpenedContent; name: string }) {
  const { client, overview, loading, error, refresh, redraw } = useKai();
  const experience = usePostExperience()!, session = useSession(), services = useServices();
  const key = `${post.postId}:${post.contentHash}`;
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const [includeReplies, setIncludeReplies] = useState(false), [consent, setConsent] = useState(false);
  const [chatId, setChatId] = useState(() => experience.chats.get(key));
  const [chosen, setChosen] = useState("");
  const panel = useRef<HTMLElement>(null), input = useRef<HTMLTextAreaElement>(null), mounted = useRef(true), sending = useRef(false), title = useId();
  useEffect(() => { mounted.current = true; if (window.matchMedia?.("(min-width: 761px) and (hover: hover) and (pointer: fine)").matches) input.current?.focus({ preventScroll: true }); return () => { mounted.current = false; }; }, []);
  const chat = client?.state.savedChats?.find(chat => chat.id === chatId && !chat.deleted);
  const origin=useRef<SendOrigin|undefined>(undefined),pendingBubble=useRef<HTMLElement>(null),messages=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!chat?.pendingChat||!origin.current)return;
    if(messages.current)messages.current.scrollTop=messages.current.scrollHeight;
    const stop=animateSentBubble(origin.current,pendingBubble.current);origin.current=undefined;return stop;
  },[chat?.pendingChat?.id]);
  const models = overview?.models.filter(model => model.available) ?? [];
  const model = models.find(model => model.model === chosen)?.model || models.find(model => /gpt.*oss/i.test(model.model))?.model || models[0]?.model || "";
  const privatePost = post.audience !== 0 || !!post.collectionId;
  async function send() {
    if (!client || !session || sending.current || client.chatBusy || !model || (privatePost && !consent) || (!text.trim() && !chat?.pendingChat)) return;
    const question = text.trim();
    origin.current=chat?.pendingChat?undefined:captureSendOrigin(input.current);
    sending.current = true; setBusy(true); setProblem("");
    try {
      let id = experience.chats.get(key);
      if (id && client.state.savedChats?.some(chat => chat.id === id && !chat.deleted)) await client.selectChat(id);
      else {
        await client.newChat(); id = client.state.activeChatId!;
        await client.renameChat(id, `Post · ${name} · ${content.text.slice(0,45) || "Discussion"}`);
        experience.chats.set(key, id); if (mounted.current) setChatId(id);
      }
      let message = text.trim();
      if (!client.state.messages.length && !client.state.pendingChat) {
        let replies: { author: string; text: string; postId: string }[] | undefined;
        if (includeReplies) {
          const page = await services.indexer.replies(post.postId, { viewer: session.identity.account, limit: 12 });
          const verify = services.protocol ? chainKeyVerifier(services.protocol) : undefined;
          const opened = await Promise.all(page.items.slice(0,12).filter(reply => privatePost || reply.audience === 0 && !reply.collectionId).map(async reply => {
            const result = await openPost(reply, { chainId: services.resolved.chainId ?? "", keys: session.keys,
              me: { account: session.identity.account, seed: session.identity.seed, encryption: session.identity.encryption },
              keySource: services.indexer, verify, chain: services.protocol });
            return "content" in result ? { author: reply.author, postId: reply.postId, text: result.content.text } : undefined;
          }));
          replies = opened.filter((reply): reply is NonNullable<typeof reply> => !!reply);
        }
        message = postContextPrompt(post, content, message, replies);
      }
      const task = client.chat(message, model); redraw();
      if (mounted.current) setText(current=>current.trim()===question?"":current);
      await task; redraw(); void refresh();
    } catch (cause) { if (mounted.current) { setProblem((cause as Error).message); if (!client.state.pendingChat) setText(current=>current||question); } }
    finally { sending.current = false; if (mounted.current) setBusy(false); redraw(); }
  }
  return <section ref={panel} className="post-kai-panel" aria-labelledby={title} data-no-swipe>
    <div className="post-kai-source"><Icon name={privatePost ? "lock" : "message"}/><div><strong>About {name}’s post</strong><p><PostMarkdown text={content.text || "A media post"} inline/></p></div></div>
    <h3 id={title}><Icon name="kai" size={26}/>Ask KAI</h3>
    {!session && <Notice><Link to="/welcome">Unlock your account</Link> to ask KAI about this post.</Notice>}
    {loading && <Spinner label="Opening KAI"/>}
    {error && <Notice kind="error">{error} <Button onClick={() => void refresh()}>Retry</Button></Notice>}
    {!chat?.messages.length && <><p className="post-kai-intro">A little more context. A new perspective.</p><div className="post-kai-suggestions">
      {[{ label: "Explain", prompt: "Explain this post in simple terms." }, { label: "Translate", prompt: `Translate this post into ${navigator.language || "English"}.` },
        { label: "Summarize replies", prompt: "Summarize the main points in the available replies.", replies: true }, { label: "Ask a question", prompt: "" }].map(action =>
        <button type="button" key={action.label} disabled={busy || !!chat?.pendingChat} onClick={() => { setText(action.prompt); setIncludeReplies(!!action.replies); input.current?.focus(); }}>{action.label}</button>)}
    </div></>}
    <div ref={messages} className="post-kai-messages" role="log" aria-label="KAI discussion about this post" aria-live="polite">
      {chat?.messages.map((message, index) => <article key={index} className={`post-kai-message post-kai-${message.role}`}><strong>{message.role === "assistant" ? "KAI" : "You"}</strong>{message.role === "assistant" ? <KaiMarkdown text={message.content}/> : <p>{index === 0 ? message.content.split("\n\nUser question:\n").at(-1) : message.content}</p>}</article>)}
      {chat?.pendingChat && <article ref={pendingBubble} className="post-kai-message post-kai-user"><strong>You</strong><p>{chat.pendingChat.messages.at(-1)?.content.split("\n\nUser question:\n").at(-1)}</p></article>}
      {busy && <Spinner label="KAI is thinking"/>}
    </div>
    {privatePost && <label className="post-kai-consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/>Share this private post’s text and any requested replies with KAI for this conversation.</label>}
    {includeReplies && !chat?.messages.length && <p className="hint">Includes up to 12 accessible replies.</p>}
    {problem && <Notice kind="error">{problem}</Notice>}
    {chat?.pendingChat && !busy && <p className="hint">Your request is saved. Retry to recover the same answer.</p>}
    <form className="post-kai-compose" onSubmit={event => { event.preventDefault(); void send(); }}>
      <label className="visually-hidden" htmlFor={`${title}-input`}>Ask about this post</label>
      <textarea id={`${title}-input`} ref={input} placeholder="Ask about this post…" value={text} rows={2} maxLength={12000}
        onChange={event => setText(event.target.value)}/>
      <div><label className="visually-hidden" htmlFor={`${title}-model`}>KAI model</label><select id={`${title}-model`} value={model} disabled={busy || !!chat?.pendingChat} onChange={event => setChosen(event.target.value)}>
        {!models.length && <option value="">{loading ? "Loading models…" : "Models unavailable"}</option>}{models.map(model => <option key={model.model} value={model.model}>{model.label || model.displayName || model.model}</option>)}
      </select><Button onPointerDown={e=>keepComposerFocus(e,input.current)} type="submit" variant="primary" aria-label={chat?.pendingChat ? "Retry post question" : "Send post question"} busy={busy}
        disabled={!client || !model || client.chatBusy || (privatePost && !consent) || (!text.trim() && !chat?.pendingChat)}><Icon name={chat?.pendingChat ? "refresh" : "sendUp"}/></Button></div>
    </form>
  </section>;
}
