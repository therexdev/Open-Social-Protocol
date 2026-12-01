import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { Icon } from "../../components/Icon";
import { Button, Notice, Spinner } from "../../components/ui";
import { useKai } from "./useKai";

/** Follow the visible viewport on mobile, including the on-screen keyboard. */
function useChatViewport() {
  useEffect(() => {
    const app=document.querySelector<HTMLElement>(".app-kai"), viewport=window.visualViewport;
    if(!app)return;
    const update=()=>{
      app.style.setProperty("--kai-viewport-height",`${viewport?.height ?? window.innerHeight}px`);
      app.style.setProperty("--kai-viewport-top",`${viewport?.offsetTop ?? 0}px`);
      app.classList.toggle("kai-keyboard-open",!!viewport && window.innerHeight-viewport.height>100);
    };
    update();viewport?.addEventListener("resize",update);viewport?.addEventListener("scroll",update);window.addEventListener("resize",update);
    return()=>{viewport?.removeEventListener("resize",update);viewport?.removeEventListener("scroll",update);window.removeEventListener("resize",update);app.classList.remove("kai-keyboard-open");app.style.removeProperty("--kai-viewport-height");app.style.removeProperty("--kai-viewport-top");};
  },[]);
}

export function KaiPage() {
  const {client,overview,error,setError,loading,refresh,redraw,version}=useKai();
  const [text,setText]=useState(""),[busy,setBusy]=useState(false),[chosen,setChosen]=useState(""),[linked,setLinked]=useState(false);
  const conversation=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null),follow=useRef(true);
  const available=overview?.models.filter(m=>m.available) || [];
  const model=(available.some(m=>m.model===chosen) ? chosen : "") || available.find(m=>/gpt.*oss/i.test(m.model))?.model || available[0]?.model || "";
  const pending=client?.state.pendingChat;
  useChatViewport();
  useEffect(()=>{if(follow.current && conversation.current)conversation.current.scrollTop=conversation.current.scrollHeight;},[version,busy]);
  useEffect(()=>{const el=input.current;if(el){el.style.height="auto";el.style.height=`${Math.min(el.scrollHeight,144)}px`;}},[text]);
  async function send() {
    if(!client || busy || (!text.trim()&&!client.state.pendingChat))return;
    setBusy(true);setError("");follow.current=true;
    try {
      const task=client.chat(text.trim(),model,linked);redraw();setText("");
      await task;redraw();void refresh();
    } catch(e) {setError((e as Error).message);}
    finally {setBusy(false);redraw();}
  }
  async function reset() {
    if(!client || busy || pending)return;
    client.state.messages=[];await client.save();setText("");redraw();input.current?.focus();
  }
  return <section className="kai-page" aria-label="KAI chat">
    <header className="kai-heading">
      <div className="kai-title"><span className="kai-orb" aria-hidden="true"><Icon name="kai" size={30}/></span><div><h1>KAI</h1><p>Your Open Social assistant</p></div></div>
      <div className="kai-heading-actions"><Link className="btn kai-desktop-membership" to="/account">Credits & membership</Link><Button variant="ghost" onClick={()=>void reset()} disabled={busy||!!pending||!client?.state.messages.length} aria-label="New conversation" title="New conversation"><Icon name="edit"/><span className="kai-new-label">New chat</span></Button></div>
    </header>
    {loading && <Spinner label="Opening KAI"/>}
    {error && <Notice kind="error">{error} <Button variant="ghost" onClick={()=>void refresh()}>Refresh</Button></Notice>}
    <div ref={conversation} className="kai-conversation" role="log" aria-label="Conversation with KAI" aria-live="polite" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
      {!client?.state.messages.length && !pending && <div className="kai-welcome"><span className="kai-orb" aria-hidden="true"><Icon name="kai" size={36}/></span><h2>What’s on your mind?</h2><p>A little curiosity can go a long way.</p><div className="kai-starters">{["Help me write my first post","Explain Koinos in simple terms","Brainstorm ideas for my community"].map(s=><button key={s} onClick={()=>{setText(s);input.current?.focus();}}>{s}<Icon name="arrow" size={16}/></button>)}</div></div>}
      {client?.state.messages.map((m,i)=><article className={`kai-message kai-${m.role}`} key={i}><strong className="kai-speaker">{m.role==="user"?"You":"KAI"}</strong><ReactMarkdown components={{a:props=><a {...props} target="_blank" rel="noopener noreferrer"/>}}>{m.content}</ReactMarkdown></article>)}
      {pending && <article className="kai-message kai-user"><strong className="kai-speaker">You</strong><p>{pending.messages.at(-1)?.content}</p></article>}
      {busy && <div className="kai-thinking" role="status"><Icon name="kai"/><span>KAI is thinking<span className="kai-dots" aria-hidden="true">…</span></span></div>}
    </div>
    <div className="kai-composer-dock">
      {pending && !busy && <div className="kai-pending"><span>Your message is saved. Retry to recover its reply.</span><Button variant="ghost" onClick={()=>{void client!.cancelChat().then(redraw).catch(e=>setError(e.message));}}>Cancel request</Button></div>}
      <form className="kai-compose" onSubmit={e=>{e.preventDefault();void send();}}>
        <label className="visually-hidden" htmlFor="kai-message">Message KAI</label>
        <textarea ref={input} id="kai-message" value={text} onChange={e=>setText(e.target.value)} placeholder="Message KAI…" rows={1} maxLength={12000} disabled={busy||!!pending} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();void send();}}}/>
        <div className="kai-compose-tools">
          <div className="kai-model-control"><label className="visually-hidden" htmlFor="kai-model">Model</label><select id="kai-model" value={model} onChange={e=>setChosen(e.target.value)} disabled={busy||!!pending||!available.length}>{!available.length&&<option value="">{loading?"Loading models…":"Models unavailable"}</option>}{available.map(m=><option key={m.model} value={m.model}>{m.label||m.displayName||m.model}</option>)}</select></div>
          {client?.state.linkedToken && <details className="kai-options"><summary aria-label="Chat options"><Icon name="settings" size={18}/></summary><label><input type="checkbox" checked={linked} disabled={busy||!!pending} onChange={e=>setLinked(e.target.checked)}/>Use my linked KAI account</label></details>}
          <Button className="kai-send" type="submit" variant="primary" busy={busy} disabled={!client||!model||(!text.trim()&&!pending)} aria-label={pending?"Retry saved message":"Send message"} title={pending?"Retry saved message":"Send message"}><Icon name={pending?"refresh":"up"}/></Button>
        </div>
      </form>
      <p className="kai-disclaimer">KAI can make mistakes. Check important information.</p>
    </div>
  </section>;
}
