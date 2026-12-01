// Upload and activate memberships alongside the existing OSAT appreciation state.
// Requires the existing mainnet contract seed and deployer WIF in the environment.
// Default: simulation only. --execute broadcasts; never purchases memberships or credits.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Contract, utils, type TransactionJson } from "koilib";
import { ABIS } from "@osp/proto";
import { loadDeployment, ProtocolClient, resolveNativeToken } from "@osp/sdk";
import { contractSigner, deployerSigner, REPO_ROOT, DEPLOYMENT_PROGRESS_DIR, networkFromArgs, parseArgs, providerFor, readContractArtifacts, readDeployment, requireSeed, writeDeployment, type DeployedContract } from "./common.ts";
import { submitMeasured } from "./deployment-transactions.ts";
import { confirmDeploymentTransaction, requireFreshDeploymentHead } from "./deployment-confirmation.ts";
import { verifyUpload } from "./verify-upload.ts";

const args = parseArgs(process.argv.slice(2)), { name: network, preset } = networkFromArgs(args);
const raw = readDeployment(network);
assert(raw, "Deploy the social protocol first");
const deployment = loadDeployment(raw), provider = providerFor(preset);
assert.equal(await provider.getChainId(), deployment.chainId, "RPC chain mismatch");
assert.equal(deployment.economy, "token-free", "Appreciation is independent of the legacy reward economy");
const owner = contractSigner(network, "token", requireSeed(network), provider), payer = deployerSigner(preset, provider);
assert.equal(owner.getAddress(), deployment.contracts.token.address, "Seed does not match the reserved token account");
assert.notEqual(owner.getAddress(), payer.getAddress(), "Reserve account must not pay deployment Mana");
const defaultsPath = join(REPO_ROOT,"deployments","memberships",`${network}.json`);
const defaults = existsSync(defaultsPath) ? JSON.parse(readFileSync(defaultsPath,"utf8")) : {};
const configuration = {
  identity: deployment.contracts.identity.address,
  native_token: await resolveNativeToken(new ProtocolClient({deployment,rpc:provider})),
  treasury: args.treasury ?? defaults.treasury,
  ai_treasury: args["ai-treasury"] ?? defaults.ai_treasury,
  quote_signer: args["quote-signer"] ?? defaults.quote_signer,
  version: 1,
};
for (const key of ["treasury", "ai_treasury", "quote_signer"] as const) assert(typeof configuration[key] === "string" && utils.isChecksumAddress(configuration[key] as string), `Provide a valid ${key} address`);
assert(deployment.appreciation, "Activate OSAT appreciation before memberships");
assert.notEqual(configuration.treasury,owner.getAddress(),"Membership revenue cannot enter the OSAT reserve");
assert.notEqual(configuration.ai_treasury,owner.getAddress(),"KAI revenue cannot enter the OSAT reserve");
const artifact = readContractArtifacts("token"), checkpointPath = join(DEPLOYMENT_PROGRESS_DIR, `${network}-memberships.json`);
const contract = new Contract({ id: owner.getAddress(), abi: ABIS.token as never, bytecode: new Uint8Array(artifact.wasm), signer: owner, provider, options: { payer: payer.getAddress() } });
const publish = async (entry: DeployedContract) => {
  assert(await verifyUpload(provider, entry), "Upload receipt or contract metadata did not verify");
  const config = (await contract.functions.get_membership_config!({})).result as {value?: typeof configuration};
  assert.deepEqual(config.value,configuration,"Membership configuration did not verify");
  raw.contracts.token = entry; raw.memberships = true;
  writeDeployment(raw);
  console.log(`Memberships activated at ${entry.address}. Existing OSAT balances and reserves preserved.`);
};
interface SavedUpload { entry: Omit<DeployedContract, "block">; startBlock: string; transaction: TransactionJson; completed?: boolean; }
const saved: SavedUpload | undefined = existsSync(checkpointPath) ? JSON.parse(readFileSync(checkpointPath, "utf8")) : undefined;
if (saved && !saved.completed) {
  assert.equal(saved.entry.address, owner.getAddress(), "Saved upload belongs to a different account");
  const included = await confirmDeploymentTransaction(provider, saved.entry.txId, Number(saved.startBlock), { log: console.log });
  await publish({ ...saved.entry, block: String(included.blockNumber) });
  writeFileSync(checkpointPath, JSON.stringify({ ...saved, completed: true }, null, 2) + "\n");
} else {
  const nextOperations = deployment.memberships ? [] : [await contract.encodeOperation({name:"init_memberships",args:{value:configuration}})];
  if(deployment.memberships) {
    const current=(await contract.functions.get_membership_config!({})).result as {value?: typeof configuration};
    assert.deepEqual(current.value,configuration,"Refusing to alter an activated membership configuration");
  }
  // Contract-account upload authority remains enabled. Social resource contracts
  // continue in token-free mode, and the reserve never serves as the Mana payer.
  const prepared = await contract.deploy({ abi: artifact.abi, sendTransaction: false, signTransaction: false, nextOperations });
  const result = await submitMeasured(prepared.transaction as TransactionJson, provider, [owner, payer], {
    dryRun: args.execute !== true, log: console.log,
    beforeBroadcast: async transaction => {
      const head = await requireFreshDeploymentHead(provider);
      mkdirSync(DEPLOYMENT_PROGRESS_DIR, { recursive: true });
      const entry = { address: owner.getAddress(), txId: transaction.id!, wasmSha256: artifact.wasmSha256, abiSha256: artifact.abiSha256, rcUsed: "0" };
      writeFileSync(checkpointPath, JSON.stringify({ entry, startBlock: head.head_topology.height, transaction } satisfies SavedUpload, null, 2) + "\n");
    },
  });
  if (args.execute !== true) console.log("Simulation passed. Use --execute to activate memberships.");
  else {
    const pending = JSON.parse(readFileSync(checkpointPath, "utf8")) as SavedUpload;
    const included = await confirmDeploymentTransaction(provider, result.transaction.id!, Number(pending.startBlock), { log: console.log });
    await publish({ ...pending.entry, block: String(included.blockNumber), rcUsed: String(result.receipt.rc_used ?? "0") });
    writeFileSync(checkpointPath, JSON.stringify({ ...pending, completed: true }, null, 2) + "\n");
  }
}
