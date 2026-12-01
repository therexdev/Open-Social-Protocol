import { useState } from "react";
import { Link } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { Button, Notice, Spinner } from "../../components/ui";
import { creditNumber } from "./client";
import { useKai } from "./useKai";

export function KaiPage() {
  const {client,overview,error,setError,loading,refreshing,refresh,redraw}=useKai();
  const [text,setText]=useState(""),[busy,setBusy]=useState(false),[chosen,setChosen]=useState(""),[linked,setLinked]=useState(false);
  const available=overview?.models.filter(m=>m.available) || [], model=chosen || available.find(m=>/gpt.*oss/i.test(m.model))?.model || available[0]?.model || "";
  async function send() {
    if(!client || busy || (!text.trim() && !client.state.pendingChat))return;
    setBusy(true);setError("");try{await client.chat(text.trim(),model,linked);setText("");await refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);redraw();}
  }
  return <section className="kai-page">
    <header className="kai-heading"><div><span className="kai-eyebrow">YOUR OPEN SOCIAL ASSISTANT</span><h1><span className="kai-orb" aria-hidden="true">✦</span> KAI</h1><p>Ask, explore, and find your next idea.</p></div><Link className="btn" to="/account">Credits & membership</Link></header>
    {loading && <Spinner label="Opening KAI"/>}
    {refreshing && overview && <p className="hint" role="status">Updating credits…</p>}
    {error && <Notice kind="error">{error} <Button variant="ghost" onClick={()=>void refresh()}>Refresh</Button></Notice>}
    {overview && <div className="kai-credit-strip"><span><strong>{creditNumber(overview.credits.free.available)}</strong> free today</span><span><strong>{creditNumber(overview.credits.membership.available)}</strong> membership</span><span><strong>{creditNumber(overview.credits.purchased.available)}</strong> purchased</span></div>}
    <div className="kai-conversation" role="log" aria-label="Conversation with KAI" aria-live="polite">
      {!client?.state.messages.length && <div className="kai-welcome"><span className="kai-orb" aria-hidden="true">✦</span><h2>What’s on your mind?</h2><p>Your Open Social account includes a daily KAI allowance.</p><div className="kai-starters">{["Help me write my first post","Explain Koinos in simple terms","Brainstorm ideas for my community"].map(s=><button key={s} onClick={()=>setText(s)}>{s} <span aria-hidden="true">↗</span></button>)}</div></div>}
      {client?.state.messages.map((m,i)=><article className={`kai-message kai-${m.role}`} key={i}><strong>{m.role==="user"?"You":"KAI"}</strong><ReactMarkdown components={{a:props=><a {...props} target="_blank" rel="noopener noreferrer"/>}}>{m.content}</ReactMarkdown></article>)}
      {client?.state.pendingChat && <article className="kai-message kai-user"><strong>You · {busy?"KAI is thinking…":"reply pending"}</strong><p>{client.state.pendingChat.messages.at(-1)?.content}</p></article>}
    </div>
    <form className="kai-compose" onSubmit={e=>{e.preventDefault();void send();}}>
      <label className="visually-hidden" htmlFor="kai-message">Message KAI</label><textarea id="kai-message" value={text} onChange={e=>setText(e.target.value)} placeholder="Message KAI…" rows={3} maxLength={12000} disabled={busy||!!client?.state.pendingChat} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();void send();}}}/>
      <div className="kai-compose-tools"><label><input type="checkbox" checked={client?.state.search || false} disabled={!overview?.search||busy||!!client?.state.pendingChat} onChange={e=>{if(client){client.state.search=e.target.checked;void client.save().then(redraw);}}}/> Search the web</label><label className="visually-hidden" htmlFor="kai-model">Model</label><select id="kai-model" value={model} onChange={e=>setChosen(e.target.value)} disabled={busy||!!client?.state.pendingChat}>{available.map(m=><option key={m.model} value={m.model}>{m.label || m.displayName || m.model}</option>)}</select><Button type="submit" variant="primary" busy={busy} disabled={!client||!model||(!text.trim()&&!client.state.pendingChat)}>{client?.state.pendingChat?"Retry saved message":"Send"}</Button></div>
      <label className="kai-spending"><input type="checkbox" checked={client?.state.usePurchased || false} disabled={busy||!!client?.state.pendingChat} onChange={e=>{if(client){client.state.usePurchased=e.target.checked;void client.save().then(redraw);}}}/> Use purchased credits when free and membership credits run out</label>
      {client?.state.linkedToken && <label className="kai-spending"><input type="checkbox" checked={linked} disabled={busy||!!client.state.pendingChat} onChange={e=>setLinked(e.target.checked)}/> Use my optionally linked KAI account for this conversation</label>}
      <p className="hint">Messages are sent to Koinos AI to generate replies. Search also sends your question to the search provider.</p>
    </form>
    {client?.state.pendingChat && !busy && <Button variant="ghost" onClick={()=>{void client.cancelChat().then(redraw).catch(e=>setError(e.message));}}>Cancel pending request</Button>}
    {!!client?.state.messages.length && !client.state.pendingChat && <Button variant="ghost" disabled={busy} onClick={()=>{if(client){client.state.messages=[];void client.save().then(redraw);}}}>New conversation</Button>}
  </section>;
}
