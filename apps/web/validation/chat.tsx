// Development fixture only. Vite does not include this entry in the production build.
import React,{useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter} from "react-router-dom";
import {Signer} from "koilib";
import {toBase64url} from "@osp/sdk";
import {ChatPage} from "../src/features/chat/ChatPage";
import {ChatContext} from "../src/features/chat/ChatProvider";
import {ChatService,emptyChatSnapshot} from "../src/features/chat/service";
import {ChatLocalStore} from "../src/features/chat/store";
import {VaultProvider} from "../src/vault/context";
import {createVaultStore} from "../src/vault/store";
import {ServicesProvider} from "../src/api/services";
import {buildProfileDocument} from "../src/api/profiles";
import {Layout} from "../src/components/Layout";
import "../src/styles.css";
import "../src/glass.css";
import "../src/alive.css";
import "../src/features/chat/chat.css";
if(location.hostname!=="127.0.0.1")throw Error("The synthetic-account fixture must run locally");
const names=["Maya Chen","Jordan Lee","Alex Rivera"],signers=names.map(name=>Signer.fromSeed(`chat-browser-fixture:${name}`));
const n=Number(sessionStorage.getItem("who")??new URLSearchParams(location.search).get("who")??0);sessionStorage.setItem("who",String(n));
const signer=signers[n]!,me={account:signer.getAddress(),signer,seed:new Uint8Array(32).fill(n+1)},chain=toBase64url(new Uint8Array(34).fill(7)),vault=createVaultStore();vault.setState({status:"unlocked",account:me.account,session:{identity:me} as any});
const people=signers.map((s,i)=>({account:s.getAddress(),profileUri:buildProfileDocument({display_name:names[i]}).uri}));
const indexer={configured:true,profile:async(a:string)=>people.find(p=>p.account===a),searchPeople:async(q:string)=>people.filter((p,i)=>names[i]!.toLowerCase().includes(q.toLowerCase())||p.account===q),graph:async()=>({friends:people.filter(p=>p.account!==me.account),blocked:[],following:[],pendingIncoming:[],pendingOutgoing:[]}),notifications:async()=>({items:[]}),health:async()=>({ok:true}),watchNotifications:()=>()=>{},topics:async()=>[],recentTopics:async()=>[],recentHashtags:async()=>[],post:async()=>undefined};
const factory=(resolved:any)=>({resolved:{...resolved,deployed:true,sponsorUrls:["http://127.0.0.1:3841"],indexerUrl:"http://127.0.0.1:3841"},indexer:indexer as any});
function Harness(){const [value,setValue]=useState<any>({snapshot:emptyChatSnapshot()});useEffect(()=>{const store=new ChatLocalStore(me.account,me.seed,chain,()=>true),service=new ChatService(me as any,chain,"http://127.0.0.1:3841/api/chat/v1",store,snapshot=>setValue({service,snapshot}),fetch,async(_contract,id)=>fetch(`http://127.0.0.1:3841/__record/${id}`).then(r=>r.json()));(window as any).chat=service;void service.start();return()=>service.stop();},[]);return <ChatContext.Provider value={value}><Layout><ChatPage/></Layout></ChatContext.Provider>;}
const route=new URL(location.href);route.searchParams.delete("who");history.replaceState(null,"",`/messages${route.search}`);createRoot(document.getElementById("root")!).render(<BrowserRouter><VaultProvider store={vault}><ServicesProvider factory={factory}><Harness/></ServicesProvider></VaultProvider></BrowserRouter>);
