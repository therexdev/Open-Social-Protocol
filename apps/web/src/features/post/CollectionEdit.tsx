import {useEffect,useState} from "react";
import {useServices} from "../../api/services";
import {useVault} from "../../vault/context";
import {openPost} from "../../api/decrypt";
import {chainKeyVerifier} from "../../api/keyProvenance";
import {bytesOf,toBase64url,toHex} from "../../util/bytes";
import {Notice,Button} from "../../components/ui";
import {ComposerForm,type ComposerFormProps} from "../composer/ComposerForm";
import type {MediaAttachment} from "../composer/publish";
import type {PostView} from "../../api/indexer";
import {posterReference} from "../media/posterReference";
/** Editing a collection keeps the same child ids and engagement. Only changed
 * captions/audiences publish new child versions; paragraph edits do not reset them. */
export function CollectionEdit({post,editor}:{post:PostView;editor:ComposerFormProps}){
 const {indexer,protocol,resolved}=useServices(),session=useVault(state=>state.session);
 const [loaded,setLoaded]=useState<{scope:string;media:MediaAttachment[]}>(),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 const scope=`${post.postId}:${post.contentHash}:${session?.identity.account}`;
 useEffect(()=>{
  let alive=true;setError("");if(!protocol||!session)return;
  const run=async()=>{
   const media:MediaAttachment[]=[],context={chainId:resolved.chainId ?? protocol.chainId,chain:protocol,keys:session.keys,me:session.identity,keySource:indexer,verify:chainKeyVerifier(protocol)};
   for(const id of post.mediaItems ?? []){
    const child=await indexer.post(id,session.identity.account);if(!child||child.mediaParent!==post.postId||child.author!==post.author)throw Error("A collection item could not be verified.");
    const opened=await openPost(child,context);if(!("content"in opened))throw Error("Open every item with this account before editing the collection.");
    const item=opened.content.media[0];if(!item?.locations[0])throw Error("An attachment is unavailable.");
    const follow=child.mediaFollowParent!==false;
    media.push({id:toHex(bytesOf(id)),caption:opened.content.text,audience:child.audience,selectedAccounts:opened.content.share_with ?? [],followParent:follow,
     child:{postId:id,previousVersion:child.contentHash,versionNumber:child.versionNumber+1,audience:child.audience,caption:opened.content.text,selectedAccounts:opened.content.share_with ?? [],followParent:follow,mediaKind:child.mediaKind ?? 1,mediaHash:toBase64url(item.content_hash),altText:item.alt_text},
     url:item.locations[0],mime:item.mime,size:Number(item.size),contentHash:item.content_hash,altText:item.alt_text,videoPoster:posterReference(item),
     ...(item.mediaKey&&{encryption:{key:toBase64url(item.mediaKey),nonce:toBase64url(item.nonce)}})});
   }
   if(alive)setLoaded({scope,media});
  };void run().catch(cause=>{if(alive)setError(cause.message);});return()=>{alive=false;};
 },[indexer,protocol,session,scope,retry]);
 if(error)return <Notice kind="error">{error}<Button onClick={()=>setRetry(value=>value+1)}>Retry</Button></Notice>;
 if(loaded?.scope!==scope)return <p role="status">Opening collection media for editing…</p>;
 return <ComposerForm {...editor} edit={{...editor.edit!,media:loaded.media}} audienceLocked={false}/>;
}
