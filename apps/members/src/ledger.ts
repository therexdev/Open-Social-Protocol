import {ABIS} from "@osp/proto";
import { ProtocolClient,JsonRpcProvider,loadDeployment,type Deployment,type MembershipQuote,type MembershipPurchase,encode,decode,fromBase64url,toBase64url,resolveNativeToken } from "@osp/sdk";
export interface MemberConfig {identity:string;native_token:string;treasury:string;ai_treasury:string;quote_signer:string;version:number}
export interface MemberLedger {
 chainId:string;identity:string;contract:string;
 owner(account:string):Promise<string>;
 configuration():Promise<MemberConfig>;
 list(account:string):Promise<{values:MembershipPurchase[];timestamp:string}>;
 confirm(account:string,id:string):Promise<{state:"pending"|"finalized";values:MembershipPurchase[];pending:string[]}>;
}
export class ChainMemberLedger implements MemberLedger {
 readonly client:ProtocolClient;readonly chainId:string;readonly identity:string;readonly contract:string;
 constructor(deployment:Deployment,rpcUrls:string[]=deployment.rpc){
  this.chainId=deployment.chainId;this.identity=deployment.contracts.identity.address;this.contract=deployment.contracts.token.address;
  this.client=new ProtocolClient({deployment,rpc:new JsonRpcProvider(rpcUrls)});
 }
 async pin(){if(await this.client.provider.getChainId()!==this.chainId)throw Error("Open Social chain mismatch");}
 async owner(account:string){await this.pin();const value=await this.client.reads.identity.resolve_actor({account,capability:0});if(!value?.ok||!value.signer)throw Error("Open Social account owner is unavailable");return value.signer;}
 async configuration(){await this.pin();const c=(await this.client.reads.token.get_membership_config({}))?.value;if(!c||c.version!==1||c.identity!==this.identity)throw Error("Open Social membership configuration unavailable");if(c.native_token!==await resolveNativeToken(this.client))throw Error("Membership native token mismatch");return c as MemberConfig;}
 async list(account:string){await this.pin();return await this.client.reads.token.get_membership({account}) as {values:MembershipPurchase[];timestamp:string};}
 async confirm(account:string,id:string){
  await this.pin();const value=(await this.client.reads.token.get_membership_purchase({id:Buffer.from(id,"hex")}))?.value;
  const pending={state:"pending" as const,values:[] as MembershipPurchase[],pending:[id]};
  if(!value)return pending;
  if(value.quote.account!==account||value.quote.contract_id!==this.contract||Buffer.from(value.id).toString("hex")!==id)throw Error("Membership receipt belongs to another purchase");
  const provider=this.client.provider,txId="0x"+Buffer.from(value.transaction_id).toString("hex"),height=Number(value.block_height),head=await provider.getHeadInfo();
  if(!Number.isSafeInteger(height)||height<1||BigInt(head.last_irreversible_block)<BigInt(height))return pending;
  const tx=(await provider.getTransactionsById([txId])).transactions?.find(v=>v.transaction?.id===txId);
  if(!tx?.transaction||!tx.containing_blocks?.length)return pending;
  const q=value.quote,ops=tx.transaction.operations;
  if(!Buffer.from(q.chain_id).equals(Buffer.from(this.chainId,"base64url"))||Buffer.from(q.nonce).toString("hex")!==id||ops?.length!==3)throw Error("Membership payment commitment mismatch");
  const middle=ops[1]?.call_contract;
  if(!middle||middle.contract_id!==this.contract||middle.entry_point!==ABIS.token.methods.purchase_membership!.entry_point)throw Error("Membership payment operation mismatch");
  const decoded=decode("token.purchase_membership_arguments",fromBase64url(middle.args)) as unknown as {quote:MembershipQuote};
  if(!Buffer.from(encode("token.membership_quote",{...q})).equals(Buffer.from(encode("token.membership_quote",{...decoded.quote}))))throw Error("Membership payment quote mismatch");
  const cfg=await this.configuration(),approval=(amount?:string)=>toBase64url(encode("token.appreciation_native_approval",{owner:q.payer,spender:this.contract,...(amount===undefined?{}:{value:amount})}));
  const first=ops[0]?.call_contract,last=ops[2]?.call_contract,clear=approval(),explicitClear=toBase64url(Buffer.concat([Buffer.from(clear,"base64url"),Buffer.from([0x18,0])]));
  if(first?.contract_id!==cfg.native_token||first.entry_point!==0x74e21680||first.args!==approval(q.amount)||last?.contract_id!==cfg.native_token||last.entry_point!==0x74e21680||![clear,explicitClear].includes(last.args))throw Error("Membership native approval mismatch");
  const blocks=await provider.getBlocks(height,1,head.head_topology.id,{returnBlock:false,returnReceipt:true}),block=blocks[0];
  if(!block?.block_id||!tx.containing_blocks.includes(block.block_id)||String(block.block_height)!==String(height))return pending;
  const receipt=block.receipt?.transaction_receipts?.find(v=>v.id===txId);
  if(!receipt)return pending;if(receipt.reverted)throw Error("Membership payment reverted");
  return {state:"finalized" as const,values:[value],pending:[]};
 }
}
