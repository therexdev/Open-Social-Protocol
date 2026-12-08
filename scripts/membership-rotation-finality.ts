import {openSync,writeFileSync,fsyncSync,closeSync,renameSync,unlinkSync} from "node:fs";
import {dirname} from "node:path";
import {randomUUID} from "node:crypto";
import type {ProviderInterface,TransactionReceipt} from "koilib";

/** Persist the exact signed upgrade before any broadcast, including a restart. */
export function saveRotationCheckpoint(file:string,value:unknown){
 const temp=file+"."+randomUUID()+".tmp",fd=openSync(temp,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify(value,null,2)+"\n");fsyncSync(fd);}finally{closeSync(fd);}
 try{renameSync(temp,file);const dir=openSync(dirname(file),"r");try{fsyncSync(dir);}finally{closeSync(dir);}}
 finally{try{unlinkSync(temp);}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}}
}
/** Canonical inclusion alone is insufficient for changing production authority. */
export async function irreversibleRotation(provider:Pick<ProviderInterface,"getHeadInfo"|"getBlocks">,txId:string,height:number,options:{now?:()=>number;sleep?:(ms:number)=>Promise<void>;timeoutMs?:number;log?:(message:string)=>void}={}):Promise<TransactionReceipt>{
 const now=options.now??Date.now,sleep=options.sleep??(ms=>new Promise(r=>setTimeout(r,ms))),deadline=now()+(options.timeoutMs??600000);
 while(now()<deadline){
  const head=await provider.getHeadInfo();
  if(BigInt(head.last_irreversible_block)>=BigInt(height)){
   const block=(await provider.getBlocks(height,1,head.head_topology.id,{returnBlock:false,returnReceipt:true}))[0],receipt=block?.receipt?.transaction_receipts?.find(r=>r.id===txId);
   if(!block?.block_id||String(block.block_height)!==String(height)||!receipt||receipt.rpc_error)throw Error("Signer upgrade no longer has its canonical receipt; preserve the checkpoint and reconcile");
   if(receipt.reverted)throw Error("Signer upgrade reverted; preserve the checkpoint and review the receipt");return receipt;
  }
  options.log?.(`Signer upgrade included at ${height}; waiting for irreversible block ${head.last_irreversible_block}`);
  await sleep(Math.min(2000,Math.max(0,deadline-now())));
 }
 throw Error("Signer upgrade finality is still unknown; keep the signed checkpoint and resume it before another upgrade");
}
