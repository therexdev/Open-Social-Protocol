import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useServices } from "../../api/services";
import { useSession } from "../session";
import { KaiClient, type KaiOverview } from "./client";

function useKaiState(enabled: boolean) {
  // Start only when KAI is requested, then retain one client through browsing and pending replies.
  const started = useRef(enabled);
  if (enabled) started.current = true;
  const activeSession = started.current;
  const session=useSession(), {protocol}=useServices();
  const location=useLocation(),active=useRef<KaiClient>(undefined),readAt=useRef(0),attemptAt=useRef(0);
  const [client,setClient]=useState<KaiClient>(),[overview,setOverview]=useState<KaiOverview>(),[error,setError]=useState(""),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[version,setVersion]=useState(0);
  const redraw=useCallback(()=>setVersion(v=>v+1),[]);
  useEffect(()=>{
    let disposed=false, created:KaiClient|undefined;setClient(undefined);setOverview(undefined);setLoading(true);setRefreshing(false);setError("");readAt.current=0;attemptAt.current=0;
    if(!activeSession || !session || !protocol){setLoading(false);return;}
    void KaiClient.create(session,protocol).then(async c=>{created=c;if(disposed){c.close();return;}active.current=c;c.onHistoryChange=redraw;setClient(c);attemptAt.current=Date.now();try{const view=await c.overview();if(!disposed){setOverview(view);readAt.current=Date.now();void c.syncChats();}}catch(e){if(!disposed)setError((e as Error).message);}finally{if(!disposed)setLoading(false);}}).catch(e=>{if(!disposed){setError(e.message);setLoading(false);}});
    return()=>{disposed=true;active.current=undefined;created?.close();};
  },[session,protocol,redraw,activeSession]);
  const refresh=useCallback(async()=>{
    if(!client || active.current!==client)return;setError("");setRefreshing(true);attemptAt.current=Date.now();
    try{const view=await client.overview();if(active.current===client){setOverview(view);readAt.current=Date.now();redraw();}}
    catch(e){if(active.current===client)setError((e as Error).message);}
    finally{if(active.current===client){setRefreshing(false);setLoading(false);}}
  },[client,redraw]);
  useEffect(()=>{
    // Retry a failed first connection too. Keep a visible catalog current so an
    // image provider coming back online does not require a full page reload.
    const update=()=>{if(!loading&&!refreshing&&Date.now()-attemptAt.current>=30_000&&document.visibilityState!=="hidden")void refresh();};
    const online=()=>{if(!loading&&!refreshing&&document.visibilityState!=="hidden")void refresh();};
    update();window.addEventListener("focus",update);window.addEventListener("online",online);
    const timer=location.pathname==="/kai"||location.pathname==="/account"?window.setInterval(update,30_000):undefined;
    return()=>{clearInterval(timer);window.removeEventListener("focus",update);window.removeEventListener("online",online);};
  },[location.pathname,refresh,loading,refreshing]);
  useEffect(()=>{
    if(!client)return;
    const sync=()=>{if(document.visibilityState!=="hidden")void client.syncChats();};
    window.addEventListener("focus",sync);window.addEventListener("online",sync);
    const timer=window.setInterval(sync,30000);
    return()=>{clearInterval(timer);window.removeEventListener("focus",sync);window.removeEventListener("online",sync);};
  },[client]);
  const current=client?.session===session && client?.protocol===protocol;
  return {client:current?client:undefined,overview:current?overview:undefined,error,setError,loading,refreshing,refresh,redraw,version};
}

const Context=createContext<ReturnType<typeof useKaiState>|undefined>(undefined);
/** One unlocked KAI session serves both routes, including an in-flight load. */
export function KaiProvider({children,enabled=true}:{children:ReactNode;enabled?:boolean}) {
  return createElement(Context.Provider,{value:useKaiState(enabled)},children);
}
export function useKai() {
  const value=useContext(Context);if(!value)throw new Error("KaiProvider is missing");return value;
}
