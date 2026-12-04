import {test} from "node:test";
import assert from "node:assert/strict";
import {ChatStore} from "./store.js";
import {PushDelivery,validSubscription} from "./push.js";
const sub={endpoint:"https://fcm.googleapis.com/fcm/send/fixture",keys:{p256dh:Buffer.alloc(65,1).toString("base64url"),auth:Buffer.alloc(16,1).toString("base64url")}};
test("push subscriptions reject arbitrary endpoints and malformed browser keys",()=>{
 assert.equal(validSubscription(sub),true);for(const endpoint of ["http://fcm.googleapis.com/fcm/send/x","https://127.0.0.1/push","https://fcm.googleapis.com.evil.test/x","https://fcm.googleapis.com:999/x","https://user:pass@fcm.googleapis.com/x"])assert.equal(validSubscription({...sub,endpoint}),false);
 assert.equal(validSubscription({...sub,keys:{...sub.keys,auth:"bad"}}),false);
});
test("push coalesces, persists retries, removes expired devices and isolates account switches",async()=>{
 const store=new ChatStore(":memory:");let now=10000,calls:any[]=[];let mode="retry";
 store.run("INSERT INTO devices(id,account,record) VALUES(?,?,?)","device-a","alice","{}");store.run("INSERT INTO devices(id,account,record) VALUES(?,?,?)","device-b","bob","{}");
 const push=new PushDelivery(store,{publicKey:"fixture",privateKey:"fixture",subject:"https://example.com"},(async(s:any,p:any)=>{calls.push([s,JSON.parse(p)]);if(mode==="retry")throw {statusCode:503};if(mode==="expired")throw {statusCode:410};return {};}) as any,()=>now);
 await push.subscribe("alice","device-a",sub);push.enqueue(["alice"],"/chats","You have a new chat message.");now+=2000;await push.flush();assert.equal(calls.length,1);assert.equal(calls[0][1].account,"alice");assert.ok(store.get("SELECT pending FROM push_devices").pending);
 now+=60000;mode="ok";await push.flush();assert.equal(calls.length,2);assert.equal(store.get("SELECT pending FROM push_devices").pending,null);
 await push.subscribe("bob","device-b",sub);assert.equal(push.has("alice","device-a"),false);push.enqueue(["alice"]);now+=2000;await push.flush();assert.equal(calls.length,2);
 push.enqueue(["bob"]);mode="expired";now+=2000;await push.flush();assert.equal(push.has("bob","device-b"),false);
 await push.close();store.close();
});
