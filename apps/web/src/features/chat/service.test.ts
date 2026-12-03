import {expect,it,vi} from "vitest";
import {Signer} from "koilib";
import {createChatCrypto,directChatGroup,chatDeliveryEpoch,decryptChatEvent,newChatGroup,type Identity} from "@osp/sdk";
import {ChatService} from "./service";
import {type ChatFile,type ChatLocalStore,roomKey} from "./store";
const chain="EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==",a=Signer.fromSeed("service-a"),b=Signer.fromSeed("service-b");
const defer=()=>{let resolve!:(value?:any)=>void;const promise=new Promise<any>(r=>resolve=r);return {resolve,promise};};
async function fixture(){
  const data:ChatFile={version:1,crypto:await createChatCrypto(chain,a,"Browser"),groups:[],rooms:{},outbox:[]};
  let locked=false,tail=Promise.resolve();
  const store={check:()=>{},edit:(fn:any)=>{const job=tail.then(async()=>{locked=true;try{return await fn(data,async()=>{});}finally{locked=false;}});tail=job.then(()=>{},()=>{});return job;},queue:async(fn:any)=>fn([])} as unknown as ChatLocalStore;
  const changes=vi.fn(),service=new ChatService({account:a.getAddress(),signer:a} as Identity,chain,"https://chat.invalid",store,changes);
  Object.assign(service,{token:"test",health:{chainId:chain,groupContract:b.getAddress(),maxFileBytes:1000}});
  return {data,store,changes,service,locked:()=>locked};
}
it("keeps storage, fresh group status and other rooms available while network prekey claims are delayed",async()=>{
  const f=await fixture(),bob=await createChatCrypto(chain,b,"B"),g=directChatGroup(a.getAddress(),b.getAddress()),c=g.channels[0]!;
  const slow=defer(),started=defer(),room=defer();let claimUnlocked=false;
  f.data.outbox.push({header:{id:"queued",group:g.id,channel:c.id,sender:a.getAddress(),device:f.data.crypto!.device.id,createdAt:Date.now(),action:"message"},body:{content:{text:"Delivered after key claim"}},attempts:0});
  const devices=[f.data.crypto!.device,bob.device],recipients={group:g,channel:c,devices,unavailable:[],deliveryVersion:2,epoch:chatDeliveryEpoch(g,c.id,devices,2)};
  let sent:any;
  const api=vi.spyOn(f.service,"api").mockImplementation(async(path,body)=>{
    if(path.includes("/recipients"))return recipients;
    if(path==="/claim"){claimUnlocked=!f.locked();started.resolve();await slow.promise;return {key:bob.prekeys[0]};}
    if(path==="/events"){sent=body;return {event:{...(body as any),sequence:1}};}
    if(path==="/groups")return {groups:[{...g,updating:true,pending:false,counts:{[c.id]:{last:1,unread:1}}}],blocked:[]};
    if(path.includes("/events")){await room.promise;return {events:[],cursor:0,oldest:0,hasMore:false,typing:[]};}
    throw Error(`Unexpected path ${path}`);
  });
  vi.spyOn(f.service as any,"publishKeys").mockResolvedValue(undefined);
  const sending=f.service.flush();await started.promise;
  expect(claimUnlocked).toBe(true);
  // This edit would be blocked behind network I/O in the previous implementation.
  await f.store.edit(async d=>{d.composers={draft:{text:"Still typing",attachments:[]}};});
  await f.service.sync();expect(f.service.snapshot.groups[0]?.updating).toBe(true);expect(f.service.snapshot.connected).toBe(true);
  slow.resolve();await sending;expect((await decryptChatEvent(bob,chain,sent)).content?.text).toBe("Delivered after key claim");
  expect(f.data.outbox).toHaveLength(0);expect(api).toHaveBeenCalledWith(expect.stringContaining("?delivery=2"));
  f.service.stop();room.resolve();
});
it("a slow room never blocks another room and cached messages cannot restore stale pending group flags",async()=>{
  const f=await fixture(),g=newChatGroup(a.getAddress(),"Live",[b.getAddress()]),other=newChatGroup(a.getAddress(),"Other",[]),slow=defer();
  const key=roomKey(other.id,other.channels[0]!.id);
  vi.spyOn(f.service as any,"publishKeys").mockResolvedValue(undefined);vi.spyOn(f.service,"flush").mockResolvedValue(undefined);
  vi.spyOn(f.service,"api").mockImplementation(async path=>{
    if(path==="/groups")return {groups:[g,other].map(x=>({...x,pending:false,counts:{[x.channels[0]!.id]:{last:4,unread:1}}})),blocked:[]};
    if(path.includes(encodeURIComponent(g.id)))await slow.promise;
    return {events:[],cursor:4,oldest:0,hasMore:false,typing:[]};
  });
  await f.service.sync();await vi.waitFor(()=>expect(f.service.snapshot.rooms[key]?.cursor).toBe(4));
  expect(f.service.snapshot.rooms[roomKey(g.id,g.channels[0]!.id)]).toBeUndefined();
  f.data.groups=[{...g,pending:true} as any];
  await f.service.loadRoom(other.id,other.channels[0]!.id);
  expect(f.service.snapshot.groups.every(group=>group.pending===false)).toBe(true);
  f.service.stop();slow.resolve();
});
it("fetches group snapshots without an HTTP cache",async()=>{
  const f=await fixture(),fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>({groups:[],blocked:[]})});
  const service=new ChatService(f.service.me,chain,"https://chat.invalid",f.store,vi.fn(),fetcher);Object.assign(service,{token:"test"});
  await service.api("/groups");expect(fetcher).toHaveBeenCalledWith("https://chat.invalid/groups",expect.objectContaining({cache:"no-store"}));service.stop();f.service.stop();
});
