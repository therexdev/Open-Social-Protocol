/** Operator only: rotate or disable the delegate without redeploying contracts. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Contract, Transaction, utils, type TransactionJson } from "koilib";
import { claimsAbi } from "@osp/proto";
import { loadDeployment, ProtocolClient } from "@osp/sdk";
import { contractSigner, deployerSigner, networkFromArgs, parseArgs, providerFor, readDeployment, requireSeed, REPO_ROOT } from "./common.ts";
import { submitMeasured } from "./deployment-transactions.ts";
import { confirmDeploymentTransaction, requireFreshDeploymentHead } from "./deployment-confirmation.ts";

const args = parseArgs(process.argv.slice(2));
const {name:network,preset} = networkFromArgs(args), action = String(args.action ?? "simulate");
assert(["mainnet","harbinger"].includes(network));
assert(["simulate","apply","verify"].includes(action), "Choose simulate, apply or verify");
assert(typeof args.admin === "string", "Pass --admin <address> or --admin disabled");
const desired = args.admin === "disabled" ? "" : args.admin;
if (desired) assert.equal(utils.decodeBase58(desired).length,25,"Invalid admin address");
const raw = readDeployment(network); assert(raw,"Missing existing deployment");
const deployment = loadDeployment(raw), provider = providerFor(preset), client = new ProtocolClient({deployment,rpc:provider});
const chainId = await provider.getChainId(); assert.equal(chainId,deployment.chainId); assert.equal(chainId,preset.expectedChainId);
await requireFreshDeploymentHead(provider);
const relay = await client.reads.publications.get_claims_contract({});
assert(relay?.address && relay.admin_version === 1,"Install the admin correction upgrade first");
const game = new Contract({id:relay.address,abi:claimsAbi as never,provider});
const status = async () => { const s = (await game.functions.get_status!({})).result; assert(s?.admin_version === 1 && s.publications === deployment.contracts.publications.address); return s; };
if (action === "verify") {
  assert.equal((await status()).result_admin || "",desired,"Configured admin differs");
  console.log(`Result admin verified: ${desired || "disabled"}`);
} else {
  const owner = contractSigner(network,"claims",requireSeed(network),provider), payer = deployerSigner(preset,provider);
  assert.equal(owner.getAddress(),relay.address,"The original seed must derive the existing Claims account");
  const checkpointPath = join(REPO_ROOT,`deployment-progress/claims-admin-settings/${network}.json`);
  type Checkpoint = {chainId:string; contract:string; desired:string; transaction:TransactionJson; startBlock:number};
  let checkpoint:Checkpoint|undefined = existsSync(checkpointPath) ? JSON.parse(readFileSync(checkpointPath,"utf8")) : undefined;
  if (checkpoint) {
    assert.equal(checkpoint.chainId,chainId); assert.equal(checkpoint.contract,relay.address);
    assert.equal(checkpoint.desired,desired,"Finish the pending admin change with its original --admin value first");
    assert.equal(Transaction.computeTransactionId(checkpoint.transaction.header!),checkpoint.transaction.id);
  }
  if (!checkpoint && ((await status()).result_admin || "") === desired) {
    console.log(`Result admin already ${desired || "disabled"}`);
  } else if (action === "simulate") {
    if (checkpoint) console.log("A saved admin change is pending. Run apply with the same admin to check its status.");
    else {
      const op = await game.encodeOperation({name:"set_result_admin",args:desired ? {address:desired} : {}});
      const prepared = await client.prepare([op],{payer:payer.getAddress(),payee:owner.getAddress()});
      await submitMeasured(prepared,provider,[owner,payer],{dryRun:true,log:console.log});
      console.log(`Admin change simulation passed: ${desired || "disabled"}`);
    }
  } else {
    if (!checkpoint) {
      const op = await game.encodeOperation({name:"set_result_admin",args:desired ? {address:desired} : {}});
      const prepared = await client.prepare([op],{payer:payer.getAddress(),payee:owner.getAddress()});
      await submitMeasured(prepared,provider,[owner,payer],{log:console.log,beforeBroadcast:async transaction => {
        const head = await requireFreshDeploymentHead(provider);
        checkpoint = {chainId,contract:relay.address,desired,transaction,startBlock:Number(head.head_topology.height)};
        mkdirSync(dirname(checkpointPath),{recursive:true,mode:0o700});
        writeFileSync(checkpointPath+".tmp",JSON.stringify(checkpoint,null,2)+"\n",{mode:0o600,flush:true});
        renameSync(checkpointPath+".tmp",checkpointPath);
      }});
    } else {
      // Query the original transaction before any retry. Reuse exactly the same
      // nonce and signed bytes; never replace an unknown action.
      try { await confirmDeploymentTransaction(provider,checkpoint.transaction.id!,checkpoint.startBlock,{timeoutMs:5000}); }
      catch (e) {
        if (!(e instanceof Error) || !e.message.includes("is still unknown")) throw e;
        try { await provider.sendTransaction(checkpoint.transaction,true); } catch { console.log("Reconciling the saved admin change"); }
      }
    }
    assert(checkpoint);
    const confirmed = await confirmDeploymentTransaction(provider,checkpoint.transaction.id!,checkpoint.startBlock,{log:console.log});
    const deadline = Date.now()+600000;
    while (Number((await provider.getHeadInfo()).last_irreversible_block) < confirmed.blockNumber) {
      assert(Date.now()<deadline,"Keep the checkpoint and rerun to finish confirmation");
      await new Promise(r=>setTimeout(r,2500));
    }
    assert.equal((await status()).result_admin || "",desired,"Admin changed again; inspect the latest configuration");
    renameSync(checkpointPath,checkpointPath+"."+checkpoint.transaction.id+".confirmed");
    console.log(`Result admin is irreversible and verified: ${desired || "disabled"}`);
  }
}
