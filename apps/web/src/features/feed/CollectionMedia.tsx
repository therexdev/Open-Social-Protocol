import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import type { PostView } from "../../api/indexer";
import type { OpenedContent } from "../../api/decrypt";
import { useServices } from "../../api/services";
import { useVault } from "../../vault/context";
import { Button, Notice } from "../../components/ui";
import { MediaPhoto } from "../../components/MediaPhoto";
import { Icon } from "../../components/Icon";
import { toBase64url, bytesOf } from "../../util/bytes";
import { PostMarkdown } from "../../components/PostMarkdown";
import { usePostContent } from "./usePostContent";
import { PostCard } from "./PostCard";
import { usePagedPosts } from "./FeedPage";
import { PrivateReply } from "../post/PrivateReply";
import { useCanAct } from "../session";
import { posterReference } from "../media/posterReference";
import { splitMediaText, withoutMediaMarkers } from "../composer/mediaPlacement";
import "./collection-media.css";

const hexId = (id: string) => Array.from(bytesOf(id),byte => byte.toString(16).padStart(2,"0")).join("");
function CollectionTile({ post, number, remaining, inline, open }: { post?: PostView; number: number; remaining?: number; inline?: boolean; open: () => void }) {
  // Each item uses its own key and permissions. A locked item never falls back
  // to a parent preview or caption.
  const placeholder = {postId:"",author:"",versionNumber:0,contentHash:"",state:0} as PostView;
  const content = usePostContent(post ?? placeholder,undefined,!!post);
  const readable = content && "content" in content;
  const item = readable ? content.content.media[0] : undefined;
  const poster = item ? posterReference(item) : undefined;
  const preview = item?.mime.startsWith("image/") ? item : undefined;
  return <figure className={inline ? "collection-inline-item" : "collection-tile"}>
    <div role="button" tabIndex={0} className="collection-tile-open" aria-label={`Open media ${number}${remaining ? ` and ${remaining} remaining` : ""}`} onClick={event => { event.stopPropagation(); open(); }} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); open(); } }}>
      <div className="collection-tile-visual" aria-hidden="true">
        {preview ? <MediaPhoto location={preview.locations[0]!} hash={toBase64url(preview.content_hash)} mime={preview.mime} size={Number(preview.size)} thumbnail={poster} preview={!inline} alt="" encryption={preview.mediaKey ? {key:toBase64url(preview.mediaKey),nonce:toBase64url(preview.nonce)} : undefined}/>
          : poster && readable ? <MediaPhoto location={poster.url} hash={poster.contentHash} mime={poster.mime} alt="" encryption={poster.encryption}/>
          : <Icon name={content && !readable ? "lock" : item?.mime.startsWith("video/") ? "camera" : "photo"} size={30}/>}
        {item?.mime.startsWith("video/") && <span className="collection-play"><Icon name="play"/></span>}
      </div>
      {remaining ? <span className="collection-count">+{remaining}</span> : null}
      {content && !readable && <span className="collection-locked">Private media</span>}
    </div>
    {inline && readable && content.content.text && <figcaption><PostMarkdown text={content.content.text}/><button type="button" className="btn btn-ghost" onClick={open}>Comments and appreciation</button></figcaption>}
  </figure>;
}
function ItemConversation({ post }: { post: PostView }) {
  const { indexer } = useServices(), viewer = useVault(s => s.session?.identity.account), can = useCanAct();
  const [replying,setReplying] = useState(false);
  const content = usePostContent(post), readable = !!content && "content" in content;
  const replies = usePagedPosts(cursor => indexer.replies(post.postId,{viewer,cursor,limit:10}),[indexer,viewer,post.postId],{indexer});
  return <>{viewer===post.author&&<Link className="btn" to={`/post/${post.postId}?edit=1`}>Edit caption</Link>}<PostCard post={post} expanded onChanged={() => void replies.refresh(true)}/>
    {readable && <section className="collection-item-comments" aria-label="Comments on this media"><h3>Comments on this media</h3>
      {replies.items.map(reply => <PostCard key={reply.postId} post={reply}/>)}
      {replies.hasMore && <Button onClick={() => void replies.more()}>More comments</Button>}
      {can.ok && (replying ? <PrivateReply post={post} onCancel={() => setReplying(false)} onSubmitted={() => {setReplying(false);void replies.refresh(true);}}/> : <Button onClick={() => setReplying(true)}>Comment on this media</Button>)}
    </section>}</>;
}
function CollectionViewer({ ids, posts, initial, close }: { ids:string[];posts:Map<string,PostView>;initial:number;close:()=>void }) {
  const [index,setIndex] = useState(initial), dialog = useRef<HTMLDialogElement>(null), start = useRef<{x:number;y:number} | undefined>(undefined);
  useEffect(() => {const el=dialog.current,previous=document.activeElement as HTMLElement | null;el?.showModal?.();return()=>{el?.close?.();previous?.focus?.();};},[]);
  const move = (delta:number) => setIndex(current => Math.max(0,Math.min(ids.length-1,current+delta)));
  return createPortal(<dialog className="dialog collection-viewer" ref={dialog} aria-label="Collection media" onClick={event=>event.stopPropagation()} onPointerDown={event=>event.stopPropagation()} onPointerUp={event=>event.stopPropagation()} onContextMenu={event=>event.stopPropagation()} onCancel={event=>{event.preventDefault();close();}} onKeyDown={event=>{
    if ((event.target as HTMLElement).closest("input,textarea,[contenteditable=true]")) return;
    if(event.key==="ArrowLeft"){event.preventDefault();move(-1);}if(event.key==="ArrowRight"){event.preventDefault();move(1);}
  }}>
    <header className="row row-between"><div className="row"><Button disabled={!index} aria-label="Previous media" onClick={()=>move(-1)}>←</Button><span role="status">{index+1} / {ids.length}</span><Button disabled={index===ids.length-1} aria-label="Next media" onClick={()=>move(1)}>→</Button></div><Button onClick={close} aria-label="Close media">Close</Button></header>
    <div className="collection-viewer-content" onPointerDown={event=>{if(!(event.target as HTMLElement).closest("button,input,textarea,video,audio,[contenteditable=true]"))start.current={x:event.clientX,y:event.clientY};}} onPointerUp={event=>{const point=start.current;start.current=undefined;if(point&&Math.abs(event.clientX-point.x)>70&&Math.abs(event.clientX-point.x)>Math.abs(event.clientY-point.y)*1.5)move(event.clientX<point.x?1:-1);}}>
      {posts.get(ids[index]!) ? <ItemConversation key={ids[index]} post={posts.get(ids[index]!)!}/> : <Notice>Opening media…</Notice>}
    </div>
  </dialog>,document.body);
}
export function CollectionMedia({ post, content, expanded = false }: { post:PostView;content:OpenedContent;expanded?:boolean }) {
  const { indexer }=useServices(), viewer=useVault(s=>s.session?.identity.account);
  const [show,setShow]=useState(expanded), [active,setActive]=useState<number>(), [loaded,setLoaded]=useState<{scope:string;posts:Map<string,PostView>}>(), [error,setError]=useState(false);
  const ids=post.mediaItems ?? [], scope=`${post.postId}:${post.contentHash}:${viewer ?? "public"}`;
  const posts=loaded?.scope===scope?loaded.posts:new Map<string,PostView>();
  const idsKey=ids.join(",");
  useEffect(()=>{
    let alive=true;const result=new Map<string,PostView>();setError(false);
    // Only preview cards up front. A viewer/article requests the remainder with
    // six bounded workers; it never downloads all 50 originals into the feed.
    const selected=show||active!==undefined?ids:ids.slice(0,4);let next=0;
    const worker=async()=>{for(;;){const id=selected[next++];if(!id||!alive)return;try{const item=await indexer.post(id,viewer);if(item?.mediaParent===post.postId&&item.author===post.author){result.set(id,item);if(alive)setLoaded({scope,posts:new Map(result)});}}catch{if(alive)setError(true);}}};
    void Promise.all(Array.from({length:Math.min(6,selected.length)},worker));
    return()=>{alive=false;};
  },[indexer,scope,idsKey,show,active!==undefined]);
  const open=(index:number)=>setActive(index), clean=withoutMediaMarkers(content.text), used=new Set<string>();
  return <div className="post-body collection-body">
    {show ? splitMediaText(content.text).map((block,index)=>{
      if("text"in block)return <PostMarkdown key={index} text={block.text}/>;
      const at=ids.findIndex(id=>hexId(id)===block.mediaId);if(at<0||used.has(ids[at]!))return null;used.add(ids[at]!);
      return <CollectionTile key={ids[at]} post={posts.get(ids[at]!)} number={at+1} inline open={()=>open(at)}/>;
    }):<PostMarkdown text={clean} preview={{limit:600,onExpand:()=>setShow(true)}}/>}
    {!show && <div className={`collection-grid collection-grid-${Math.min(ids.length,4)}`}>
      {ids.slice(0,ids.length>4?4:ids.length).map((id,index)=><CollectionTile key={id} post={posts.get(id)} number={index+1} remaining={index===3&&ids.length>3?ids.length-3:undefined} open={()=>open(index)}/>)}</div>}
    {show && <div className="collection-article-media">{ids.map((id,index)=>used.has(id)?null:<CollectionTile key={id} post={posts.get(id)} number={index+1} inline open={()=>open(index)}/>)}</div>}
    {!show && <Link className="collection-open-link" to={`/post/${post.postId}`}>Open post · {ids.length} media</Link>}
    {error&&<p className="hint">Some media is waiting to load. Open the post to retry.</p>}
    {active!==undefined&&<CollectionViewer ids={ids} posts={posts} initial={active} close={()=>setActive(undefined)}/>}
  </div>;
}
