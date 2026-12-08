// Open Social owner-authorized contract upgrade and signer rotation.
// Default: simulation. Keys remain on the operator's Open Social machine.
import assert from "node:assert/strict";
import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {Contract,utils,type TransactionJson} from "koilib";
import {ABIS} from "@osp/proto";
import {loadDeployment} from "@osp/sdk";
import {contractSigner,deployerSigner,REPO_ROOT,DEPLOYMENT_PROGRESS_DIR,networkFromArgs,parseArgs,providerFor,readContractArtifacts,readDeployment,requireSeed,writeDeployment,type DeployedContract} from "./common.ts";
import {submitMeasured} from "./deployment-transactions.ts";
import {confirmDeploymentTransaction,requireFreshDeploymentHead} from "./deployment-confirmation.ts";
import {verifyUpload} from "./verify-upload.ts";
import {saveRotationCheckpoint,irreversibleRotation} from "./membership-rotation-finality.ts";
if(process.argv.includes("--help")){console.log("Rotate Open Social membership authority: --network mainnet --quote-signer PUBLIC_ADDRESS [--execute]. Default is simulation; existing contract seed and deployment payer stay on the operator machine.");process.exit(0);}
const args=parseArgs(process.argv.slice(2)),{name:network,preset}=networkFromArgs(args),raw=readDeployment(network);
assert(raw?.memberships,"Existing paid memberships must already be activated");
const deployment=loadDeployment(raw),provider=providerFor({...preset,rpc:network==="mainnet"?["https://api.koinos.io","https://api.koinosblocks.com"]:preset.rpc});
assert.equal(await provider.getChainId(),deployment.chainId,"Open Social chain mismatch");
const next=args["quote-signer"];assert(typeof next==="string"&&utils.isChecksumAddress(next),"Provide the dedicated Open Social service's public --quote-signer address");
assert.notEqual(next,"1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K","KAI's credit verifier must not sign Open Social memberships");
const owner=contractSigner(network,"token",requireSeed(network),provider),payer=deployerSigner(preset,provider);
assert.equal(owner.getAddress(),deployment.contracts.token.address,"Existing contract seed does not match Open Social token address");assert.notEqual(owner.getAddress(),payer.getAddress(),"Use a separate deployment Mana payer");
const artifact=readContractArtifacts("token"),contract=new Contract({id:owner.getAddress(),abi:ABIS.token as never,bytecode:new Uint8Array(artifact.wasm),signer:owner,provider,options:{payer:payer.getAddress()}});
const current=(await contract.functions.get_membership_config!({})).result as {value?:Record<string,unknown>};assert(current.value,"Read existing membership configuration first");
const expected={...current.value,quote_signer:next};
const checkpoint=join(DEPLOYMENT_PROGRESS_DIR,`${network}-membership-signer.json`);
type Saved={entry:Omit<DeployedContract,"block">;startBlock:string;nextSigner:string;expected:Record<string,unknown>;transaction:TransactionJson;completed?:boolean};
const saved:Saved|undefined=existsSync(checkpoint)?JSON.parse(readFileSync(checkpoint,"utf8")):undefined;
async function finish(value:Saved){
 assert.equal(value.nextSigner,next,"Saved signer rotation targets a different public key");
 const included=await confirmDeploymentTransaction(provider,value.entry.txId,Number(value.startBlock),{log:console.log});
 const receipt=await irreversibleRotation(provider,value.entry.txId,included.blockNumber,{log:console.log});
 const entry={...value.entry,block:String(included.blockNumber),rcUsed:String(receipt.rc_used)};assert(await verifyUpload(provider,entry),"Contract upgrade metadata did not verify");
 const observed=(await contract.functions.get_membership_config!({})).result as {value?:Record<string,unknown>};assert.deepEqual(observed.value,value.expected,"Membership configuration changed beyond the requested signer");
 raw!.contracts.token=entry;writeDeployment(raw!);writeFileSync(join(REPO_ROOT,"deployments","memberships",`${network}.json`),JSON.stringify(observed.value,null,2)+"\n");
 saveRotationCheckpoint(checkpoint,{...value,completed:true});
 console.log(`Open Social membership quote signer rotated to ${next}. Existing balances, membership receipts, schedules and treasuries preserved.`);
}
if(saved&&!saved.completed){
 assert.equal(saved.nextSigner,next,"Saved signer rotation targets a different public key");
 if(args.execute===true){
  try{await provider.sendTransaction(saved.transaction,true);}catch{console.log("Saved transaction submission is uncertain; reconciling its exact ID without a new signature or nonce.");}
 }
 await finish(saved);
}
else if(current.value.quote_signer===next)console.log("The requested Open Social signer is already active; no transaction sent.");
else{
 const rotate=await contract.encodeOperation({name:"set_membership_quote_signer",args:{quote_signer:next}});
 const prepared=await contract.deploy({abi:artifact.abi,sendTransaction:false,signTransaction:false,nextOperations:[rotate]});
 await submitMeasured(prepared.transaction as TransactionJson,provider,[owner,payer],{dryRun:args.execute!==true,log:console.log,beforeBroadcast:async (transaction,simulation)=>{
  const head=await requireFreshDeploymentHead(provider);mkdirSync(DEPLOYMENT_PROGRESS_DIR,{recursive:true});
  const value:Saved={entry:{address:owner.getAddress(),txId:transaction.id!,wasmSha256:artifact.wasmSha256,abiSha256:artifact.abiSha256,rcUsed:String(simulation.rc_used)},startBlock:head.head_topology.height,nextSigner:next,expected,transaction};
  saveRotationCheckpoint(checkpoint,value);
 }});
 if(args.execute===true)await finish(JSON.parse(readFileSync(checkpoint,"utf8")) as Saved);else console.log("Signer rotation simulation passed. Review it, then use --execute to broadcast.");
}
