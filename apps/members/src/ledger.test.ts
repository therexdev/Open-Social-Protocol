import {expect,it} from "vitest";
import {Signer} from "koilib";
import {ABIS} from "@osp/proto";
import {encode,toBase64url,type MembershipQuote} from "@osp/sdk";
import {ChainMemberLedger} from "./ledger.js";
function fixture(){
 const address=(s:string)=>Signer.fromSeed("ledger-proof-test-"+s).getAddress(),chainId="EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==",account=address("account"),contract=address("contract"),identity=address("identity"),native=address("native"),id="11".repeat(32),txId="0x"+"22".repeat(34),blockId="0x"+"33".repeat(34);
 const quote:MembershipQuote={chain_id:Buffer.from(chainId,"base64url"),contract_id:contract,account,payer:address("owner"),version:1,tier:1,months:1,usd_cents:700,monthly_credits:1000,amount:"2800000000",ai_amount:"400000000",nonce:Buffer.from(id,"hex"),issued_at:"1800000000000",expires_at:"1800000060000"};
 const approval=(value:string)=>({call_contract:{contract_id:native,entry_point:0x74e21680,args:toBase64url(encode("token.appreciation_native_approval",{owner:quote.payer,spender:contract,value}))}});
 const ops=[approval(quote.amount),{call_contract:{contract_id:contract,entry_point:ABIS.token.methods.purchase_membership!.entry_point,args:toBase64url(encode("token.purchase_membership_arguments",{quote,signature:new Uint8Array(65)}))}},approval("0")];
 const receipt={id:Buffer.from(id,"hex"),quote,transaction_id:Buffer.from(txId.slice(2),"hex"),block_height:"100",periods:["1800000000000","1802678400000"]};
 const head={last_irreversible_block:"100",head_topology:{id:blockId}},tx={transaction:{id:txId,operations:ops},containing_blocks:[blockId]},block={block_id:blockId,block_height:"100",receipt:{transaction_receipts:[{id:txId,reverted:false}]}};
 const client={chainId,provider:{getChainId:async()=>chainId,invokeGetContractAddress:async()=>({value:{address:native}}),getHeadInfo:async()=>head,getTransactionsById:async()=>({transactions:[tx]}),getBlocks:async()=>[block]},reads:{token:{get_membership_purchase:async()=>({value:receipt}),get_membership_config:async()=>({value:{identity,native_token:native,quote_signer:address("own-signer"),treasury:address("treasury"),ai_treasury:address("ai-recipient"),version:1}})}}};
 const ledger=Object.assign(Object.create(ChainMemberLedger.prototype),{chainId,identity,contract,client}) as ChainMemberLedger;
 return {ledger,id,account,quote,ops,receipt,head,tx,block};
}
it("confirms only the exact irreversible native payment and membership receipt",async()=>{
 const f=fixture();expect(await f.ledger.confirm(f.account,f.id)).toMatchObject({state:"finalized",values:[f.receipt],pending:[]});
});
it("keeps a payment pending through finality and fork changes",async()=>{
 const f=fixture();f.head.last_irreversible_block="99";expect((await f.ledger.confirm(f.account,f.id)).state).toBe("pending");
 f.head.last_irreversible_block="100";f.tx.containing_blocks=["another-fork"];expect((await f.ledger.confirm(f.account,f.id)).state).toBe("pending");
});
it("rejects another account, altered quote, extra operations and reverted receipts",async()=>{
 const f=fixture();await expect(f.ledger.confirm(Signer.fromSeed("other-account").getAddress(),f.id)).rejects.toThrow("another purchase");
 f.quote.amount="2800000001";await expect(f.ledger.confirm(f.account,f.id)).rejects.toThrow("quote mismatch");f.quote.amount="2800000000";
 f.ops.push(f.ops[0]!);await expect(f.ledger.confirm(f.account,f.id)).rejects.toThrow("commitment mismatch");f.ops.pop();
 f.block.receipt.transaction_receipts[0]!.reverted=true;await expect(f.ledger.confirm(f.account,f.id)).rejects.toThrow("reverted");
});
