import {createContext,useContext,useEffect,useState,type ReactNode} from "react";
import {Contract} from "koilib";
import {CHAT_GROUPS_ABI} from "@osp/sdk";
import {useServices} from "../../api/services";
import {useVaultStore} from "../../vault/context";
import {useMe} from "../session";
import {ChatLocalStore} from "./store";
import {ChatService,emptyChatSnapshot,type ChatSnapshot} from "./service";
export const ChatContext=createContext<{service?:ChatService;snapshot:ChatSnapshot}>({snapshot:emptyChatSnapshot()});
const Context=ChatContext;
export const useChat=()=>useContext(Context);
export function ChatProvider({children}:{children:ReactNode}){
  const me=useMe(),vault=useVaultStore(),{protocol,resolved}=useServices();
  const [value,setValue]=useState<{service?:ChatService;snapshot:ChatSnapshot}>({snapshot:emptyChatSnapshot()});
  const endpoint=import.meta.env.VITE_OSP_CHAT_URL||`${resolved.sponsorUrls[0]?.replace(/\/+$/,"")??""}/api/chat/v1`;
  useEffect(()=>{
    setValue({snapshot:emptyChatSnapshot()});if(!me||!protocol||!resolved.sponsorUrls.length&&!import.meta.env.VITE_OSP_CHAT_URL)return;
    let alive=true;const active=()=>alive&&vault.getState().session?.identity===me;
    const local=new ChatLocalStore(me.account,me.seed,protocol.chainId,active);
    const service=new ChatService(me,protocol.chainId,endpoint,local,snapshot=>{if(active())setValue({service,snapshot});},fetch,async(address,id)=>{
      const contract=new Contract({id:address,abi:CHAT_GROUPS_ABI as never,provider:protocol.provider});
      return (await contract.functions.get_group!({id})).result?.value;
    });
    setValue({service,snapshot:emptyChatSnapshot()});void service.start();
    const sync=()=>void service.sync();window.addEventListener("online",sync);window.addEventListener("focus",sync);
    return ()=>{alive=false;service.stop();window.removeEventListener("online",sync);window.removeEventListener("focus",sync);};
  },[me,protocol,endpoint,vault]);
  return <Context.Provider value={me&&value.service?.me===me?value:{snapshot:emptyChatSnapshot()}}>{children}</Context.Provider>;
}
