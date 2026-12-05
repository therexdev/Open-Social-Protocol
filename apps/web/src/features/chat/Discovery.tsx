import { appPath } from "../../util/appPath";
import {useEffect,useRef,useState} from "react";
import {Icon} from "../../components/Icon";
import {ChatModal,type People} from "./ChatSettings";
import {ChatApiError,type ChatService,type RelayGroup} from "./service";
import type {ChatGroup} from "@osp/sdk";
import "./discovery.css";
interface Preview {id:string;name:string;description:string;picture?:string;members:number;approval:"automatic"|"manual";state:string}
export function DiscoverGroups({service,invite,onClose,onOpen}:{service:ChatService;invite?:string;onClose:()=>void;onOpen:(g:ChatGroup)=>void}){
  const [query,setQuery]=useState(""),[groups,setGroups]=useState<Preview[]>([]),[next,setNext]=useState<string>(),[loading,setLoading]=useState(true),[error,setError]=useState(""),[joining,setJoining]=useState<string>();
  const alive=useRef(true),request=useRef(0);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  async function load(after?:string){const serial=++request.current;setLoading(true);try{
    const result=invite?await service.api(`/invites/${encodeURIComponent(invite)}`):await service.api(`/discover?q=${encodeURIComponent(query)}${after?`&after=${encodeURIComponent(after)}`:""}`);
    if(!alive.current||serial!==request.current)return;setGroups(old=>after?[...old,...result.groups]:invite?[result.group]:result.groups);setNext(result.next);setError("");
  }catch(e){if(alive.current&&serial===request.current)setError((e as Error).message);}finally{if(alive.current&&serial===request.current)setLoading(false);}}
  useEffect(()=>{const id=setTimeout(()=>void load(),200);return()=>clearTimeout(id);},[query,invite,service]);
  // Follow admission progress while this dialog is open. Existing chats never wait.
  useEffect(()=>{const id=setInterval(()=>{if(!joining&&document.visibilityState!=="hidden")void load();},5000);return()=>clearInterval(id);},[query,invite,joining]);
  async function join(g:Preview){
    const existing=service.snapshot.groups.find(v=>v.id===g.id);if(existing){onOpen(existing);return;}
    setJoining(g.id);setError("");
    try{
      const result=await service.joinGroup(g.id,invite);
      if(alive.current)setGroups(old=>old.map(v=>v.id===g.id?{...v,state:result.state}:v));
      if(result.state==="joined"){await service.sync();const current=service.snapshot.groups.find(v=>v.id===g.id);if(current){onOpen(current);}}
    }catch(e){if(alive.current)setError(e instanceof ChatApiError&&e.code==="settings_saving"?"Another member is joining. Try again in a moment; current conversations stay live.":(e as Error).message);}finally{if(alive.current)setJoining(undefined);}
  }
  return <ChatModal title={invite?"You’re invited":"Discover groups"} onClose={onClose}><div className="chat-form">
    {!invite&&<label className="chat-search"><Icon name="search"/><input autoFocus aria-label="Search discoverable groups" placeholder="Find your people" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
    <p className="chat-muted">Find a conversation to be part of. Private messages and restricted channels never appear in search.</p>
    {groups.map(g=><article className="chat-discovery-card" key={g.id}><div className="chat-discovery-photo">{g.picture?<img src={g.picture} alt=""/>:<Icon name="people"/>}</div><div><h3>{g.name}</h3><small>{g.members} members · {g.approval==="manual"?"Approval required":"Open to join"}</small><p>{g.description}</p><button className="btn btn-primary" disabled={!!joining||["pending","joining"].includes(g.state)} onClick={()=>void join(g)}>{joining===g.id?"Joining…":g.state==="joined"?"Open chat":g.state==="pending"?"Request sent":g.state==="joining"?"Joining…":g.state==="waiting"?"Try joining again":g.approval==="automatic"?"Join group":"Request to join"}</button>{g.state==="joining"&&<small role="status">Getting your access ready. You can close this and keep chatting; the group will appear in Messages.</small>}</div></article>)}
    {!groups.length&&!loading&&!error&&<div className="chat-empty-small"><Icon name="people" size={32}/><h3>No groups found</h3><p>Try another name or ask someone for a join link.</p></div>}
    {loading&&!groups.length&&<p role="status">Finding groups…</p>}{next&&<button disabled={loading} className="btn btn-ghost" onClick={()=>void load(next)}>More groups</button>}
    {error&&<p role="alert" className="chat-error">{error}<button className="btn btn-ghost" onClick={()=>void load()}>Retry</button></p>}
  </div></ChatModal>;
}
export function GroupAdmissions({group,service,people,onClose}:{group:RelayGroup;service:ChatService;people:People;onClose:()=>void}){
  const [link,setLink]=useState(""),[requests,setRequests]=useState<{account:string;status:string;created:number}[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[copied,setCopied]=useState(false);
  const root=`/groups/${encodeURIComponent(group.id)}`;
  async function load(){const [i,r]=await Promise.all([service.api(`${root}/invite`),service.api(`${root}/requests`)]);setLink(i.token?`${location.origin}${appPath("chats")}?join=${encodeURIComponent(i.token)}`:"");setRequests(r.requests);}
  useEffect(()=>{let alive=true;const refresh=()=>{if(alive)void load().catch(e=>{if(alive)setError(e.message);});};refresh();const timer=setInterval(refresh,5000);return()=>{alive=false;clearInterval(timer);};},[group.id]);
  async function run(task:()=>Promise<unknown>){if(busy)return;setBusy(true);setError("");try{await task();await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <ChatModal title="Join links & requests" onClose={onClose}><div className="chat-form"><h3>Share your group</h3>{group.discovery?.links?<>
    {link&&<label>Join link<input readOnly value={link} onFocus={e=>e.currentTarget.select()}/></label>}
    <div className="chat-inline">{link&&<button className="btn btn-primary" onClick={()=>void run(async()=>{await navigator.clipboard.writeText(link);setCopied(true);})}>{copied?"Copied":"Copy link"}</button>}<button className="btn btn-ghost" disabled={busy||group.updating} onClick={()=>void run(async()=>{await service.api(`${root}/invite`,{});setCopied(false);})}>{link?"Replace link":"Create join link"}</button>{link&&<button className="btn btn-ghost" disabled={busy} onClick={()=>void run(()=>service.api(`${root}/invite`,undefined,"DELETE"))}>Revoke link</button>}</div><p className="chat-muted">Replacing or revoking a link stops the old link from being used for new joins.</p></>:<p className="chat-muted">Enable join links in Group settings → Access, then save.</p>}
    <h3>Join requests {requests.length?`(${requests.length})`:""}</h3>{!requests.length&&<p className="chat-muted">No requests waiting.</p>}{requests.map(r=><div className="chat-join-request" key={r.account}><div><strong>{people.name(r.account)}</strong><small>{new Date(r.created).toLocaleDateString()}</small></div>{r.status==="joining"?<span>Joining…</span>:<><button className="btn btn-primary" disabled={busy||group.updating} onClick={()=>void run(()=>service.approveJoin(group.id,r.account))}>Approve</button><button className="btn btn-ghost" disabled={busy||group.updating} onClick={()=>void run(()=>service.api(`${root}/requests/decline`,{account:r.account}))}>Decline</button></>}</div>)}
    {error&&<p role="alert" className="chat-error">{error}</p>}
  </div></ChatModal>;
}
