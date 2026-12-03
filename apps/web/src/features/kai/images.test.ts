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
