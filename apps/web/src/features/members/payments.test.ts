import {afterEach,expect,it,vi} from "vitest";
import {Signer} from "koilib";
import {MemberClient} from "./client";
const h=vi.hoisted(()=>({wallet:undefined as unknown,send:vi.fn()}));
vi.mock("@osp/sdk",async original=>({...await original<object>(),walletBalance:async()=>({available:"10000000000",symbol:"KOIN",decimals:8})}));
vi.mock("../wallet/walletService",()=>({walletTransferStore:async()=>({load:async()=>h.wallet,save:async(v:any)=>{h.wallet=v;},clear:async()=>{h.wallet=undefined;}}),transferOutcomeUnknown:()=>false,checkWalletTransfer:async()=>"confirmed"}));
vi.mock("../../tx/submit",()=>({withAccountSubmission:async(_ctx:unknown,run:()=>Promise<unknown>)=>run(),submitAction:async(_ctx:unknown,_ops:unknown,options:any)=>{await options.beforeSubmit();await options.beforeBroadcast({id:"signed-own-membership"});h.send();return {transaction:{id:"signed-own-membership"}};}}));
afterEach(()=>vi.restoreAllMocks());
function fixture(){
 h.wallet=undefined;h.send.mockClear();let pending:any;const signer=Signer.fromSeed("isolated-member-payment-owner"),account=Signer.fromSeed("isolated-member-payment-account").getAddress();
 const payments={load:async()=>pending,save:async(value:any)=>{pending=value;},clear:async()=>{pending=undefined;}},store={save:vi.fn(),load:async()=>undefined};
 const session={identity:{account,signer}},protocol={chainId:"chain",deployment:{contracts:{identity:{address:"identity"},token:{address:"contract"}}}},ctx={signer};
 const create=()=>new MemberClient(session as never,protocol as never,store as never,{deviceId:"a".repeat(64)},payments as never),client=create();
 const review={kind:"membership" as const,id:"a".repeat(64),amount:"100000000",totalCents:700,expiresAt:Date.now()+60000,label:"Silver",operations:[]};
 return {client,create,payments,store,session,ctx,review};
}
it("keeps an included membership payment until its independent confirmation succeeds",async()=>{
 const f=fixture();vi.spyOn(f.client,"confirm").mockRejectedValue(Error("Membership confirmation unavailable"));
 await expect(f.client.pay(f.review,f.ctx as never)).rejects.toThrow("confirmation unavailable");expect(h.send).toHaveBeenCalledTimes(1);expect((await f.payments.load()).transfer.transaction.id).toBe("signed-own-membership");
 await expect(f.client.pay(f.review,f.ctx as never)).rejects.toThrow(/pending/);expect(h.send).toHaveBeenCalledTimes(1);
});
it("another tab's authorization save cannot erase a membership payment or authorize a duplicate",async()=>{
 const f=fixture();vi.spyOn(f.client,"confirm").mockRejectedValue(Error("confirmation unavailable"));await expect(f.client.pay(f.review,f.ctx as never)).rejects.toThrow();h.wallet=undefined;
 const other=f.create(),now=Date.now();vi.spyOn(other as any,"raw").mockImplementation(async(path:unknown)=>{
  const common={serviceUrl:"https://sponsor.opensocial.online/api/members",chainId:"chain",identity:"identity",contract:"contract",account:f.session.identity.account,owner:f.session.identity.signer.getAddress(),deviceId:"a".repeat(64)};
  if(path==="/capabilities")return {...common,membershipContract:"contract",scope:"open-social",membershipServiceVersion:1};
  if(path==="/auth/challenge")return {...common,version:1,purpose:"open-social-membership-session",nonce:"b".repeat(64),issuedAt:now,expiresAt:now+300000,sessionExpiresAt:now+30*86400000};
  if(path==="/auth/verify")return {scope:"open-social-memberships",token:"isolated-token",expiresAt:now+30*86400000};
  throw Error("confirmation unavailable");
 });
 await expect(other.confirm(f.review.id)).rejects.toThrow("confirmation unavailable");expect(f.store.save).toHaveBeenCalled();expect(f.store.save.mock.calls.at(-1)![0]).not.toHaveProperty("pending");
 expect((await f.payments.load()).id).toBe(f.review.id);await expect(other.pay(f.review,f.ctx as never)).rejects.toThrow(/pending/);expect(h.send).toHaveBeenCalledTimes(1);
});
