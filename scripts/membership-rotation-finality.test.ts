import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,statSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {irreversibleRotation,saveRotationCheckpoint} from "./membership-rotation-finality.ts";
test("signer activation waits for irreversible canonical receipt",async()=>{
 let now=0,lib=9;const receipt={id:"signed-upgrade",rc_used:"12345"};
 const provider={getHeadInfo:async()=>({last_irreversible_block:String(lib),head_topology:{id:"canonical-head"}}),getBlocks:async()=>[{block_id:"canonical-block",block_height:"10",receipt:{transaction_receipts:[receipt]}}]};
 const result=await irreversibleRotation(provider as never,receipt.id,10,{now:()=>now,sleep:async ms=>{now+=ms;lib=10;}});assert.equal(result,receipt);assert(now>0);
 provider.getBlocks=async()=>[{block_id:"another-fork",block_height:"10",receipt:{transaction_receipts:[]}}];
 await assert.rejects(irreversibleRotation(provider as never,receipt.id,10),/canonical receipt/);
});
test("uncertain finality preserves the exact protected checkpoint",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"osp-rotation-"));try{
  const file=join(dir,"checkpoint.json"),value={transaction:{id:"exact-id",signatures:["test-signature"]},completed:false};saveRotationCheckpoint(file,value);
  assert.deepEqual(JSON.parse(readFileSync(file,"utf8")),value);assert.equal(statSync(file).mode&0o777,0o600);
  let now=0;await assert.rejects(irreversibleRotation({getHeadInfo:async()=>({last_irreversible_block:"9"})} as never,"exact-id",10,{now:()=>now,sleep:async ms=>{now+=ms;},timeoutMs:20}),/finality is still unknown/);
  assert.deepEqual(JSON.parse(readFileSync(file,"utf8")),value);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
