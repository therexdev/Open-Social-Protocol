import {useEffect,useState,useCallback} from "react";
import {useSession} from "../session";
import {useServices} from "../../api/services";
import {MemberClient,type MemberOverview} from "./client";
export function useMembers(){
 const session=useSession(),{protocol}=useServices(),[client,setClient]=useState<MemberClient>(),[overview,setOverview]=useState<MemberOverview>(),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 useEffect(()=>{let disposed=false,owned:MemberClient|undefined;setClient(undefined);setOverview(undefined);setError("");setLoading(true);
  if(!session||!protocol){setLoading(false);return;}
  void MemberClient.create(session,protocol).then(async value=>{owned=value;if(disposed){value.close();return;}setClient(value);try{const result=await value.overview();if(!disposed)setOverview(result);}catch(e){if(!disposed)setError((e as Error).message);}finally{if(!disposed)setLoading(false);}}).catch(e=>{if(!disposed){setError(e.message);setLoading(false);}});
  return()=>{disposed=true;owned?.close();};
 },[session,protocol]);
 const refresh=useCallback(async()=>{if(!client)return;setError("");try{setOverview(await client.overview());}catch(e){setError((e as Error).message);}},[client]);
 const current=client?.session===session&&client?.protocol===protocol;
 return {client:current?client:undefined,overview:current?overview:undefined,error,setError,loading,refresh};
}
