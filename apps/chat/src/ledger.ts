import { Contract, Signer, Transaction,type TransactionJson } from "koilib";
import { CHAT_GROUPS_ABI, JsonRpcProvider, chatRecordMatches, chatCommandDigest, fromBase64url, toBase64url, assertNotReverted,assertReceiptKnown,type ChatGroup } from "@osp/sdk";
export interface ChatLedger {
  chainId:string; contract:string;
  registered(account:string):Promise<boolean>;
  record(id:string):Promise<any>;
  apply(job:AdminJob, checkpoint:(txId:string,transaction?:TransactionJson)=>void):Promise<void>;
}
export interface AdminJob { actor:string; group:ChatGroup; statement:string; signature:string; txId?:string; transaction?:TransactionJson;createdAt:number }
export class KoinosChatLedger implements ChatLedger {
  readonly provider:JsonRpcProvider; readonly groups:Contract; readonly identity:Contract; readonly payer:Signer;
  private tail:Promise<unknown>=Promise.resolve();
  private identities=new Map<string,{time:number;valid:boolean}>();
  constructor(readonly chainId:string,readonly contract:string,rpc:string[],identityAddress:string,identityAbi:any,wif:string){
    this.provider=new JsonRpcProvider(rpc);this.payer=Signer.fromWif(wif);this.payer.provider=this.provider;
    this.groups=new Contract({id:contract,abi:CHAT_GROUPS_ABI as never,provider:this.provider,signer:this.payer});
    this.identity=new Contract({id:identityAddress,abi:identityAbi,provider:this.provider});
  }
  async ready(){
    if(await this.provider.getChainId()!==this.chainId)throw Error("Chat service RPC is on the wrong chain");
    const {result}=await this.groups.functions.get_status!({});
    if(Number(result?.version)!==1 || result?.identity!==this.identity.getId())throw Error("Deploy and initialize the chat_groups contract before starting this service");
  }
  async registered(account:string){
    const cached=this.identities.get(account);if(cached&&Date.now()-cached.time<30_000)return cached.valid;
    const {result}=await this.identity.functions.resolve_actor!({account,capability:0});
    const valid=!!result?.ok&&result?.signer===account;
    if(this.identities.size>20000)this.identities.clear();this.identities.set(account,{time:Date.now(),valid});return valid;
  }
  async record(id:string){const {result}=await this.groups.functions.get_group!({id});return result?.value;}
  async apply(job:AdminJob,checkpoint:(txId:string,transaction?:TransactionJson)=>void):Promise<void>{
    const work=this.tail.catch(()=>{}).then(async()=>{
      const expected={...job.group,revision:job.group.revision+1};
      const digest=toBase64url(chatCommandDigest(fromBase64url(job.statement)));
      let current=await this.record(job.group.id);
      if(current&&current.command_hash!==digest&&Number(current.revision)>job.group.revision)throw Error("Group changed on chain. Reload before applying these settings.");
      if(current?.command_hash!==digest){
        if(job.txId){
          // A saved broadcast might still be pending. Never replace it with a new nonce.
          if(job.transaction){
            try{const sent=await this.provider.sendTransaction(job.transaction,true);assertReceiptKnown(job.transaction,sent.receipt);assertNotReverted(job.transaction,sent.receipt);}
            catch{/* Lost ACK, duplicate and already-mined responses reconcile below using the signed command hash. */}
          }
          await this.waitForRecord(job,digest);
        }else{
          const op=(await this.groups.functions.apply!({statement:job.statement,signature:job.signature},{onlyOperation:true})).operation!;
          const tx=new Transaction({signer:this.payer,provider:this.provider,options:{payer:this.payer.getAddress()},transaction:{operations:[op]}});
          await tx.prepare();await tx.sign();
          const simulated=await this.provider.sendTransaction(tx.transaction,false);assertReceiptKnown(tx.transaction,simulated.receipt);assertNotReverted(tx.transaction,simulated.receipt);
          const measured=BigInt(simulated.receipt.rc_used),available=BigInt(await this.provider.getAccountRc(this.payer.getAddress()));
          if(measured>available||!available)throw Error("The chat payer needs more Mana to save group settings.");
          const limit=(measured*110n+99n)/100n+10000n;tx.transaction.header!.rc_limit=String(limit<available?limit:available);tx.transaction.id=Transaction.computeTransactionId(tx.transaction.header!);tx.transaction.signatures=[];await tx.sign();
          checkpoint(tx.transaction.id!,tx.transaction);
          const sent=await tx.send();assertReceiptKnown(tx.transaction,sent);assertNotReverted(tx.transaction,sent);
          await this.waitForRecord(job,digest);
        }
      }
      current=await this.record(job.group.id);
      if(!current||current.command_hash!==digest||!await chatRecordMatches(expected,current))throw Error("Group configuration did not match its chain record");
      // Grants take effect only after irreversibility; relay blocks the group while changing permissions.
      const deadline=Date.now()+240000;
      while(BigInt((await this.provider.getHeadInfo()).last_irreversible_block)<BigInt(current.block)){
        if(Date.now()>deadline)throw Error("Group confirmation is taking longer than expected");
        await new Promise(r=>setTimeout(r,2000));
      }
    });this.tail=work;return work;
  }
  private async waitForRecord(job:AdminJob,digest:string){
    const end=Date.now()+120000;
    while(Date.now()<end){const record=await this.record(job.group.id);if(record?.command_hash===digest)return;await new Promise(r=>setTimeout(r,1500));}
    throw Error("Group transaction is still awaiting confirmation");
  }
}
