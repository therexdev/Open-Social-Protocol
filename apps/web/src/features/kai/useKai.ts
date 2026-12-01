import { useCallback, useEffect, useState } from "react";
import { useServices } from "../../api/services";
import { useSession } from "../session";
import { KaiClient, type KaiOverview } from "./client";

export function useKai() {
  const session=useSession(), {protocol}=useServices();
  const [client,setClient]=useState<KaiClient>(),[overview,setOverview]=useState<KaiOverview>(),[error,setError]=useState(""),[loading,setLoading]=useState(true),[version,setVersion]=useState(0);
  const redraw=useCallback(()=>setVersion(v=>v+1),[]);
  useEffect(()=>{
    let disposed=false, created:KaiClient|undefined;setClient(undefined);setOverview(undefined);setLoading(true);setError("");
    if(!session || !protocol){setLoading(false);return;}
    void KaiClient.create(session,protocol).then(async c=>{created=c;if(disposed){c.close();return;}setClient(c);try{const view=await c.overview();if(!disposed)setOverview(view);}catch(e){if(!disposed)setError((e as Error).message);}finally{if(!disposed)setLoading(false);}}).catch(e=>{if(!disposed){setError(e.message);setLoading(false);}});
    return()=>{disposed=true;created?.close();};
  },[session,protocol]);
  const refresh=useCallback(async()=>{if(!client)return;setError("");try{setOverview(await client.overview());redraw();}catch(e){setError((e as Error).message);}},[client,redraw]);
  return {client,overview,error,setError,loading,refresh,redraw,version};
}
