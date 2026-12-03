/** Deploy only the auxiliary chat_groups contract; never upload existing protocol contracts. */
import {Contract,Transaction,type TransactionJson} from "koilib";
import {readFileSync,existsSync,mkdirSync,writeFileSync,renameSync} from "node:fs";
import {dirname,join} from "node:path";
import {CHAT_GROUPS_ABI} from "@osp/sdk";
import {parseArgs,networkFromArgs,providerFor,deployerSigner,contractSigner,requireSeed,readDeployment,sha256Hex,REPO_ROOT,formatMana,type DeployedContract} from "./common.ts";
import {submitMeasured} from "./deployment-transactions.ts";
import {confirmDeploymentTransaction,requireFreshDeploymentHead} from "./deployment-confirmation.ts";
import {verifyUpload} from "./verify-upload.ts";
const args=parseArgs(process.argv.slice(2)),{name:network,preset}=networkFromArgs(args),action=String(args.action??"accounts");
if(!["accounts","simulate","deploy"].includes(action))throw Error("Use --action accounts, simulate or deploy");
const provider=providerFor(preset),payer=deployerSigner(preset,provider),signer=contractSigner(network,"chat_groups",requireSeed(network),provider);
console.log(`Chat group contract: ${signer.getAddress()}\nDeployment payer: ${payer.getAddress()}`);
if(action!=="accounts"){
  const chainId=await provider.getChainId();if(preset.expectedChainId&&chainId!==preset.expectedChainId)throw Error("Wrong chain. Nothing was deployed.");await requireFreshDeploymentHead(provider);
  const core=readDeployment(network),identity=core?.contracts.identity?.address;
  if(!core||core.chainId!==chainId||!identity)throw Error("The existing identity deployment is missing or on a different chain.");
  const dir=join(REPO_ROOT,"packages/contracts/build/release"),wasm=readFileSync(join(dir,"chat_groups.wasm")),abi=readFileSync(join(dir,"chat_groups.abi"),"utf8"),wasmSha256=sha256Hex(wasm),abiSha256=sha256Hex(Buffer.from(abi));
  const manifestFile=join(REPO_ROOT,`deployments/chat-groups/${network}.json`),progressFile=join(REPO_ROOT,`deployment-progress/chat-groups/${network}.json`);
  const write=(path:string,data:any)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path+".tmp",JSON.stringify(data,null,2)+"\n",{flush:true});renameSync(path+".tmp",path);};
  const previous=existsSync(manifestFile)?JSON.parse(readFileSync(manifestFile,"utf8")):undefined;
  if(previous&&(previous.contract!==signer.getAddress()||previous.chainId!==chainId||previous.identity!==identity))throw Error("Existing chat deployment does not match these keys and chain. Refusing replacement.");
  const contract=new Contract({id:signer.getAddress(),abi:CHAT_GROUPS_ABI as never,bytecode:wasm,provider,signer,options:{payer:payer.getAddress()}});
  let checkpoint=existsSync(progressFile)?JSON.parse(readFileSync(progressFile,"utf8")):undefined;
  const resuming=!!checkpoint;
  let entry:DeployedContract|undefined=previous?.upload;
  if(!checkpoint&&!entry){
    const nextOperations=[await contract.encodeOperation({name:"set_identity_contract",args:{address:identity}}),await contract.encodeOperation({name:"get_status",args:{}})];
    const prepared=await contract.deploy({abi,sendTransaction:false,signTransaction:false,nextOperations});
    const result=await submitMeasured(prepared.transaction as TransactionJson,provider,[signer,payer],{dryRun:action==="simulate",log:console.log,beforeBroadcast:async(tx,receipt)=>{
      const head=await requireFreshDeploymentHead(provider);checkpoint={address:signer.getAddress(),chainId,identity,txId:tx.id,transaction:tx,startBlock:head.head_topology.height,wasmSha256,abiSha256,rcUsed:String(receipt.rc_used)};write(progressFile,checkpoint);
    }});
    console.log(`Upload and initialization: ${formatMana(result.receipt.rc_used)}`);
    if(action==="simulate")console.log("Simulation passed. No transaction was broadcast.");
  }
  if(action==="deploy"){
    if(checkpoint&&!entry){
      if(checkpoint.address!==signer.getAddress()||checkpoint.chainId!==chainId||checkpoint.wasmSha256!==wasmSha256||checkpoint.abiSha256!==abiSha256)throw Error("Pending deployment uses different keys or bytecode. Reconcile its saved transaction before continuing.");
      if(resuming&&checkpoint.transaction){
        if(checkpoint.transaction.id!==checkpoint.txId||Transaction.computeTransactionId(checkpoint.transaction.header)!==checkpoint.txId)throw Error("The deployment checkpoint is damaged. Nothing was broadcast.");
        try{await provider.sendTransaction(checkpoint.transaction,true);}catch{console.log("Checking the saved transaction outcome; no new nonce or transaction was created.");}
      }
      const confirmed=await confirmDeploymentTransaction(provider,checkpoint.txId,Number(checkpoint.startBlock),{log:console.log});
      entry={address:signer.getAddress(),txId:checkpoint.txId,block:String(confirmed.blockNumber),wasmSha256,abiSha256,rcUsed:String(confirmed.receipt.rc_used)};
    }
    if(!entry||entry.wasmSha256!==wasmSha256||entry.abiSha256!==abiSha256||!await verifyUpload(provider,entry))throw Error("The deployed bytecode does not match this release. No automatic upgrade is permitted.");
    const deadline=Date.now()+600000;while(Number((await provider.getHeadInfo()).last_irreversible_block)<Number(entry.block)){if(Date.now()>deadline)throw Error("Waiting for irreversible confirmation. Rerun deploy to resume the saved checkpoint.");await new Promise(r=>setTimeout(r,2000));}
    const status=(await contract.functions.get_status!({})).result;if(Number(status?.version)!==1||status?.identity!==identity)throw Error("Chat contract initialization failed verification");
    write(manifestFile,{version:1,network,chainId,contract:signer.getAddress(),identity,rpc:preset.rpc,upload:entry,deployedAt:new Date().toISOString()});
    console.log(`Verified chat_groups deployment saved to ${manifestFile}. Existing protocol deployments were unchanged.`);
  }else if(entry)console.log("A chat deployment already exists; no transaction was prepared.");
}
