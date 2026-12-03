import { copyText } from "../../../web/src/util/clipboard";
import { PostMarkdown } from "../../../web/src/components/PostMarkdown";
import { POST_TEXT_MAX_CHARACTERS } from "@osp/sdk";
import { FEED_ORIGINS } from "../shared/hosts";
import { Icon } from "../../../web/src/components/Icon";
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import type { PollView } from "@osp/sdk";
import type { FeedItem, FeedPage } from "../shared/protocol";
import { PostText } from "../../../web/src/features/feed/PostText";
import { AppreciationHeart, AppreciationBurst, type AppreciationCelebration } from "../../../web/src/features/feed/AppreciationBurst";
import { OsatEarned } from "../../../web/src/features/tipping/OsatEarned";
import { audienceName, formatTime, safeHttpUrl, shortAddress } from "../shared/format";
import { rpc } from "../shared/rpc";
import { CardMedia } from "./Media";
import { Avatar } from "./Avatar";

const SITE = "https://opensocial.online";
type View = { enabled: boolean; item?: FeedItem };
// Facebook cannot synthesize an event inside this extension origin. No postMessage
// listener accepts actions; keyboard activation still produces trusted clicks.
const gesture = (event: SyntheticEvent) => event.isTrusted && navigator.userActivation?.isActive !== false;
const attemptId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');

export function PostCard({ item, rootId = item.postId, compact = false, depth = 0 }: { item: FeedItem; rootId?: string; compact?: boolean; depth?: number }) {
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const working=useRef(false);
  const [shareOpen,setShareOpen]=useState(false);
  const shareDialog=useRef<HTMLDialogElement>(null);
  const [reaction,setReaction]=useState<number>();
  const [celebration,setCelebration]=useState<AppreciationCelebration>();
  const sequence=useRef(0),finishCelebration=useCallback(()=>setCelebration(undefined),[]);
  const [poll,setPoll]=useState<PollView|undefined>(item.pollView),[selected,setSelected]=useState<number>();
  const [comments,setComments]=useState(false),[replying,setReplying]=useState(false),[replies,setReplies]=useState<FeedItem[]>([]);
  const [cursor,setCursor]=useState<string|null>(),[loadingReplies,setLoadingReplies]=useState(false),[text,setText]=useState('');
  const [added,setAdded]=useState(0),[clock,setClock]=useState(Date.now());
  const initialReplyCount=useRef(item.replyCount);
  const draft=useRef<{id:string;text:string}|undefined>(undefined);
  const name=item.authorName?.trim()||shortAddress(item.author), readable=['plain','decrypted'].includes(item.status);
  // Cross-posts also carry the source link in text for older clients. Render it once, as
  // the clickable source below this card, without repeating it in the text preview.
  const externalRef=safeHttpUrl(item.externalRef), displayText=externalRef&&item.text?.endsWith(`\n\n${externalRef}`)?item.text.slice(0,-externalRef.length).trimEnd():item.text;
  const target={postId:rootId,targetId:item.postId}, action={...target,version:item.contentHash,userGesture:true};
  const indexedReaction=item.viewerReaction===1||item.liked?1:0,selectedReaction=reaction??indexedReaction;
  const reactionCount=Math.max(0,(item.hearts??item.reactions)+(reaction===undefined?0:Number(!!reaction)-indexedReaction));
  const currentPoll=poll?.value??item.poll, answer=selected??poll?.ballot?.option;
  const closed=!!currentPoll&&Math.max(clock,Number(poll?.now??0))>=Number(currentPoll.definition.closes_at);
  useEffect(()=>{setPoll(item.pollView);},[item.pollView]);
  useEffect(()=>{if(!currentPoll)return;const timer=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(timer);},[!!currentPoll]);
  useEffect(()=>{
    const dialog=shareDialog.current;
    if(!shareOpen||!dialog)return;
    const previous=document.activeElement as HTMLElement|null;
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
    return()=>{dialog.close?.();previous?.focus?.({preventScroll:true});};
  },[shareOpen]);
  const perform=async(task:()=>Promise<void>)=>{
    if(working.current)return;working.current=true;setBusy(true);setError('');setMessage('');
    try{await task();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{working.current=false;setBusy(false);}
  };
  const loadReplies=async(more=false)=>{
    if(loadingReplies)return;setLoadingReplies(true);setError('');
    try{const page=await rpc<FeedPage>('embed.replies',{...target,...(more&&cursor?{cursor}:{})});setReplies(old=>{const all=more?[...old,...page.items]:page.items;return [...new Map(all.map(p=>[p.postId,p])).values()];});setCursor(page.nextCursor);}
    catch(e){setError((e as Error).message);}finally{setLoadingReplies(false);}
  };
  const submitReply=(event:SyntheticEvent)=>{
    event.preventDefault();if(!gesture(event)||!text.trim())return;
    const body=text.trim();if(!draft.current||draft.current.text!==body)draft.current={id:attemptId(),text:body};
    const id=draft.current.id;
    void perform(async()=>{
      await rpc('embed.comment',{...action,text:body,attemptId:id});
      setText('');draft.current=undefined;setAdded(n=>n+1);setMessage('Comment confirmed. It may take a moment to appear.');setComments(true);setReplying(false);await loadReplies();
    });
  };
  return <article className={`social-card${compact?' comment-card':''}`} aria-label={`Post by ${name}`}>
    <header className="card-header">
      <a className="card-avatar" href={`${SITE}/u/${encodeURIComponent(item.author)}`} target="_blank" rel="noopener noreferrer" aria-label={`${name}'s profile`}><Avatar name={name} postId={rootId} targetId={item.postId} hash={item.authorAvatarHash}/></a>
      <div className="card-heading"><a className="card-author" href={`${SITE}/u/${encodeURIComponent(item.author)}`} target="_blank" rel="noopener noreferrer">{name}</a>
        <div className="card-meta"><a href={`${SITE}/post/${encodeURIComponent(item.postId)}`} target="_blank" rel="noopener noreferrer"><time dateTime={new Date(Number(item.createdAt)).toISOString()} title={new Date(Number(item.createdAt)).toLocaleString()}>{formatTime(item.createdAt)}</time></a>{item.versionNumber>1&&' · edited'}<span aria-hidden="true"> · </span><span title={audienceName(item.audience)}><Icon name={item.audience===0?'globe':'lock'} size={12}/></span><span>{audienceName(item.audience)}</span></div>
      </div>
      <a className="card-source" href={`${SITE}/post/${encodeURIComponent(item.postId)}`} target="_blank" rel="noopener noreferrer" title="View original on OpenSocial"><span className="source-dot"/>OpenSocial <span aria-hidden="true">↗</span></a>
    </header>
    {item.labels.length>0&&<div className="card-labels">{item.labels.map(l=><span key={`${l.communityId}-${l.label}`} title={l.reason}>{l.label}</span>)}</div>}
    {readable?<>
      {displayText&&<div className="card-copy"><PostText text={currentPoll?.definition.question??displayText} linkBase={SITE}/></div>}
      {currentPoll&&<section className="card-poll" aria-label="Poll">
        {!item.text&&<PostMarkdown text={currentPoll.definition.question} linkBase={SITE}/>}
        <fieldset disabled={busy||closed||!item.viewer||!poll?.value}><legend>Choose an answer</legend>
          {currentPoll.definition.options.map((option,i)=>{const count=currentPoll.counts[i]??0, percent=currentPoll.participants?Math.round(count*100/currentPoll.participants):0;return <label className="poll-option" key={i}>
            <span className="poll-progress" style={{width:`${percent}%`}}/><input type="radio" name={`poll-${item.postId}`} checked={answer===i} onChange={()=>setSelected(i)}/><span><PostMarkdown text={option} inline linkBase={SITE}/></span><strong>{percent}%</strong>
          </label>;})}
        </fieldset>
        <div className="poll-bottom"><span>{closed?'Closed':'Closes'} {new Date(Number(currentPoll.definition.closes_at)).toLocaleString()}</span>
          {!closed&&<button className="primary" disabled={busy||answer===undefined||answer===poll?.ballot?.option||!item.viewer||!poll?.value} onClick={e=>{if(!gesture(e))return;void perform(async()=>{const result=await rpc<{pollView:PollView}>('embed.poll',{...action,option:answer});setPoll(result.pollView);setSelected(undefined);setMessage('Answer recorded.');});}}>{poll?.ballot?'Change answer':'Submit answer'}</button>}
        </div>
      </section>}
      {!!item.media?.length&&<div className="card-attachments">{item.media.map((media,i)=><CardMedia key={`${i}:${media.contentHash}:${media.locations?.[0]}`} postId={rootId} targetId={item.postId} index={i} media={media}/>)}</div>}
      {item.quotePostId && <a className="card-link card-quote" href={`${SITE}/post/${encodeURIComponent(item.quotePostId)}`} target="_blank" rel="noopener noreferrer"><Icon name="share" size={16}/>View shared post on Open Social</a>}
      {safeHttpUrl(item.externalRef)&&<a className="card-link" href={item.externalRef} target="_blank" rel="noopener noreferrer">{item.externalRef}</a>}
    </>:<p className="card-state">{item.message||({tombstone:'This post was deleted by its author.',hidden:'The author hid this post.',unavailable:'This post is unavailable.'} as Record<string,string>)[item.status]||'Unlock Open Social to read this post.'}</p>}
    {item.promoted&&<p className="card-hint paid-label">Promoted · paid for by the author</p>}
    {readable&&<>
      <div className="card-actions">
        <button disabled={busy||!item.viewer||!item.contentHash} className={`appreciation-control${selectedReaction?' reaction-selected':''}`} aria-label={selectedReaction?'Remove appreciation':'Appreciate'} title={item.viewer?(selectedReaction?'Remove appreciation':'Appreciate'):'Unlock Browser connections to appreciate'} aria-pressed={!!selectedReaction} onClick={event=>{
          if(!gesture(event))return;
          const previous=selectedReaction,remove=!!selectedReaction;
          void perform(async()=>{setReaction(remove?0:1);if(!remove)setCelebration({sequence:++sequence.current});else setCelebration(undefined);
            try{const result=await rpc<{reaction:number}>('embed.react',{...action,reaction:1,remove});setReaction(result.reaction);}
            catch(error){setReaction(previous);setCelebration(undefined);throw error;}
          });
        }}><AppreciationHeart className="appreciation-icon"/><span>{reactionCount||''}</span></button>
        <button disabled={busy||depth>=8} aria-label={compact?'Reply':'Comment'} title={compact?'Reply':'Comment'} onClick={()=>{setReplying(!replying);setComments(true);if(!comments)void loadReplies();}}><Icon name="message" size={19}/><span>{Math.max(item.replyCount,initialReplyCount.current+added)||''}</span></button>
        <div className="card-share"><button aria-label="Share post" title="Share" aria-expanded={shareOpen} onClick={()=>setShareOpen(!shareOpen)}><Icon name="share" size={19}/></button>
          {shareOpen && <dialog ref={shareDialog} className="card-share-menu" aria-label="Share this post" onCancel={event=>{event.preventDefault();setShareOpen(false);}} onClick={event=>{if(event.target===event.currentTarget){const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)setShareOpen(false);}}}>
            <header className="card-share-heading"><strong>Share this post</strong><button type="button" className="card-share-close" aria-label="Close share options" onClick={()=>setShareOpen(false)}><Icon name="close" size={18}/></button></header>
            {item.audience===0 && !item.collectionId && <button onClick={e=>{if(!gesture(e))return;setShareOpen(false);void rpc('embed.share',action).catch(cause=>setError(cause.message));}}><Icon name="share" size={16}/>Share to Open Social</button>}
            <button onClick={e=>{if(!gesture(e))return;void copyText(`${SITE}/post/${encodeURIComponent(item.postId)}`).then(()=>{setMessage('Link copied');setShareOpen(false);},()=>setError('Could not copy. Open the post and copy its address.'));}}><Icon name="link" size={16}/>Copy Link</button>
          </dialog>}
        </div>
        <OsatEarned amount={item.appreciationEarned} postId={item.postId}/>
      </div>
    </>}
    {celebration&&<AppreciationBurst celebration={celebration} onDone={finishCelebration}/>}
    {busy&&<p className="card-status" role="status"><span className="spinner"/>Confirming on the network…</p>}
    {message&&<p className="card-status" role="status">{message}</p>}{error&&<p className="card-error" role="alert">{error}</p>}
    {replying&&<form className="comment-form" onSubmit={submitReply}><label className="sr-only" htmlFor={`reply-${item.postId}`}>Write a comment</label><textarea id={`reply-${item.postId}`} placeholder={compact?'Write a reply…':'Write a comment…'} value={text} spellCheck maxLength={POST_TEXT_MAX_CHARACTERS} disabled={busy} onChange={e=>setText(e.target.value)}/>
      <div className="comment-form-bottom"><span>{item.audience===0?'Public comment':'Encrypted for this thread’s readers'}</span><button className="primary" type="submit" disabled={busy||!text.trim()}>{busy?'Posting…':compact?'Post reply':'Post comment'}</button></div></form>}
    {comments&&<section className="card-comments" aria-label="Comments">
      {replies.map(reply=><PostCard key={`${reply.postId}:${reply.contentHash}:${reply.status}:${reply.viewer}`} item={reply} rootId={rootId} compact depth={depth+1}/>)}
      {loadingReplies?<p className="card-hint" role="status"><span className="spinner"/>Loading comments…</p>:<div className="comments-controls">{!replies.length&&<span className="card-hint">{added?'Your comment is confirming in the feed.':'No comments yet.'}</span>}<button className="text-button" onClick={()=>void loadReplies(!!cursor)}>{cursor?'Load more comments':'Refresh comments'}</button></div>}
    </section>}
  </article>;
}

export function EmbeddedPost() {
  const [view,setView]=useState<View>(),[error,setError]=useState<string>();
  useEffect(()=>{
    let alive=true,busy=false,generation=0,onscreen=true;
    const postId=new URLSearchParams(location.hash.slice(1)).get('post')||'';
    const load=async()=>{
      if(busy||!onscreen||document.visibilityState==='hidden')return;busy=true;const request=generation;
      try{const result=await rpc<View>('embed.post',{postId});if(alive&&request===generation){setView(result);setError(undefined);}}
      catch{if(alive&&request===generation){setView(undefined);setError('Could not load this post. Retrying…');}}
      finally{busy=false;if(alive&&request!==generation)void load();}
    };
    const changed=(changes:Record<string,unknown>,area:string)=>{
      if(area==='session'&&'osp.session' in changes){
        const change=changes['osp.session'] as {oldValue?:Record<string,unknown>;newValue?:Record<string,unknown>};
        const a=change.oldValue,b=change.newValue;
        if(a&&b&&['account','unlockedAt','deviceAddress','keyVersion','encryptionSecret'].every(key=>a[key]===b[key]))return;
        generation++;setView(undefined);void load();
      }else if(area==='local'&&('osp.settings' in changes||'osp.vault' in changes)){generation++;setView(undefined);void load();}
    };
    chrome.storage.onChanged.addListener(changed);
    const visibility=typeof IntersectionObserver==='function'?new IntersectionObserver(([entry])=>{onscreen=entry?.isIntersecting??true;if(onscreen)void load();}):undefined;
    visibility?.observe(document.getElementById('root')!);
    const timer=setInterval(()=>void load(),30000),visible=()=>void load();
    document.addEventListener('visibilitychange',visible);void load();
    return()=>{alive=false;clearInterval(timer);visibility?.disconnect();chrome.storage.onChanged.removeListener(changed);document.removeEventListener('visibilitychange',visible);};
  },[]);
  useEffect(()=>{
    const host=new URLSearchParams(location.hash.slice(1)).get('host')||(document.referrer?new URL(document.referrer).origin:'');
    if(!FEED_ORIGINS.includes(host))return;
    const resize=()=>parent.postMessage({type:'osp.card.height',height:document.getElementById('root')!.getBoundingClientRect().height},host);
    const observer=new ResizeObserver(resize);observer.observe(document.getElementById('root')!);resize();return()=>observer.disconnect();
  },[]);
  if(error)return <article className="social-card"><p className="card-state">{error}</p></article>;
  if(!view)return <article className="social-card"><p className="card-state"><span className="spinner"/>Opening Open Social post…</p></article>;
  if(!view.enabled)return <article className="social-card"><p className="card-state">Open Social feed is disabled.</p></article>;
  return view.item?<PostCard key={`${view.item.postId}:${view.item.contentHash}:${view.item.status}:${view.item.viewer}`} item={view.item}/>:<article className="social-card"><p className="card-state">This post is no longer available.</p></article>;
}
