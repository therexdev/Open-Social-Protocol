import { expect, it, vi } from "vitest";
import { KaiClient, type KaiState } from "./client";
const h=vi.hoisted(()=>({wallet:undefined as unknown,send:vi.fn()}));
vi.mock("@osp/sdk",async original=>({...await original<object>(),walletBalance:async()=>({available:"10000000000",symbol:"KOIN",decimals:8})}));
vi.mock("../wallet/walletService",()=>({walletTransferStore:async()=>({load:async()=>h.wallet,save:async (v:any)=>{h.wallet=v;},clear:async()=>{h.wallet=undefined;}}),transferOutcomeUnknown:()=>false,checkWalletTransfer:async()=>"confirmed"}));
vi.mock("../../tx/submit",()=>({withAccountSubmission:async(_ctx:unknown,fn:()=>Promise<unknown>)=>fn(),submitAction:async(_ctx:unknown,_ops:unknown,opts:any)=>{await opts.beforeSubmit();await opts.beforeBroadcast({id:"signed-payment-1"});h.send();return {transaction:{id:"signed-payment-1"}};}}));
function fixture(){
  h.wallet=undefined;h.send.mockClear();let payment:KaiState["pendingPayment"];
  const store={save:vi.fn(),load:async()=>undefined},payments={load:async()=>payment,save:async (v:any)=>{payment=v;},clear:async()=>{payment=undefined;}};
  const session={identity:{account:"osp-account",signer:{getAddress:()=>"wallet-owner"}}},ctx={signer:session.identity.signer};
  const client=new KaiClient(session as never,{} as never,store as never,{deviceId:"test",messages:[],search:false,usePurchased:false},payments as never);
  vi.spyOn(client,"call").mockRejectedValue(new Error("Confirmation service is unavailable"));
  const review={kind:"credits" as const,id:"quote-1",amount:"100000000",totalCents:500,expiresAt:Date.now()+300000,label:"5,000 credits",operations:[]};
  return {client,store,payments,ctx,review,session};
}
it("keeps a signed payment after inclusion when KAI confirmation fails",async()=>{
  const {client,payments,ctx,review}=fixture();await expect(client.pay(review,ctx as never)).rejects.toThrow("Confirmation service");
  expect(h.send).toHaveBeenCalledTimes(1);expect((await payments.load())?.transfer.transaction.id).toBe("signed-payment-1");
  await expect(client.pay(review,ctx as never)).rejects.toThrow("pending payment");expect(h.send).toHaveBeenCalledTimes(1);
});
it("chat persistence in a stale tab cannot erase an uncertain purchase or authorize another one",async()=>{
  const {client,payments,ctx,review,session}=fixture();await expect(client.pay(review,ctx as never)).rejects.toThrow();h.wallet=undefined;
  const save=vi.fn(),other=new KaiClient(session as never,{} as never,{save} as never,{deviceId:"other-tab",messages:[],search:false,usePurchased:false},payments as never);
  await other.save();expect(save.mock.calls[0]![0]).not.toHaveProperty("pendingPayment");expect((await payments.load())?.id).toBe("quote-1");
  await expect(other.pay(review,ctx as never)).rejects.toThrow("still being confirmed");expect(h.send).toHaveBeenCalledTimes(1);
});
