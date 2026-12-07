import { ChatImage } from "./ChatImage";
import { imagePostFile } from "./ImagesPanel";
import type { KaiImageFile } from "./client";
import { imageIntent, promptImageSize, prepareChatAttachment, type ChatAttachment } from "./chatMedia";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { KaiMarkdown } from "./KaiMarkdown";
import { Icon } from "../../components/Icon";
import { Button, Notice, Spinner } from "../../components/ui";
import { useKai } from "./useKai";
import { SavedChats } from "./SavedChats";

import {captureSendOrigin,animateSentBubble,type SendOrigin} from "../conversation/sendMotion";
import {useConversationViewport,keepComposerFocus} from "../conversation/viewport";
export function KaiPage() {
  const imagesOpen=false;const setImagesOpen=(_value:boolean)=>{};
  const [attachments,setAttachments]=useState<ChatAttachment[]>([]),[preparing,setPreparing]=useState(false);
  const uploadInput=useRef<HTMLInputElement>(null);
  const {client,overview,error,setError,loading,refresh,redraw,version}=useKai();
  const [text,setText]=useState(""),[busy,setBusy]=useState(false),[chosen,setChosen]=useState(""),[linked,setLinked]=useState(false),[savedOpen,setSavedOpen]=useState(false);
  const sendOrigin=useRef<SendOrigin|undefined>(undefined),flight=useRef<(()=>void)|undefined>(undefined),pendingBubble=useRef<HTMLElement>(null);
  const conversation=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null),follow=useRef(true);
  const available=overview?.models?.filter(m=>m.available) || [];
  const model=(available.some(m=>m.model===chosen) ? chosen : "") || available.find(m=>/gpt.*oss/i.test(m.model))?.model || available[0]?.model || "";
  const pending=client?.state.pendingChat;
  const requestBusy=busy||!!client?.chatBusy;
  const activeChatId=client?.state.activeChatId;
  useConversationViewport("kai");
  useEffect(()=>{setText(client?.state.draft || "");setChosen(client?.state.model || "");setSavedOpen(false);setAttachments([]);follow.current=true;},[client,activeChatId]);
  useEffect(()=>{
    if(!client || busy)return;
    const timer=setTimeout(()=>{if(client.state.activeChatId===activeChatId)void client.save().catch(e=>setError(e.message));},400);
    return()=>clearTimeout(timer);
  },[text,client,activeChatId,busy,setError]);
  useEffect(()=>{if(!imagesOpen && follow.current && conversation.current)conversation.current.scrollTop=conversation.current.scrollHeight;},[version,busy,imagesOpen]);
  useEffect(()=>{const el=input.current;if(el&&!imagesOpen){el.style.height="auto";el.style.height=`${Math.min(el.scrollHeight,144)}px`;}},[text,imagesOpen]);
  useLayoutEffect(()=>{
    if(pending?.id&&sendOrigin.current){if(conversation.current)conversation.current.scrollTop=conversation.current.scrollHeight;flight.current?.();flight.current=animateSentBubble(sendOrigin.current,pendingBubble.current);sendOrigin.current=undefined;}
    return()=>{flight.current?.();flight.current=undefined;};
  },[pending?.id]);
  async function send(continuation?:string) {
    const message=continuation??text.trim();
    if(!client || busy || (!message&&!client.state.pendingChat&&!client.state.pendingChatImage))return;
    sendOrigin.current=client.state.pendingChat||continuation?undefined:captureSendOrigin(input.current);
    setBusy(true);setError("");follow.current=true;
    try {
      const wantsImage=!!client.state.pendingChatImage || imageIntent(message,attachments.some(item=>item.kind==="image"));
      const task=wantsImage ? client.chatImage(message,linked,{size:promptImageSize(message),reference:attachments.find(item=>item.kind==="image")?.reference},attachments) : client.chat(message,model,linked,attachments);
      redraw();setText("");
      await task;setAttachments([]);redraw();void refresh();
    } catch(e) {setError((e as Error).message);if(client.state.draft)setText(client.state.draft);}
    finally {setBusy(false);redraw();}
  }
  async function reset() {
    if(!client || busy)return;
    try{await client.newChat();setImagesOpen(false);setText("");setAttachments([]);redraw();}catch(e){setError((e as Error).message);}
  }
  async function attach(files:File[]) {
    if(preparing||requestBusy)return;setPreparing(true);setError("");
    try{if(files.length+attachments.length>6)throw Error("Attach up to six files.");const values:ChatAttachment[]=[];for(const file of files)values.push(await prepareChatAttachment(file));if([...attachments,...values].filter(item=>item.kind==="image").length>1)throw Error("Use one reference image for each edit.");setAttachments(current=>[...current,...values]);}catch(cause){setError((cause as Error).message);}finally{setPreparing(false);}
  }
  function editImage(image:KaiImageFile){setSavedOpen(false);void attach([imagePostFile(image)]);setText("");}
  return <section className="kai-page" aria-label="KAI">
    <header className="kai-heading">
      <div className="kai-title"><span className="kai-orb" aria-hidden="true"><Icon name="kai" size={30}/></span><div><h1>KAI</h1><p>Your Open Social assistant</p></div></div>
      <div className="kai-heading-actions"><Link className="btn kai-desktop-membership" to="/account">Members</Link><Button variant="ghost" onClick={()=>{setImagesOpen(false);setSavedOpen(true);}} disabled={requestBusy||!client}><Icon name="list"/><span>Saved</span></Button><Button variant="ghost" onClick={()=>void reset()} disabled={requestBusy||!client||(!client.state.messages.length&&!pending&&!text)} aria-label="New chat" title="New chat"><Icon name="edit"/><span className="kai-new-label">New chat</span></Button></div>
    </header>

    {loading && <Spinner label="Opening KAI"/>}
    {error && <Notice kind="error">{error} <Button variant="ghost" onClick={()=>void refresh()}>Refresh</Button></Notice>}

    <div hidden={imagesOpen} ref={conversation} className="kai-conversation" role="log" aria-label="Conversation with KAI" aria-live="polite" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
      {!client?.state.messages.length && !pending && !client?.state.pendingChatImage && !busy && <div className="kai-welcome"><span className="kai-orb" aria-hidden="true"><Icon name="kai" size={36}/></span><h2>What’s on your mind?</h2><p>A little curiosity can go a long way.</p><p className="kai-disclaimer">KAI can make mistakes. Check important information.</p><div className="kai-starters">{["Help me write my first post","Explain Koinos in simple terms","Brainstorm ideas for my community"].map(s=><button key={s} onClick={()=>{setText(s);if(client)client.state.draft=s;input.current?.focus();}}>{s}<Icon name="arrow" size={16}/></button>)}</div></div>}
      {client?.state.messages.map((m,i)=><article className={`kai-message kai-${m.role}`} key={i}><strong className="kai-speaker">{m.role==="user"?"You":"KAI"}</strong>{m.role==="assistant"?<KaiMarkdown text={m.content}/>:<p>{m.content}</p>}{m.image&&client&&<ChatImage client={client} id={m.image.id} onEdit={editImage}/>}</article>)}
      {client?.state.pendingChatImage&&<article className="kai-message kai-user"><strong className="kai-speaker">You</strong><p>{client.state.pendingChatImage.text}</p></article>}
      {pending && <article ref={pendingBubble} className="kai-message kai-user"><strong className="kai-speaker">You</strong><p>{pending.messages.at(-1)?.content}</p></article>}
      {busy && <div className="kai-thinking" role="status"><Icon name="kai"/><span>KAI is thinking<span className="kai-dots" aria-hidden="true">…</span></span></div>}
      {!pending&&client?.state.messages.at(-1)?.finishReason==="length"&&<div className="kai-truncated"><span>KAI reached the reply limit.</span><Button variant="ghost" disabled={requestBusy||!model} onClick={()=>void send("Continue your previous answer from where it stopped. Do not repeat the parts already provided.")}>Continue</Button></div>}
    </div>
    <div className="kai-composer-dock" hidden={imagesOpen}>
      {pending && !busy && <div className="kai-pending"><span>Your message is saved. Retry to recover its reply.</span><Button variant="ghost" onClick={()=>{void client!.cancelChat().then(redraw).catch(e=>setError(e.message));}}>Cancel request</Button></div>}
      {attachments.length>0&&<div className="kai-chat-attachments">{attachments.map(item=><div key={item.id}>{item.reference&&<img src={`data:image/png;base64,${item.reference}`} alt="Reference image"/>}<span>{item.name}</span><Button disabled={requestBusy} onClick={()=>setAttachments(values=>values.filter(value=>value.id!==item.id))}>Remove</Button></div>)}</div>}
      {client?.state.pendingChatImage&&!busy&&<p className="hint">Your image request is saved. Send again to recover the result.</p>}
      <input ref={uploadInput} type="file" multiple hidden accept="image/png,image/jpeg,image/webp,.pdf,.docx,.txt,.md,.csv,.json,.log" aria-label="Upload KAI attachments" onChange={event=>{const files=Array.from(event.target.files??[]);event.target.value="";void attach(files);}}/>
      <form className="kai-compose" onSubmit={e=>{e.preventDefault();void send();}}>
        <label className="visually-hidden" htmlFor="kai-message">Message KAI</label>
        <textarea ref={input} id="kai-message" value={text} onChange={e=>{setText(e.target.value);if(client)client.state.draft=e.target.value;}} placeholder="Message KAI…" rows={1} maxLength={1000000} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();void send();}}}/>
        <div className="kai-compose-tools">
          <Button variant="ghost" disabled={requestBusy||preparing} busy={preparing} onClick={()=>uploadInput.current?.click()} aria-label="Upload files"><Icon name="plus"/></Button>
          <div className="kai-model-control"><label className="visually-hidden" htmlFor="kai-model">Model</label><select id="kai-model" value={model} onChange={e=>setChosen(e.target.value)} disabled={requestBusy||!!pending||!available.length}>{!available.length&&<option value="">{loading?"Loading models…":"Models unavailable"}</option>}{available.map(m=><option key={m.model} value={m.model}>{m.label||m.displayName||m.model}</option>)}</select></div>
          {client?.state.linkedToken && <details className="kai-options"><summary aria-label="Chat options"><Icon name="settings" size={18}/></summary><label><input type="checkbox" checked={linked} disabled={requestBusy||!!pending} onChange={e=>setLinked(e.target.checked)}/>Use my linked KAI account</label></details>}
          <Button onPointerDown={e=>keepComposerFocus(e,input.current)} className="kai-send" type="submit" variant="primary" busy={busy} disabled={requestBusy||preparing||!client||!model||(!text.trim()&&!pending&&!client.state.pendingChatImage)} aria-label={pending?"Retry saved message":"Send message"} title={pending?"Retry saved message":"Send message"}><Icon name={pending?"refresh":"sendUp"}/></Button>
        </div>
      </form>
    </div>
    {client&&<SavedChats client={client} onEditImage={editImage} open={savedOpen} onClose={()=>setSavedOpen(false)} onSelect={async id=>{await client.selectChat(id);setSavedOpen(false);redraw();}} redraw={redraw} onError={setError}/>}
  </section>;
}
