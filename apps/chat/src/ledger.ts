import { Contract, Signer, Transaction,type TransactionJson } from "koilib";
import { CHAT_GROUPS_ABI, JsonRpcProvider, SponsorClient, chatRecordMatches, chatCommandDigest, fromBase64url, toBase64url, assertNotReverted,assertReceiptKnown,type ChatGroup } from "@osp/sdk";
export interface ChatLedger {
  funding?: "shared-sponsor" | "dedicated";
  contractVersion?:number; admissionAuthority?:string; signAdmission?:(statement:Uint8Array)=>Promise<string>;
  chainId:string; contract:string;
  registered(account:string):Promise<boolean>;
  record(id:string):Promise<any>;
  apply(job:AdminJob, checkpoint:(txId:string,transaction?:TransactionJson)=>void):Promise<void>;
}
export interface AdminJob { actor:string; group:ChatGroup; statement:string; signature:string; admissionSignature?:string; txId?:string; transaction?:TransactionJson;createdAt:number }
export class KoinosChatLedger implements ChatLedger {
  readonly provider:JsonRpcProvider; readonly groups:Contract; readonly identity:Contract; readonly payer:Signer;
  contractVersion=1;
  get admissionAuthority(){return this.payer.getAddress();}
  async signAdmission(statement:Uint8Array){return toBase64url(await this.payer.signHash(chatCommandDigest(statement)));}
  private tail:Promise<unknown>=Promise.resolve();
  private identities=new Map<string,{time:number;valid:boolean}>();
  readonly sponsor?: SponsorClient;
  get funding(): "shared-sponsor" | "dedicated" { return this.sponsor ? "shared-sponsor" : "dedicated"; }
  constructor(readonly chainId:string,readonly contract:string,rpc:string[],identityAddress:string,identityAbi:any,wif:string,sponsorUrl?:string){
    this.provider=new JsonRpcProvider(rpc);this.payer=Signer.fromWif(wif);this.payer.provider=this.provider;
    if(sponsorUrl)this.sponsor=new SponsorClient({endpoint:sponsorUrl,expectedChainId:chainId});
    this.groups=new Contract({id:contract,abi:CHAT_GROUPS_ABI as never,provider:this.provider,signer:this.payer});
    this.identity=new Contract({id:identityAddress,abi:identityAbi,provider:this.provider});
  }
  async ready(){
    if(await this.provider.getChainId()!==this.chainId)throw Error("Chat service RPC is on the wrong chain");
    const {result}=await this.groups.functions.get_status!({});
    if(![1,2].includes(Number(result?.version)) || result?.identity!==this.identity.getId())throw Error("Deploy and initialize the chat_groups contract before starting this service");
    this.contractVersion=Number(result!.version);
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
            try{
              const signers=await Signer.recoverAddresses(job.transaction);
              const needsSponsor=job.transaction.header?.payer!==this.payer.getAddress()&&!signers.includes(job.transaction.header?.payer??"");
              const sent=needsSponsor&&this.sponsor?await this.sponsor.sponsor(job.transaction):await this.provider.sendTransaction(job.transaction,true);
              checkpoint(job.txId,sent.transaction);assertReceiptKnown(job.transaction,sent.receipt);assertNotReverted(job.transaction,sent.receipt);
            }
            catch{/* Lost ACK, duplicate and already-mined responses reconcile below using the signed command hash. */}
          }
          await this.waitForRecord(job,digest);
        }else if(this.sponsor){
          const op=(await this.groups.functions.apply!({statement:job.statement,signature:job.signature,...(job.admissionSignature&&{admission_signature:job.admissionSignature})},{onlyOperation:true})).operation!;
          const unsigned=await this.sponsor.prepare(this.payer.getAddress(),[op]);
          const transaction=await this.payer.signTransaction(unsigned);
          // Persist the exact relay-signed transaction before any broadcast. The
          // relay owns its nonce, but needs no KOIN and never gets the sponsor key.
          checkpoint(transaction.id!,transaction);
          const sent=await this.sponsor.sponsor(transaction);
          checkpoint(transaction.id!,sent.transaction);
          assertReceiptKnown(transaction,sent.receipt);assertNotReverted(transaction,sent.receipt);
          await this.waitForRecord(job,digest);
        }else{
          const payer=this.payer.getAddress();
          const readBudget=async()=>{
            const value=await this.provider.getAccountRc(payer);
            if(!/^\d+$/.test(String(value))||BigInt(value)>0xffffffffffffffffn)throw Error("The chat payer's Mana could not be read. Please retry.");
            const available=BigInt(value);
            // A protobuf zero is reported by Koinos as a missing rc_limit field.
            // Check before signing or simulating, not only after simulation.
            if(available===0n)throw Error(`Group creation is waiting for the chat service's Mana. Fund its dedicated payer (${payer}) with KOIN, then retry. Your account does not need to pay.`);
            return available;
          };
          const budget=await readBudget();
          const op=(await this.groups.functions.apply!({statement:job.statement,signature:job.signature,...(job.admissionSignature&&{admission_signature:job.admissionSignature})},{onlyOperation:true})).operation!;
          const tx=new Transaction({signer:this.payer,provider:this.provider,options:{payer},transaction:{operations:[op]}});
          await tx.prepare({chainId:this.chainId,rcLimit:budget.toString()});await tx.sign();
          const simulated=await this.provider.sendTransaction(tx.transaction,false);assertReceiptKnown(tx.transaction,simulated.receipt);assertNotReverted(tx.transaction,simulated.receipt);
          if(!/^\d+$/.test(String(simulated.receipt.rc_used??"")))throw Error("Group simulation returned no measured Mana usage. Please retry.");
          const measured=BigInt(simulated.receipt.rc_used),available=await readBudget();
          if(measured>available||!available)throw Error("The chat payer needs more Mana to save group settings.");
          const limit=(measured*110n+99n)/100n+10000n;tx.transaction.header!.rc_limit=String(limit<available?limit:available);tx.transaction.id=Transaction.computeTransactionId(tx.transaction.header!);tx.transaction.signatures=[];await tx.sign();
          checkpoint(tx.transaction.id!,tx.transaction);
          const sent=await tx.send();assertReceiptKnown(tx.transaction,sent);assertNotReverted(tx.transaction,sent);
          await this.waitForRecord(job,digest);
        }
      }
      current=await this.record(job.group.id);
      if(!current||current.command_hash!==digest||!await chatRecordMatches(expected,current))throw Error("Group configuration did not match its chain record");
      // Grants take effect only after irreversibility; existing authorized members
      // continue messaging using the intersection of old and pending recipients.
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
