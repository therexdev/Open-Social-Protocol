import {it,expect,vi} from "vitest";
import {KaiClient,type KaiState} from "./client";

it("recovers the original image request after a lost response without a second intent",async()=>{
 const state:KaiState={deviceId:"device",messages:[],usePurchased:false,search:false};
 const store={save:vi.fn().mockResolvedValue(undefined)};
 const client=new KaiClient({} as never,{} as never,store as never,state);
 const call=vi.spyOn(client,"call").mockRejectedValueOnce(new Error("connection lost"));
 await expect(client.generateImage("A friendly robot")).rejects.toThrow("connection lost");
 const original=structuredClone(client.state.pendingImage)!;
 call.mockResolvedValueOnce({id:"image",model:"akash-flux2-klein-4b",data:[{b64_json:"iVBORw0KGgo="}],kai:{credits_atoms:"1750000"}});
 await client.generateImage("An edited prompt");
 expect(call.mock.calls[1]).toEqual(["/images/generations",{model:original.model,prompt:original.prompt},original.id]);
 expect(client.state.pendingImage).toBeUndefined();expect(client.state.lastImage?.prompt).toBe("A friendly robot");expect(store.save).toHaveBeenCalled();
});

it("gallery reads are account-scoped API calls, cache concurrent reads, and deletion clears the latest image",async()=>{
 const id="a".repeat(64),state:KaiState={deviceId:"device",messages:[],usePurchased:false,search:false},client=new KaiClient({} as never,{} as never,{save:vi.fn().mockResolvedValue(undefined)} as never,state);
 client.capabilities={imageGalleryVersion:1} as never;vi.spyOn(client,"authenticate").mockResolvedValue(undefined as never);
 const meta={id,prompt:"A green robot",model:"akash-flux2-klein-4b",createdAt:1800000000000},call=vi.spyOn(client,"call").mockResolvedValue({images:[meta],nextCursor:null});
 expect((await client.listImages()).images).toEqual([meta]);expect(call).toHaveBeenCalledWith("/images/list",{});
 call.mockResolvedValue({...meta,b64:"iVBORw0KGgo="});const [a,b]=await Promise.all([client.readImage(id),client.readImage(id)]);expect(a).toEqual(b);expect(call.mock.calls.filter(c=>c[0]==="/images/read")).toHaveLength(1);
 client.state.lastImage={...meta,dataUri:a.dataUri} as never;call.mockResolvedValue({ok:true});await client.deleteImage(id);expect(client.state.lastImage).toBeUndefined();expect(call).toHaveBeenCalledWith("/images/delete",{id});
 expect(call.mock.calls.some(c=>c[0]==="/images/generations")).toBe(false);
});

it("recovers the exact edit size, reference and approved price after a lost response",async()=>{
 const client=new KaiClient({} as never,{} as never,{save:vi.fn().mockResolvedValue(undefined)} as never,{deviceId:"device",messages:[],usePurchased:false,search:false});
 const options={size:"2048x2048",reference:"iVBORw0KGgo="},call=vi.spyOn(client,"call").mockRejectedValueOnce(Error("lost response"));
 await expect(client.generateImage("Change the background",false,options)).rejects.toThrow("lost response");const original=structuredClone(client.state.pendingImage)!;
 call.mockResolvedValueOnce({id:"image",size:options.size,model:"akash-flux2-klein-4b",data:[{b64_json:"iVBORw0KGgo="}],kai:{credits_atoms:"2250000"}});
 await client.generateImage("Different prompt",false,{size:"1024x1024"});
 const {id,...request}=original;expect(call.mock.calls[1]).toEqual(["/images/generations",request,id]);expect(request.maxCharge).toBe("2250000");expect(client.state.lastImage?.size).toBe(options.size);
});
it("recovers an image completed before a local journal save failed without generating or charging again",async()=>{
 const client=new KaiClient({} as never,{} as never,{save:vi.fn().mockResolvedValue(undefined)} as never,{deviceId:"device",messages:[],usePurchased:false,search:false});
 const call=vi.spyOn(client,"call").mockResolvedValue({id:"a".repeat(64),model:"akash-flux2-klein-4b",data:[{b64_json:"iVBORw0KGgo="}],kai:{credits_atoms:"1750000"}});
 const save=vi.spyOn(client,"save"),original=save.getMockImplementation();let failed=false;
 save.mockImplementation(async()=>{if(client.state.lastImage&&!failed){failed=true;throw Error("local save interrupted");}return original?.();});
 await expect(client.chatImage("A picture of a robot")).rejects.toThrow("local save interrupted");
 expect(client.state.pendingChatImage?.imageId).toBe("a".repeat(64));await client.chatImage("A picture of a robot");
 expect(call.mock.calls.filter(args=>args[0]==="/images/generations")).toHaveLength(1);expect(client.state.messages[1]?.image?.id).toBe("a".repeat(64));client.close();
});
