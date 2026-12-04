import {useEffect,useState} from "react";
import {useServices} from "../../api/services";
import {Icon} from "../../components/Icon";
import "./links.css";
export interface LinkMetadata {url:string;title:string;description:string;siteName:string;image?:string}
function httpUrl(value:unknown):string|undefined{try{if(typeof value!=="string"||value.length>2048)return;const u=new URL(value);if(!["http:","https:"].includes(u.protocol)||u.username||u.password)return;u.hash="";return u.href;}catch{return;}}
export function firstLink(text:string):string|undefined{return httpUrl(text.match(/https?:\/\/[^\s<>\]"']+/i)?.[0]?.replace(/[),.!?:;]+$/,""));}
export function linkMetadata(raw:unknown,text:string):LinkMetadata|undefined{
  try{const v=typeof raw==="string"?JSON.parse(raw):raw;if(!v||httpUrl(v.url)!==firstLink(text)||typeof v.title!=="string"||!v.title)return;
    return {url:httpUrl(v.url)!,title:v.title.slice(0,240),description:typeof v.description==="string"?v.description.slice(0,500):"",siteName:typeof v.siteName==="string"?v.siteName.slice(0,80):new URL(v.url).hostname,...(httpUrl(v.image)&&{image:httpUrl(v.image)})};
  }catch{return;}
}
export function useLinkPreview(text:string,hasMedia:boolean,initial?:LinkMetadata|null){
  const {resolved}=useServices(),url=firstLink(text),[dismissed,setDismissed]=useState<string|undefined>(initial===null?url:undefined),[value,setValue]=useState<LinkMetadata|undefined>(initial??undefined),[loading,setLoading]=useState(false);
  const restore=(saved:LinkMetadata|null|undefined,savedText=text)=>{setValue(saved??undefined);setDismissed(saved===null?firstLink(savedText):undefined);};
  const visible=!hasMedia&&url!==dismissed;
  useEffect(()=>{
    if(!visible||!url||!resolved.indexerUrl||value?.url===url){setLoading(false);return;}
    const abort=new AbortController();setLoading(true);
    const timer=setTimeout(()=>void fetch(`${resolved.indexerUrl}/v1/link-preview?${new URLSearchParams({url})}`,{signal:abort.signal,credentials:"omit",referrerPolicy:"no-referrer"})
      .then(async r=>r.ok?linkMetadata(await r.json(),text):undefined).then(v=>{if(!abort.signal.aborted)setValue(v);}).catch(()=>{}).finally(()=>{if(!abort.signal.aborted)setLoading(false);}),450);
    return()=>{clearTimeout(timer);abort.abort();};
  },[url,visible,resolved.indexerUrl,value?.url]);
  return {restore,stored:url&&url===dismissed?null:visible&&value?.url===url?value:undefined,preview:visible&&value?.url===url?value:undefined,loading:visible&&loading,dismiss:()=>setDismissed(url)};
}
export function LinkPreview({value,onClose}:{value:LinkMetadata;onClose?:()=>void}){
  const {resolved}=useServices(),[hidden,setHidden]=useState(false),[imageFailed,setImageFailed]=useState(false);
  useEffect(()=>{setHidden(false);setImageFailed(false);},[value.url,value.image]);
  if(hidden)return null;
  return <div className="social-link-preview" data-post-control>
    <a href={value.url} target="_blank" rel="noopener noreferrer">
      {value.image&&!imageFailed&&resolved.indexerUrl&&<img loading="lazy" src={`${resolved.indexerUrl}/v1/link-preview/image?${new URLSearchParams({url:value.image})}`} alt="" referrerPolicy="no-referrer" onError={()=>setImageFailed(true)}/>}
      <div><small>{value.siteName}</small><strong>{value.title}</strong>{value.description&&<p>{value.description}</p>}</div>
    </a><button type="button" className="icon-button" aria-label="Remove link preview" onClick={()=>{setHidden(true);onClose?.();}}><Icon name="close" size={16}/></button>
  </div>;
}
export function StoredLinkPreview({raw,text,hasMedia=false}:{raw:unknown;text:string;hasMedia?:boolean}){const value=hasMedia?undefined:linkMetadata(raw,text);return value?<LinkPreview value={value}/>:null;}
