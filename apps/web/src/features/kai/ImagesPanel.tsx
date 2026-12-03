import { useState } from "react";
import { Button, Notice } from "../../components/ui";
import { useKai } from "./useKai";

export function ImagesPanel({linked,onClose}:{linked:boolean;onClose:()=>void}) {
  const {client,overview,refresh,redraw}=useKai();
  const [prompt,setPrompt]=useState(client?.state.pendingImage?.prompt||""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const model=overview?.imageModels?.find(m=>m.model==="akash-flux2-klein-4b"),pending=client?.state.pendingImage,image=client?.state.lastImage;
  async function generate(){
    if(!client||busy)return;setBusy(true);setError("");
    try{await client.generateImage(prompt,linked);redraw();void refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <div className="kai-image-overlay"><section className="kai-image-panel" role="dialog" aria-modal="true" aria-labelledby="kai-image-title">
    <header><h2 id="kai-image-title">Create an image</h2><Button variant="ghost" onClick={onClose} disabled={busy}>Close</Button></header>
    <p>FLUX.2 klein 4B · 1024 × 1024 · {model?.creditsPerImage||"17.5"} credits per image. Free credits first, then membership and purchased credits.</p>
    {error&&<Notice kind="error">{error}</Notice>}
    {image&&<figure><img src={image.dataUri} alt={image.prompt}/><figcaption>{image.prompt}</figcaption><a className="btn" href={image.dataUri} download={`kai-${image.id}.png`}>Save image</a></figure>}
    <form onSubmit={e=>{e.preventDefault();void generate();}}><label htmlFor="kai-image-prompt">Describe your image</label>
      <textarea id="kai-image-prompt" rows={4} maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)} disabled={busy||!!pending} autoFocus/>
      {!model?.available&&!pending&&<p>Image generation is currently unavailable. Refresh KAI to check again.</p>}
      <Button type="submit" variant="primary" busy={busy} disabled={!client||(!pending&&(!model?.available||!prompt.trim()))}>{pending?"Recover saved image":"Generate image"}</Button>
      {pending&&!busy&&<Button type="button" variant="ghost" onClick={()=>{if(confirm("Clear this saved request? Recover it first if the connection was interrupted. Starting another request can generate another billable image."))void client!.clearImageRequest().then(()=>{setPrompt("");redraw();}).catch(e=>setError(e.message));}}>New image request</Button>}
    </form>
  </section></div>;
}
