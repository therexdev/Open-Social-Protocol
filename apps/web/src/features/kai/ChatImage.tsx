import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Notice } from "../../components/ui";
import { imagePostFile } from "./ImagesPanel";
import { stageUploads } from "../composer/uploadSelection";
import type { KaiClient, KaiImageFile } from "./client";
export function ChatImage({client,id,onEdit}:{client:KaiClient;id:string;onEdit:(image:KaiImageFile)=>void}){
 const [image,setImage]=useState<KaiImageFile>(),[error,setError]=useState(""),[open,setOpen]=useState(false),dialog=useRef<HTMLDialogElement>(null),navigate=useNavigate();
 useEffect(()=>{let alive=true;const latest=client.state.lastImage;if(latest?.id===id)setImage({...latest,model:"akash-flux2-klein-4b",createdAt:Date.now()});else void client.readImage(id).then(value=>{if(alive)setImage(value);}).catch(cause=>{if(alive)setError(cause.message);});return()=>{alive=false;};},[client,id]);
 useEffect(()=>{if(open)dialog.current?.showModal?.();else dialog.current?.close?.();},[open]);
 return <>{image?<button className="kai-chat-image" type="button" aria-label="Open generated image" onClick={()=>setOpen(true)}><img src={image.dataUri} alt={image.prompt}/></button>:error?<Notice>{error}</Notice>:<p role="status">Opening image…</p>}
  <dialog ref={dialog} className="dialog kai-image-detail" aria-label="Generated image" onCancel={event=>{event.preventDefault();setOpen(false);}}>{image&&<><header><strong>Generated image</strong><Button onClick={()=>setOpen(false)}>Close</Button></header><img src={image.dataUri} alt={image.prompt}/><p>{image.prompt}</p><div className="kai-image-actions"><Button onClick={()=>{onEdit(image);setOpen(false);}}>Edit with AI</Button><Button onClick={()=>{const upload=stageUploads([imagePostFile(image)]);setOpen(false);navigate(`/compose?upload=${encodeURIComponent(upload)}`);}}>Share to post</Button><a className="btn" href={image.dataUri} download={`kai-${id}.png`}>Download</a></div></>}</dialog>
 </>;
}
