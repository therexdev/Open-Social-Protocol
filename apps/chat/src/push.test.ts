import {test} from "node:test";
import assert from "node:assert/strict";
import {ChatStore} from "./store.js";
import {PushDelivery,validSubscription,chatPushNotice} from "./push.js";
import {newChatGroup,directChatGroup} from "@osp/sdk";
const sub={endpoint:"https://fcm.googleapis.com/fcm/send/fixture",keys:{p256dh:Buffer.alloc(65,1).toString("base64url"),auth:Buffer.alloc(16,1).toString("base64url")}};
test("push subscriptions reject arbitrary endpoints and malformed browser keys",()=>{
 assert.equal(validSubscription(sub),true);for(const endpoint of ["http://fcm.googleapis.com/fcm/send/x","https://127.0.0.1/push","https://fcm.googleapis.com.evil.test/x","https://fcm.googleapis.com:999/x","https://user:pass@fcm.googleapis.com/x"])assert.equal(validSubscription({...sub,endpoint}),false);
 assert.equal(validSubscription({...sub,keys:{...sub.keys,auth:"bad"}}),false);
});
test("push coalesces, persists retries, removes expired devices and isolates account switches",async()=>{
 const store=new ChatStore(":memory:");let now=10000,calls:any[]=[];let mode="retry";
 store.run("INSERT INTO devices(id,account,record) VALUES(?,?,?)","device-a","alice","{}");store.run("INSERT INTO devices(id,account,record) VALUES(?,?,?)","device-b","bob","{}");
 const push=new PushDelivery(store,{publicKey:"fixture",privateKey:"fixture",subject:"https://example.com"},(async(s:any,p:any)=>{calls.push([s,JSON.parse(p)]);if(mode==="retry")throw {statusCode:503};if(mode==="expired")throw {statusCode:410};return {};}) as any,()=>now);
 await push.subscribe("alice","device-a",sub);push.enqueue(["alice"],"/chats","You have a new chat message.");now+=2000;await push.flush();assert.equal(calls.length,1);assert.equal(calls[0][1].account,"alice");assert.ok(store.get("SELECT payload FROM push_pending").payload);
 now+=60000;mode="ok";await push.flush();assert.equal(calls.length,2);assert.equal(store.get("SELECT COUNT(*) AS n FROM push_pending").n,0);
 await push.subscribe("bob","device-b",sub);assert.equal(push.has("alice","device-a"),false);push.enqueue(["alice"]);now+=2000;await push.flush();assert.equal(calls.length,2);
 push.enqueue(["bob"]);mode="expired";now+=2000;await push.flush();assert.equal(push.has("bob","device-b"),false);
 await push.close();store.close();
});

test("chat bursts retain their room link without overwriting activity or another room",async()=>{
 const store=new ChatStore(":memory:");let now=10000;const calls:any[]=[];
 store.run("INSERT INTO devices(id,account,record) VALUES(?,?,?)","a","alice","{}");
 const push=new PushDelivery(store,{publicKey:"fixture",privateKey:"fixture",subject:"https://example.com"},(async(_s:any,p:any)=>{calls.push(JSON.parse(p));return {};}) as any,()=>now);
 try{
  await push.subscribe("alice","a",sub);
  push.enqueue(["alice"],"/chats?group=g&channel=one","New message in One.",{tag:"room-one"});
  push.enqueue(["alice"],"/post/reply","Rex replied to your post.",{title:"New reply",tag:"reply-7"});
  push.enqueue(["alice"],"/chats?group=g&channel=two","New message in Two.",{tag:"room-two"});
  push.enqueue(["alice"],"/chats?group=g&channel=one","New messages in One.",{tag:"room-one"});
  now+=2000;await push.flush();assert.equal(calls.length,3);
  assert.equal(calls.find(n=>n.tag==="room-one").body,"New messages in One.");
  assert.equal(calls.find(n=>n.tag==="reply-7").url,"/post/reply");
 }finally{await push.close();store.close();}
});

test("activity polling baselines a subscription and persists every new event with its own target",async()=>{
 const store=new ChatStore(":memory:"),original=globalThis.fetch;let now=10000,latest=4;const calls:any[]=[],requests:any[]=[];
 store.run("INSERT INTO devices(id,account,record) VALUES(?,?,?)","a","alice","{}");
 globalThis.fetch=async(_url,init)=>{
  const request=JSON.parse(String(init!.body));requests.push(request);
  return Response.json({cursors:[{account:"alice",cursor:latest,...(request.after&&{notifications:latest>request.after.alice?[{id:5,title:"New reply",body:"Rex replied to your post.",url:"/post/comment",tag:"reply-5"},{id:6,title:"Friend request",body:"A friend request arrived.",url:"/friends?tab=requests#friend-request-rex",tag:"friend-6"}]:[]})}]});
 };
 const push=new PushDelivery(store,{publicKey:"fixture",privateKey:"fixture",subject:"https://example.com",indexerUrl:"http://indexer",indexerToken:"fixture"},(async(_s:any,p:any)=>{calls.push(JSON.parse(p));return {};}) as any,()=>now);
 try{
  await push.subscribe("alice","a",sub);assert.equal(store.get("SELECT cursor FROM push_cursors").cursor,4);
  latest=6;await push.poll();assert.deepEqual(requests.at(-1).after,{alice:4});
  assert.equal(store.get("SELECT COUNT(*) AS n FROM push_pending").n,2);
  now+=2000;await push.flush();assert.equal(calls.length,2);assert.equal(store.get("SELECT cursor FROM push_cursors").cursor,6);
  assert.deepEqual(new Set(calls.map(n=>n.url)),new Set(["/post/comment","/friends?tab=requests#friend-request-rex"]));
 }finally{globalThis.fetch=original;await push.close();store.close();}
});

test("a new alert queued during delivery survives completion of the older send",async()=>{
 const store=new ChatStore(":memory:");let now=10000,push:PushDelivery;
 store.run("INSERT INTO devices(id,account,record) VALUES(?,?,?)","a","alice","{}");
 push=new PushDelivery(store,{publicKey:"fixture",privateKey:"fixture",subject:"https://example.com"},(async()=>{push.enqueue(["alice"],"/chats?group=new","New message",{tag:"chat"});return {};}) as any,()=>now);
 try{
  await push.subscribe("alice","a",sub);push.enqueue(["alice"],"/chats?group=old","Old message",{tag:"chat"});now+=2000;await push.flush();
  assert.equal(JSON.parse(store.get("SELECT payload FROM push_pending").payload).url,"/chats?group=new");
 }finally{await push.close();store.close();}
});

test("pending legacy notifications migrate durably into the event queue",async()=>{
 const store=new ChatStore(":memory:"),config={publicKey:"fixture",privateKey:"fixture",subject:"https://example.com"};
 const before=new PushDelivery(store,config);await before.subscribe("alice","a",sub);
 store.run("UPDATE push_devices SET pending=?,attempts=2,next_attempt=9000",JSON.stringify({account:"alice",body:"Old queued alert",url:"/notifications"}));
 const after=new PushDelivery(store,config);
 assert.equal(store.get("SELECT attempts,next_attempt FROM push_pending").attempts,2);
 assert.equal(store.get("SELECT pending FROM push_devices").pending,null);
 await before.close();await after.close();store.close();
});

test("chat summaries identify the group and channel using metadata only",()=>{
 const g=newChatGroup("alice","Builders",["bob"]);g.channels[0]!.name="Team";
 assert.equal(chatPushNotice(g,g.channels[0]!).body,"New message in Builders · #Team.");
 assert.equal(chatPushNotice(g,g.channels[0]!).url,`/chats?group=${encodeURIComponent(g.id)}&channel=${encodeURIComponent(g.channels[0]!.id)}`);
 const direct=directChatGroup("alice","bob");assert.equal(chatPushNotice(direct,direct.channels[0]!).body,"You have a new private message.");
});
