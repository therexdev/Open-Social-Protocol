import { afterEach, expect, it, vi } from "vitest";
import { Signer, Serializer, utils } from "koilib";
import { sha256 } from "../../util/bytes";
import abi from "./prepaid-usd-abi.json";
const verifier=Signer.fromSeed("kai-credit-test-verifier"),buyer=Signer.fromSeed("kai-credit-test-buyer"),credits=Signer.fromSeed("credits").getAddress(),treasury=Signer.fromSeed("treasury").getAddress();
const chain=utils.encodeBase64url(new Uint8Array(34).fill(4));
afterEach(()=>{vi.unstubAllEnvs();vi.resetModules();});
async function fixture(){
  vi.stubEnv("VITE_OSP_KAI_VERIFIER",verifier.getAddress());vi.stubEnv("VITE_OSP_KAI_CREDITS",credits);vi.stubEnv("VITE_OSP_KAI_TREASURY",treasury);vi.resetModules();
  const {KaiClient}=await import("./client");const c=new KaiClient({identity:{signer:buyer}} as never,{chainId:chain} as never,{} as never,{deviceId:"",messages:[],search:false,usePurchased:false});c.capabilities={token:"19GYjDBVXU7keLbYvMLazsGQn3GTWHjHkK"};
  const q={id:utils.encodeBase64url(new Uint8Array(32).fill(7)),account:utils.encodeBase64url(utils.decodeBase58(buyer.getAddress())),amount:"2000000000",credits:"500000000",usd_per_koin:"25000000",issued_at:String(Date.now()),expires_at:String(Date.now()+300000),policy_version:"1"};
  async function quote(){
    const parts=[new TextEncoder().encode("KAI-USD-PURCHASE-V1\0"),utils.decodeBase64url(chain),utils.decodeBase58(credits),utils.decodeBase58(treasury),await new Serializer(abi.types).serialize(q,"koin.PurchaseQuote")];
    const all=new Uint8Array(parts.reduce((n,b)=>n+b.length,0));let offset=0;for(const b of parts){all.set(b,offset);offset+=b.length;}
    return {args:{account:q.account,amount:q.amount,purchase_quote:q,price_signature:utils.encodeBase64url(await verifier.signHash(await sha256(all)))},transaction:{operations:[{upload_contract:{contract_id:"malicious-server-operation"}}]}};
  }
  vi.spyOn(c,"call").mockImplementation(quote as never);return {c,q};
}
it("rebuilds only the pinned approval and purchase, ignoring server transaction headers and extra operations",async()=>{
  const {c}=await fixture(),review=await c.creditQuote("5");expect(review.operations).toHaveLength(2);expect(review.operations[0]?.call_contract?.contract_id).toBe(c.capabilities.token);expect(review.operations[1]?.call_contract?.contract_id).toBe(credits);
  const args=await new Serializer(abi.types).deserialize(utils.decodeBase64url(review.operations[1]!.call_contract!.args!),abi.methods.purchase.argument);
  expect(args.amount).toBe("2000000000");expect(args.account).toBe(utils.encodeBase64url(utils.decodeBase58(buyer.getAddress())));
});
it("rejects a validly signed quote charging more than the USD amount selected by the user",async()=>{
  const {c,q}=await fixture();q.amount="4000000000";q.credits="1000000000";await expect(c.creditQuote("5")).rejects.toThrow("selected USD amount");
});
it("rejects quotes for another wallet and expired quotes before any signing",async()=>{
  const {c,q}=await fixture();q.expires_at=String(Date.now()-1);await expect(c.creditQuote("5")).rejects.toThrow("validation");q.expires_at=String(Date.now()+300000);q.account=utils.encodeBase64url(utils.decodeBase58(treasury));await expect(c.creditQuote("5")).rejects.toThrow("validation");
});
it("rejects top-ups over the server purchase limit before requesting a quote",async()=>{
  const {c}=await fixture();await expect(c.creditQuote("1000.01")).rejects.toThrow("$1–$1,000");expect(c.call).not.toHaveBeenCalled();
});

it("new chats always allow paid fallback while preserving a pending legacy request exactly",async()=>{
  const {c}=await fixture();vi.spyOn(c,"save").mockResolvedValue();
  const call=vi.mocked(c.call);call.mockRejectedValueOnce(new Error("connection lost"));c.capabilities.chatPolicyVersion=2;
  await expect(c.chat("Hello","test-model")).rejects.toThrow("connection lost");
  expect(c.state.pendingChat).toMatchObject({chatPolicy:2,usePurchased:true,search:false});
  const saved=structuredClone(c.state.pendingChat);call.mockResolvedValueOnce({choices:[{message:{content:"Recovered"}}]});
  await c.chat("ignored edit","different-model");expect(call.mock.calls.at(-1)).toEqual(["/chat",saved,saved!.id]);expect(c.state.messages.at(-1)?.content).toBe("Recovered");
  c.state.pendingChat={id:"legacy-pending",model:"legacy",messages:[{role:"user",content:"Old question"}],search:true,usePurchased:false};
  call.mockResolvedValueOnce({choices:[{message:{content:"Old answer"}}]});await c.chat("","new-model");
  expect(call.mock.calls.at(-1)?.[1]).toMatchObject({id:"legacy-pending",search:true,usePurchased:false});expect(call.mock.calls.at(-1)?.[1]).not.toHaveProperty("chatPolicy");
});
