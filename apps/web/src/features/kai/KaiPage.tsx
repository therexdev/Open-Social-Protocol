import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { KaiMarkdown } from "./KaiMarkdown";
import { Icon } from "../../components/Icon";
import { Button, Notice, Spinner } from "../../components/ui";
import { useKai } from "./useKai";
import { SavedChats } from "./SavedChats";
import { ImagesPanel } from "./ImagesPanel";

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
  const [imagesOpen,setImagesOpen]=useState(false);
  const {client,overview,error,setError,loading,refresh,redraw,version}=useKai();
  const [text,setText]=useState(""),[busy,setBusy]=useState(false),[chosen,setChosen]=useState(""),[linked,setLinked]=useState(false),[savedOpen,setSavedOpen]=useState(false);
  const conversation=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null),follow=useRef(true);
  const available=overview?.models?.filter(m=>m.available) || [];
  const model=(available.some(m=>m.model===chosen) ? chosen : "") || available.find(m=>/gpt.*oss/i.test(m.model))?.model || available[0]?.model || "";
  const pending=client?.state.pendingChat;
  const requestBusy=busy||!!client?.chatBusy;
  const activeChatId=client?.state.activeChatId;
  useChatViewport();
  useEffect(()=>{setText(client?.state.draft || "");setChosen(client?.state.model || "");setSavedOpen(false);follow.current=true;},[client,activeChatId]);
  useEffect(()=>{
    if(!client || busy)return;
    const timer=setTimeout(()=>{if(client.state.activeChatId===activeChatId)void client.save().catch(e=>setError(e.message));},400);
    return()=>clearTimeout(timer);
  },[text,client,activeChatId,busy,setError]);
  useEffect(()=>{if(!imagesOpen && follow.current && conversation.current)conversation.current.scrollTop=conversation.current.scrollHeight;},[version,busy,imagesOpen]);
  useEffect(()=>{const el=input.current;if(el&&!imagesOpen){el.style.height="auto";el.style.height=`${Math.min(el.scrollHeight,144)}px`;}},[text,imagesOpen]);
  async function send(continuation?:string) {
    const message=continuation??text.trim();
    if(!client || busy || (!message&&!client.state.pendingChat))return;
    setBusy(true);setError("");follow.current=true;
    try {
      const task=client.chat(message,model,linked);redraw();setText("");
      await task;redraw();void refresh();
    } catch(e) {setError((e as Error).message);if(client.state.draft)setText(client.state.draft);}
    finally {setBusy(false);redraw();}
  }
  async function reset() {
    if(!client || busy)return;
    try{await client.newChat();setImagesOpen(false);setText("");redraw();input.current?.focus();}catch(e){setError((e as Error).message);}
  }
  return <section className="kai-page" aria-label="KAI">
    <header className="kai-heading">
      <div className="kai-title"><span className="kai-orb" aria-hidden="true"><Icon name="kai" size={30}/></span><div><h1>KAI</h1><p>Your Open Social assistant</p></div></div>
      <div className="kai-heading-actions"><Link className="btn kai-desktop-membership" to="/account">Members & Credits</Link><Button variant="ghost" onClick={()=>{setImagesOpen(false);setSavedOpen(true);}} disabled={requestBusy||!client}><Icon name="list"/><span>Saved chats</span></Button><Button variant="ghost" onClick={()=>void reset()} disabled={requestBusy||!client||(!client.state.messages.length&&!pending&&!text)} aria-label="New chat" title="New chat"><Icon name="edit"/><span className="kai-new-label">New chat</span></Button></div>
    </header>
    <div className="kai-modes" role="group" aria-label="KAI mode">
      <button type="button" aria-pressed={!imagesOpen} onClick={()=>setImagesOpen(false)}><Icon name="message" size={17}/>Chat</button>
      <button type="button" aria-pressed={imagesOpen} onClick={()=>{setImagesOpen(true);void refresh();}}><Icon name="photo" size={17}/>Images</button>
    </div>
    {loading && <Spinner label="Opening KAI"/>}
    {error && <Notice kind="error">{error} <Button variant="ghost" onClick={()=>void refresh()}>Refresh</Button></Notice>}
    <ImagesPanel linked={linked} hidden={!imagesOpen}/>
    <div hidden={imagesOpen} ref={conversation} className="kai-conversation" role="log" aria-label="Conversation with KAI" aria-live="polite" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
      {!client?.state.messages.length && !pending && <div className="kai-welcome"><span className="kai-orb" aria-hidden="true"><Icon name="kai" size={36}/></span><h2>What’s on your mind?</h2><p>A little curiosity can go a long way.</p><div className="kai-starters">{["Help me write my first post","Explain Koinos in simple terms","Brainstorm ideas for my community"].map(s=><button key={s} onClick={()=>{setText(s);if(client)client.state.draft=s;input.current?.focus();}}>{s}<Icon name="arrow" size={16}/></button>)}</div></div>}
      {client?.state.messages.map((m,i)=><article className={`kai-message kai-${m.role}`} key={i}><strong className="kai-speaker">{m.role==="user"?"You":"KAI"}</strong>{m.role==="assistant"?<KaiMarkdown text={m.content}/>:<p>{m.content}</p>}</article>)}
      {pending && <article className="kai-message kai-user"><strong className="kai-speaker">You</strong><p>{pending.messages.at(-1)?.content}</p></article>}
      {busy && <div className="kai-thinking" role="status"><Icon name="kai"/><span>KAI is thinking<span className="kai-dots" aria-hidden="true">…</span></span></div>}
      {!pending&&client?.state.messages.at(-1)?.finishReason==="length"&&<div className="kai-truncated"><span>KAI reached the reply limit.</span><Button variant="ghost" disabled={requestBusy||!model} onClick={()=>void send("Continue your previous answer from where it stopped. Do not repeat the parts already provided.")}>Continue</Button></div>}
    </div>
    <div className="kai-composer-dock" hidden={imagesOpen}>
      {pending && !busy && <div className="kai-pending"><span>Your message is saved. Retry to recover its reply.</span><Button variant="ghost" onClick={()=>{void client!.cancelChat().then(redraw).catch(e=>setError(e.message));}}>Cancel request</Button></div>}
      <form className="kai-compose" onSubmit={e=>{e.preventDefault();void send();}}>
        <label className="visually-hidden" htmlFor="kai-message">Message KAI</label>
        <textarea ref={input} id="kai-message" value={text} onChange={e=>{setText(e.target.value);if(client)client.state.draft=e.target.value;}} placeholder="Message KAI…" rows={1} maxLength={1000000} disabled={requestBusy||!!pending} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();void send();}}}/>
        <div className="kai-compose-tools">
          <div className="kai-model-control"><label className="visually-hidden" htmlFor="kai-model">Model</label><select id="kai-model" value={model} onChange={e=>setChosen(e.target.value)} disabled={requestBusy||!!pending||!available.length}>{!available.length&&<option value="">{loading?"Loading models…":"Models unavailable"}</option>}{available.map(m=><option key={m.model} value={m.model}>{m.label||m.displayName||m.model}</option>)}</select></div>
          {client?.state.linkedToken && <details className="kai-options"><summary aria-label="Chat options"><Icon name="settings" size={18}/></summary><label><input type="checkbox" checked={linked} disabled={requestBusy||!!pending} onChange={e=>setLinked(e.target.checked)}/>Use my linked KAI account</label></details>}
          <Button className="kai-send" type="submit" variant="primary" busy={busy} disabled={requestBusy||!client||!model||(!text.trim()&&!pending)} aria-label={pending?"Retry saved message":"Send message"} title={pending?"Retry saved message":"Send message"}><Icon name={pending?"refresh":"up"}/></Button>
        </div>
      </form>
      <p className="kai-disclaimer">KAI can make mistakes. Check important information.</p>
    </div>
    {client&&<SavedChats client={client} open={savedOpen} onClose={()=>setSavedOpen(false)} onSelect={async id=>{await client.selectChat(id);setSavedOpen(false);redraw();}} redraw={redraw} onError={setError}/>}
  </section>;
}
