/** Upgrade only the existing auxiliary chat_groups contract; retain all storage. */
import {Contract,Transaction,type TransactionJson} from "koilib";
import {readFileSync,existsSync,mkdirSync,writeFileSync,renameSync} from "node:fs";
import {dirname,join} from "node:path";
import {CHAT_GROUPS_ABI} from "@osp/sdk";
import {parseArgs,networkFromArgs,providerFor,deployerSigner,contractSigner,requireSeed,sha256Hex,REPO_ROOT,type DeployedContract} from "./common.ts";
import {submitMeasured} from "./deployment-transactions.ts";
import {confirmDeploymentTransaction,requireFreshDeploymentHead} from "./deployment-confirmation.ts";
import {verifyUpload} from "./verify-upload.ts";
const args=parseArgs(process.argv.slice(2)),{name:network,preset}=networkFromArgs(args),action=String(args.action??"simulate");
if(network!=="mainnet"||!["simulate","upgrade"].includes(action))throw Error("Use --network mainnet --action simulate or upgrade");
const manifest=JSON.parse(readFileSync(join(REPO_ROOT,"deployments/chat-groups/mainnet.json"),"utf8"));
const EXPECTED="1J7FY3j9vWRXBF4yUrtPNoDnJWAWdBXXci",IDENTITY="14Cd94zpxDJdozDhRR6h7aoPyjmDSEbV7y";
const provider=providerFor(preset),signer=contractSigner(network,"chat_groups",requireSeed(network),provider),payer=deployerSigner(preset,provider);
if(signer.getAddress()!==EXPECTED||manifest.contract!==EXPECTED||manifest.identity!==IDENTITY)throw Error("The backup seed does not derive the existing chat contract. Nothing was uploaded.");
const chain=await provider.getChainId();if(chain!==manifest.chainId||chain!==preset.expectedChainId)throw Error("Wrong network. Nothing was uploaded.");await requireFreshDeploymentHead(provider);
const dir=join(REPO_ROOT,"packages/contracts/build/release"),wasm=readFileSync(join(dir,"chat_groups.wasm")),abi=readFileSync(join(dir,"chat_groups.abi"),"utf8"),wasmSha256=sha256Hex(wasm),abiSha256=sha256Hex(Buffer.from(abi));
const contract=new Contract({id:EXPECTED,abi:CHAT_GROUPS_ABI as never,bytecode:wasm,provider,signer,options:{payer:payer.getAddress()}});
const path=join(REPO_ROOT,"deployment-progress/chat-discovery/mainnet.json");
const write=(data:any)=>{mkdirSync(dirname(path),{recursive:true,mode:0o700});writeFileSync(path+".tmp",JSON.stringify(data,null,2)+"\n",{mode:0o600,flush:true});renameSync(path+".tmp",path);};
let checkpoint=existsSync(path)?JSON.parse(readFileSync(path,"utf8")):undefined;
const resuming=!!checkpoint;
const status=(await contract.functions.get_status!({})).result;
if(!status||status.identity!==IDENTITY||![1,2].includes(Number(status.version)))throw Error("Existing chat contract identity/version did not match. Nothing was uploaded.");
if(checkpoint&&(checkpoint.address!==EXPECTED||checkpoint.chainId!==chain||checkpoint.wasmSha256!==wasmSha256||checkpoint.abiSha256!==abiSha256))throw Error("A different upgrade is pending. Preserve the checkpoint and reconcile it before continuing.");
if(!checkpoint){
  if(Number(status.version)!==1||!await verifyUpload(provider,manifest.upload))throw Error("Existing chat deployment changed. Review it before attempting an upgrade.");
  console.log(`Verified existing chat contract ${EXPECTED}; public deployment payer ${payer.getAddress()}. Group storage and identity stay in place.`);
  // Upload only. Never call configuration setters or replace any other contract.
  const prepared=await contract.deploy({abi,sendTransaction:false,signTransaction:false,nextOperations:[await contract.encodeOperation({name:"get_status",args:{}})]});
  await submitMeasured(prepared.transaction as TransactionJson,provider,[signer,payer],{dryRun:action==="simulate",log:console.log,beforeBroadcast:async(transaction,receipt)=>{
    const head=await requireFreshDeploymentHead(provider);checkpoint={address:EXPECTED,chainId:chain,txId:transaction.id,transaction,startBlock:head.head_topology.height,wasmSha256,abiSha256,rcUsed:String(receipt.rc_used)};write(checkpoint);
  }});
  if(action==="simulate"){console.log("Upgrade simulation passed. No transaction was broadcast.");process.exit(0);}
}
if(action==="simulate"){console.log("An upgrade checkpoint already exists. Use upgrade to resume the exact signed transaction.");process.exit(0);}
if(resuming&&!checkpoint.confirmed){
  if(checkpoint.transaction?.id!==checkpoint.txId||Transaction.computeTransactionId(checkpoint.transaction.header)!==checkpoint.txId)throw Error("Invalid saved transaction. Nothing was broadcast.");
  try{await provider.sendTransaction(checkpoint.transaction,true);}catch{console.log("Reconciling the saved transaction; no new nonce was created.");}
}
let entry:DeployedContract=checkpoint.confirmed;
if(!entry){const confirmed=await confirmDeploymentTransaction(provider,checkpoint.txId,Number(checkpoint.startBlock),{log:console.log});entry={address:EXPECTED,txId:checkpoint.txId,block:String(confirmed.blockNumber),wasmSha256,abiSha256,rcUsed:String(confirmed.receipt.rc_used)};checkpoint.confirmed=entry;write(checkpoint);}
if(!await verifyUpload(provider,entry))throw Error("The upgrade bytecode or receipt did not match. Preserve the checkpoint.");
const deadline=Date.now()+600000;
while(Number((await provider.getHeadInfo()).last_irreversible_block)<Number(entry.block)){if(Date.now()>deadline)throw Error("Confirmation is taking longer. Rerun this exact release to resume.");await new Promise(r=>setTimeout(r,2000));}
const after=(await contract.functions.get_status!({})).result;if(after?.version!==2||after?.identity!==IDENTITY)throw Error("Upgrade status did not match expected version and identity.");
console.log("Verified chat-group version 2. Existing groups and permissions are preserved. Restart the upgraded chat service to enable discovery.");
