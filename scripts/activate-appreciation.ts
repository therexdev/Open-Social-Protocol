// Upload and initialize the upgradeable OSAT appreciation contract atomically.
// Requires the existing mainnet contract seed and deployer WIF in the environment.
// Default: simulation only. --execute broadcasts; never purchases or redeems tokens.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Contract, utils, type TransactionJson } from "koilib";
import { ABIS } from "@osp/proto";
import { loadDeployment, ProtocolClient, resolveNativeToken } from "@osp/sdk";
import { contractSigner, deployerSigner, DEPLOYMENT_PROGRESS_DIR, networkFromArgs, parseArgs, providerFor, readContractArtifacts, readDeployment, requireSeed, writeDeployment, type DeployedContract } from "./common.ts";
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
const artifact = readContractArtifacts("token"), checkpointPath = join(DEPLOYMENT_PROGRESS_DIR, `${network}-appreciation.json`);
const client = new ProtocolClient({ deployment, rpc: provider });
const native = await resolveNativeToken(client);
const contract = new Contract({ id: owner.getAddress(), abi: ABIS.token as never, bytecode: new Uint8Array(artifact.wasm), signer: owner, provider, options: { payer: payer.getAddress() } });
const publish = async (entry: DeployedContract) => {
  assert(await verifyUpload(provider, entry), "Upload receipt or contract metadata did not verify");
  const config = (await contract.functions.get_appreciation_config!({})).result as { value?: { version: number; identity: string; publications: string; native_token: string } };
  assert.equal(config.value?.version, 1, "Appreciation initialization did not verify");
  assert.equal(config.value.identity, deployment.contracts.identity.address);
  assert.equal(config.value.publications, deployment.contracts.publications.address);
  assert.equal(config.value.native_token, native);
  raw.contracts.token = entry; raw.appreciation = true;
  writeDeployment(raw);
  console.log(`OSAT appreciation activated at ${entry.address}. Upgrade authority retained. No KOIN was purchased or deposited.`);
};
interface SavedUpload { entry: Omit<DeployedContract, "block">; startBlock: string; transaction: TransactionJson; completed?: boolean; }
const saved: SavedUpload | undefined = existsSync(checkpointPath) ? JSON.parse(readFileSync(checkpointPath, "utf8")) : undefined;
if (saved && !saved.completed) {
  assert.equal(saved.entry.address, owner.getAddress(), "Saved upload belongs to a different account");
  const included = await confirmDeploymentTransaction(provider, saved.entry.txId, Number(saved.startBlock), { log: console.log });
  await publish({ ...saved.entry, block: String(included.blockNumber) });
  writeFileSync(checkpointPath, JSON.stringify({ ...saved, completed: true }, null, 2) + "\n");
} else {
  if (!deployment.contracts.token.reserved && !deployment.appreciation) throw new Error("Refusing to replace an existing legacy OSAT token");
  const nextOperations = deployment.appreciation ? [] : [await contract.encodeOperation({ name: "init_appreciation", args: { identity: deployment.contracts.identity.address, publications: deployment.contracts.publications.address, native_token: native } })];
  const registry = new Contract({ id: deployment.contracts.registry.address, abi: ABIS.registry as never, provider });
  const currentEntry = (await registry.functions.get_contract!({ name: "token" })).result as { value?: { address: string } };
  if (!currentEntry?.value) {
    const registryConfig = (await registry.functions.get_config!({})).result as { value?: { admin: string } };
    assert.equal(registryConfig.value?.admin, payer.getAddress(), "The current registry admin must authorize initial OSAT discovery");
    nextOperations.push(await registry.encodeOperation({ name: "propose_contract", args: { name: "token", address: owner.getAddress(), version: 1, abi_hash: utils.encodeBase64url(Buffer.from(artifact.abiSha256, "hex")), notes: "Open Social Appreciation Token; upgradeable tipping module" } }));
  } else assert.equal(currentEntry.value.address, owner.getAddress(), "Registry token address mismatch");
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
  if (args.execute !== true) console.log("Simulation passed. Use --execute to activate OSAT appreciation.");
  else {
    const pending = JSON.parse(readFileSync(checkpointPath, "utf8")) as SavedUpload;
    const included = await confirmDeploymentTransaction(provider, result.transaction.id!, Number(pending.startBlock), { log: console.log });
    await publish({ ...pending.entry, block: String(included.blockNumber), rcUsed: String(result.receipt.rc_used ?? "0") });
    writeFileSync(checkpointPath, JSON.stringify({ ...pending, completed: true }, null, 2) + "\n");
  }
}
