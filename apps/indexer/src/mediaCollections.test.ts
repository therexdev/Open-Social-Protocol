import { expect, it } from "vitest";
import { toBase64url } from "@osp/sdk";
import { IndexerDb, KoinosChain, createIndexer, loadConfig, replayProjections } from "./index.js";
import { ChainBuilder, FakeProvider, testDeployment, ospEvent, tx } from "./testing/fake-chain.js";
it("keeps one main-feed collection, separate media feeds, canonical replies and replayable parent links",async()=>{
 const deployment=testDeployment(),builder=new ChainBuilder(deployment),author=deployment.contracts.identity.address;
 const root=new Uint8Array(32).fill(1),photo=new Uint8Array(32).fill(2),video=new Uint8Array(32).fill(3),comment=new Uint8Array(32).fill(4);
 const published=(id:Uint8Array,sequence:string,extra:Record<string,unknown>={})=>ospEvent(deployment,"osp.publications.published",{author,post_id:id,sequence,version_number:1,content_hash:new Uint8Array(32).fill(9),envelope:new Uint8Array([1]),audience:0,timestamp:String(builder.baseTimestamp),protocol_version:1,...extra},[author]);
 builder.block([tx([published(root,"1",{media_items:[photo,video]}),published(photo,"2",{media_parent:root,media_kind:1,media_follow_parent:true,media:[{content_hash:new Uint8Array(32).fill(8),mime:"image/jpeg",size:"100",locations:["osp-photo://image"]}]}),published(video,"3",{media_parent:root,media_kind:2,media_follow_parent:true,media:[{content_hash:new Uint8Array(32).fill(7),mime:"video/mp4",size:"1000",locations:["osp-file:https://media.example/osp/video"]}]}),published(comment,"4",{reply_to:photo})])]);
 const indexer=createIndexer({config:loadConfig({OSP_NETWORK:"test",OSP_INDEXER_DB:":memory:"},{deployment}),db:IndexerDb.memory(),chain:new KoinosChain(new FakeProvider(builder),deployment)});
 try{
  await indexer.syncer!.syncToHead();
  const get=async(path:string)=>(await indexer.api.inject({method:"GET",url:path})).json();
  expect((await get("/v1/feed?scope=public")).items.map((post:{postId:string})=>post.postId)).toEqual([toBase64url(root)]);
  expect((await get("/v1/feed?scope=public&media=image")).items.map((post:{postId:string})=>post.postId)).toEqual([toBase64url(photo)]);
  expect((await get("/v1/feed?scope=public&media=video")).items.map((post:{postId:string})=>post.postId)).toEqual([toBase64url(video)]);
  const item=await get(`/v1/posts/${toBase64url(photo)}`);expect(item.mediaParent).toBe(toBase64url(root));expect(item.replyCount).toBe(1);
  expect((await get(`/v1/posts/${toBase64url(root)}`)).replyCount).toBe(0);
  replayProjections(indexer.db);expect(await get(`/v1/posts/${toBase64url(photo)}`)).toEqual(item);
 }finally{await indexer.close();}
});
