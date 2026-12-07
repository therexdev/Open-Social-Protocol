import { ImagesPanel } from "./ImagesPanel";
import type { KaiImageFile } from "./client";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Button } from "../../components/ui";
import type { KaiClient } from "./client";

export function SavedChats({client,open,onClose,onSelect,redraw,onError,onEditImage}:{onEditImage?:(image:KaiImageFile)=>void;client:KaiClient;open:boolean;onClose:()=>void;onSelect:(id:string)=>Promise<void>;redraw:()=>void;onError:(message:string)=>void}) {
  const [tab,setTab]=useState<"chats"|"images">("chats");
  const dialog=useRef<HTMLDialogElement>(null),title=useId();
  const [query,setQuery]=useState(""),[renaming,setRenaming]=useState(""),[name,setName]=useState(""),[deleting,setDeleting]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{
    const el=dialog.current;if(!el)return;
    if(open&&!el.open){if(el.showModal)el.showModal();else el.setAttribute("open","");}
    else if(!open&&el.open){if(el.close)el.close();else el.removeAttribute("open");}
    if(!open){setQuery("");setRenaming("");setDeleting("");}
  },[open]);
  async function action(fn:()=>Promise<void>){setBusy(true);try{await fn();redraw();}catch(e){onError((e as Error).message);}finally{setBusy(false);}}
  const chats=client.savedChats().filter(c=>client.chatTitle(c).toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  return <dialog ref={dialog} className="dialog kai-saved-dialog" aria-labelledby={title} onCancel={e=>{e.preventDefault();if(!busy)onClose();}} onClose={onClose}>
    <header><h2 id={title}>Saved</h2><Button variant="ghost" aria-label="Close saved chats" disabled={busy} onClick={onClose}><Icon name="close"/></Button></header>
    <div className="kai-image-tabs"><button type="button" aria-pressed={tab==="chats"} onClick={()=>setTab("chats")}>Chats</button><button type="button" aria-pressed={tab==="images"} onClick={()=>setTab("images")}>Images</button></div>
    {tab==="images"?<ImagesPanel linked={false} savedOnly onEdit={onEditImage}/>:<>
    <p className="kai-saved-note">Completed chats are encrypted on your device before syncing. Open the same Open Social account on another device to access them. Drafts and replies still being recovered stay on this device.</p>
    <div className="kai-sync-status" role="status"><span>{client.syncStatus==="synced"?"Chats synced":client.syncStatus==="syncing"?"Syncing chats…":client.syncStatus==="update-required"?"Saved on this device. Sync needs the KAI server update.":"Saved on this device · waiting to sync"}</span><Button variant="ghost" disabled={busy||client.syncStatus==="syncing"} onClick={()=>void action(()=>client.syncChats())}><Icon name="refresh" size={16}/>Sync</Button></div>
    {client.syncError&&<p className="kai-saved-note">{client.syncError}</p>}
    <label className="visually-hidden" htmlFor={`${title}-search`}>Search saved chats</label><input id={`${title}-search`} type="search" placeholder="Search saved chats" value={query} onChange={e=>setQuery(e.target.value)}/>
    <ul className="kai-saved-list">{chats.map(chat=><li key={chat.id}>
      {renaming===chat.id?<form className="kai-chat-rename" onSubmit={e=>{e.preventDefault();void action(async()=>{await client.renameChat(chat.id,name);setRenaming("");});}}>
        <label className="visually-hidden" htmlFor={`${title}-rename`}>Chat name</label><input id={`${title}-rename`} value={name} maxLength={80} onChange={e=>setName(e.target.value)} autoFocus/>
        <Button type="submit" disabled={busy}>Save</Button><Button variant="ghost" disabled={busy} onClick={()=>setRenaming("")}>Cancel</Button>
      </form>:<><button className="kai-saved-open" disabled={busy} aria-current={chat.id===client.state.activeChatId?"true":undefined} onClick={()=>void action(()=>onSelect(chat.id))}>
        <span>{client.chatTitle(chat)}</span><small>{new Date(chat.updatedAt).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"})}{chat.pendingChat?" · Reply to recover":""}</small>
      </button><div className="kai-saved-actions"><Button variant="ghost" disabled={busy} aria-label={`Rename ${client.chatTitle(chat)}`} onClick={()=>{setRenaming(chat.id);setName(client.chatTitle(chat));setDeleting("");}}><Icon name="edit" size={16}/></Button><Button variant="ghost" disabled={busy||!!chat.pendingChat} aria-label={`Delete ${client.chatTitle(chat)}`} onClick={()=>{setDeleting(chat.id);setRenaming("");}}>Delete</Button></div></>}
      {deleting===chat.id&&<div className="kai-chat-delete"><span>Delete this saved chat? It will also be removed from other devices when they sync.</span><Button variant="danger" disabled={busy} onClick={()=>void action(async()=>{await client.deleteChat(chat.id);setDeleting("");})}>Delete chat</Button><Button variant="ghost" disabled={busy} onClick={()=>setDeleting("")}>Keep chat</Button></div>}
    </li>)}</ul>
    {!chats.length&&<p className="empty">{query?"No matching chats.":"Your conversations will appear here after your first message."}</p>}
    </>}
  </dialog>;
}
