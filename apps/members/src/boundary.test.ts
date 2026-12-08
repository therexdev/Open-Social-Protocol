// Exercise the actual browser codec/auth client against the independent API.
import {afterEach,expect,it,vi} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Signer} from "koilib";
import {ABIS} from "@osp/proto";
import {encode,decode,fromBase64url,toBase64url} from "@osp/sdk";
import {MemberClient} from "../../web/src/features/members/client.ts";
import {createMemberServer} from "./server.js";
import type {MemberLedger} from "./ledger.js";

const cleanup:Array<()=>Promise<void>|void>=[];
afterEach(async()=>{vi.unstubAllGlobals();for(const run of cleanup.splice(0).reverse())await run();});
async function fixture(){
 const root=mkdtempSync(join(tmpdir(),"osp-boundary-"));cleanup.push(()=>rmSync(root,{recursive:true,force:true}));
 const address=(s:string)=>Signer.fromSeed("boundary-test-"+s).getAddress(),owner=Signer.fromSeed("boundary-test-owner"),issuer=Signer.fromSeed("boundary-test-separate-issuer");
 const chainId="EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==",identity=address("identity"),contract=address("contract"),account=address("account");
 const cfg={identity,native_token:address("native"),treasury:address("treasury"),ai_treasury:address("credit-recipient"),quote_signer:issuer.getAddress(),version:1};
 const ledger:MemberLedger={chainId,identity,contract,configuration:async()=>cfg,owner:async()=>owner.getAddress(),list:async()=>({values:[],timestamp:String(Date.now())}),confirm:async()=>({state:"pending",values:[],pending:[]})};
 const prices={status:()=>({state:"ready"}),read:async()=>({usdPerKoin:"25000000",observedAt:Date.now()-1000,expiresAt:Date.now()+60000,maxPurchaseKoinAtoms:"400000000000",maxPurchaseUsdAtoms:"100000000000"})};
 const base="https://sponsor.opensocial.online/api/members",app=await createMemberServer({ledger,prices,signer:issuer,dbFile:join(root,"members.sqlite"),publicUrl:base,origins:["https://opensocial.online"]});cleanup.push(()=>app.close());
 let tamper=false;const calls:string[]=[];
 vi.stubGlobal("fetch",vi.fn(async(input:string,init?:RequestInit)=>{
  if(!input.startsWith(base+"/"))throw Error("External applications are unavailable");
  const path=input.slice(base.length);calls.push(path);
  const reply=await app.inject({method:(init?.method||"GET") as "GET"|"POST",url:path,headers:init?.headers as Record<string,string>,payload:init?.body?JSON.parse(String(init.body)):undefined});
  const value=reply.json();if(tamper&&path==="/membership/quote")value.quote.amount=String(BigInt(value.quote.amount)+1n);
  // An untrusted service cannot add operations to the user's transaction.
  value.transaction={operations:[{upload_contract:{contract_id:"ignored-server-operation"}}]};
  return new Response(JSON.stringify(value),{status:reply.statusCode,headers:{"Content-Type":"application/json"}});
 }));
 const protocol={chainId,deployment:{contracts:{identity:{address:identity},token:{address:contract}}},reads:{token:{get_membership_config:async()=>({value:cfg}),get_membership:async()=>({values:[]})}},ops:{token:{purchase_membership:async(args:Record<string,unknown>)=>({call_contract:{contract_id:contract,entry_point:ABIS.token.methods.purchase_membership!.entry_point,args:toBase64url(encode("token.purchase_membership_arguments",args))}})}}};
 const store={save:vi.fn()},client=new MemberClient({identity:{account,signer:owner}} as never,protocol as never,store as never,{deviceId:"a".repeat(64)},{} as never);cleanup.push(()=>client.close());
 return {client,calls,cfg,account,owner,store,setTamper:()=>{tamper=true;}};
}
it("authenticates and constructs a membership payment with KAI entirely unavailable",async()=>{
 const f=await fixture(),review=await f.client.membershipQuote(2,1);
 expect(f.cfg.quote_signer).not.toBe("1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K");
 expect(f.calls).toEqual(["/capabilities","/auth/challenge","/auth/verify","/membership/quote"]);
 expect(f.store.save).toHaveBeenCalled();expect(review.amount).toBe("3600000000");expect(review.totalCents).toBe(900);expect(review.operations).toHaveLength(3);
 expect(review.operations.map(op=>op.call_contract?.contract_id)).toEqual([f.cfg.native_token,f.client.protocol.deployment.contracts.token.address,f.cfg.native_token]);
 const middle=decode("token.purchase_membership_arguments",fromBase64url(review.operations[1]!.call_contract!.args)) as any;
 expect(middle.quote.account).toBe(f.account);expect(middle.quote.payer).toBe(f.owner.getAddress());expect(middle.quote.monthly_credits).toBe(3000);
});
it("rejects an altered amount even when the independent service authenticated the correct owner",async()=>{
 const f=await fixture();f.setTamper();await expect(f.client.membershipQuote(1,1)).rejects.toThrow("signer does not match");
});
