/** Upgrade only Publications, in place. Defaults to simulation; stores exact signed retries. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Contract, Transaction, type TransactionJson } from "koilib";
import { ABIS } from "@osp/proto";
import { loadDeployment, ProtocolClient } from "@osp/sdk";
import { contractSigner, deployerSigner, DEPLOYMENT_PROGRESS_DIR, networkFromArgs, parseArgs, providerFor, readContractArtifacts, readDeployment, requireSeed, sha256Hex, type DeployedContract } from "./common.ts";
import { submitMeasured } from "./deployment-transactions.ts";
import { confirmDeploymentTransaction, requireFreshDeploymentHead } from "./deployment-confirmation.ts";
import { verifyUpload } from "./verify-upload.ts";

export function validateMediaCollectionUpgrade(input: { chainId: string; expectedChainId: string; address: string; signer: string; payer: string; identity: string; expectedIdentity: string; relationships: string; expectedRelationships: string; library: { version?: number; quote_reference_version?: number; hosted_manifest_version?: number; post_visibility_version?: number; media_collection_version?: number } }) {
  assert.equal(input.chainId, input.expectedChainId, "Wrong network; nothing was uploaded");
  assert.equal(input.signer, input.address, "The original seed must derive the existing Publications account");
  assert.notEqual(input.payer, input.address, "The deployment payer must be separate from the contract account");
  assert.equal(input.identity, input.expectedIdentity, "Existing identity dependency changed");
  assert.equal(input.relationships, input.expectedRelationships, "Existing relationships dependency changed");
  assert.equal(input.library.version, 1, "Unsupported existing Publications library");
  assert.equal(input.library.quote_reference_version, 1, "Upgrade the existing sharing release first");
  assert.equal(input.library.hosted_manifest_version, 1, "Upgrade the existing hosted-media release first");
  assert.equal(input.library.post_visibility_version,1,"Upgrade the existing post visibility release first");
  assert([0,1].includes(input.library.media_collection_version ?? 0),"Review the newer media protocol before replacing it");
}

async function main() {
  const args = parseArgs(process.argv.slice(2)), { name: network, preset } = networkFromArgs(args), action = String(args.action ?? "simulate");
  assert.equal(network, "mainnet", "Use --network mainnet");
  assert(["simulate", "upgrade", "verify"].includes(action), "Use --action simulate, upgrade or verify");
  const raw = readDeployment(network); assert(raw, "Missing existing mainnet deployment");
  const deployment = loadDeployment(raw), provider = providerFor(preset), chainId = await provider.getChainId();
  assert.equal(chainId, deployment.chainId, "RPC network differs from the deployment");
  assert.equal(chainId, preset.expectedChainId, "RPC is not mainnet");
  await requireFreshDeploymentHead(provider);
  const client = new ProtocolClient({ deployment, rpc: provider }), address = deployment.contracts.publications.address;
  const snapshot = async () => {
    const [dependencies, usage, music] = await Promise.all([
      client.reads.publications.get_dependencies({}), client.reads.publications.get_token_contract({}), client.reads.publications.get_music_config({}),
    ]);
    assert(dependencies && usage && music?.value, "Existing contract configuration could not be read");
    return JSON.parse(JSON.stringify({ dependencies, usage, music: music.value })) as { dependencies: typeof dependencies; usage: typeof usage; music: typeof music.value };
  };
  const library = await client.reads.publications.get_library_version({});
  assert(library, "The current Publications capability could not be read");
  if (action === "verify") {
    assert.equal(library?.media_collection_version,1,"Media collection upgrade is not active");
    assert.equal(library?.max_collection_items,50,"Collection capacity did not verify");
    console.log("Verified media_collection_version: 1, maximum 50, at", address); return;
  }
  const owner = contractSigner(network, "publications", requireSeed(network), provider), payer = deployerSigner(preset, provider);
  const original = await snapshot();
  validateMediaCollectionUpgrade({ chainId, expectedChainId: deployment.chainId, address, signer: owner.getAddress(), payer: payer.getAddress(),
    identity: original.dependencies.identity, expectedIdentity: deployment.contracts.identity.address,
    relationships: original.dependencies.relationships, expectedRelationships: deployment.contracts.relationships.address, library });
  const artifact = readContractArtifacts("publications"), path = join(DEPLOYMENT_PROGRESS_DIR, "media-collections/mainnet.json");
  type Checkpoint = { address: string; chainId: string; wasmSha256: string; abiSha256: string; txId: string; startBlock: string; transaction: TransactionJson; original: typeof original; confirmed?: DeployedContract };
  const write = (data: Checkpoint) => { mkdirSync(dirname(path), { recursive: true, mode: 0o700 }); writeFileSync(path + ".tmp", JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flush: true }); renameSync(path + ".tmp", path); };
  let checkpoint: Checkpoint | undefined = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
  const resuming = !!checkpoint;
  if (checkpoint) {
    assert.equal(checkpoint.address, address); assert.equal(checkpoint.chainId, chainId);
    assert.equal(checkpoint.wasmSha256, artifact.wasmSha256, "A different upgrade is pending; keep its original checkout");
    assert.equal(checkpoint.abiSha256, artifact.abiSha256, "A different ABI is pending; preserve the checkpoint");
  } else if (library.media_collection_version === 1) {
    console.log("Media collections are already enabled. Nothing was uploaded."); return;
  }
  if (!checkpoint) {
    const beforeMeta = await provider.call<{ meta?: { abi?: string } }>("contract_meta_store.get_contract_meta", { contract_id: address });
    assert(beforeMeta.meta?.abi, "Current contract metadata is unavailable");
    const beforeAbiHash = sha256Hex(Buffer.from(beforeMeta.meta.abi));
    const contract = new Contract({ id: address, abi: ABIS.publications as never, bytecode: new Uint8Array(artifact.wasm), provider, signer: owner, options: { payer: payer.getAddress() } });
    // Upload and execute the new code atomically. No init, configuration, token or funding operations.
    const prepared = await contract.deploy({ abi: artifact.abi, sendTransaction: false, signTransaction: false,
      nextOperations: [await contract.encodeOperation({ name: "get_library_version", args: {} })] });
    await submitMeasured(prepared.transaction as TransactionJson, provider, [owner, payer], { dryRun: action === "simulate", log: console.log,
      beforeBroadcast: async transaction => {
        const current = await provider.call<{ meta?: { abi?: string } }>("contract_meta_store.get_contract_meta", { contract_id: address });
        assert.equal(sha256Hex(Buffer.from(current.meta?.abi ?? "")), beforeAbiHash, "The contract changed during preparation; nothing was sent");
        const head = await requireFreshDeploymentHead(provider);
        checkpoint = { address, chainId, wasmSha256: artifact.wasmSha256, abiSha256: artifact.abiSha256, txId: transaction.id!, startBlock: head.head_topology.height, transaction, original };
        write(checkpoint);
      },
    });
    if (action === "simulate") { console.log("Media collection upgrade simulation passed. No transaction was broadcast."); return; }
  }
  if (action === "simulate") { console.log("A pending upgrade exists. Use upgrade to reconcile the same signed transaction."); return; }
  assert(checkpoint, "Upload checkpoint was not saved");
  if (resuming && !checkpoint.confirmed) {
    assert.equal(checkpoint.transaction.id, checkpoint.txId);
    assert.equal(Transaction.computeTransactionId(checkpoint.transaction.header!), checkpoint.txId, "Invalid saved transaction");
    try { await provider.sendTransaction(checkpoint.transaction, true); } catch { console.log("Reconciling the saved upgrade without creating a new transaction."); }
  }
  if (!checkpoint.confirmed) {
    const confirmed = await confirmDeploymentTransaction(provider, checkpoint.txId, Number(checkpoint.startBlock), { log: console.log });
    checkpoint.confirmed = { address, txId: checkpoint.txId, block: String(confirmed.blockNumber), wasmSha256: artifact.wasmSha256, abiSha256: artifact.abiSha256, rcUsed: String(confirmed.receipt.rc_used) }; write(checkpoint);
  }
  assert(await verifyUpload(provider, checkpoint.confirmed), "The canonical upgrade receipt or ABI did not verify; keep the checkpoint");
  const deadline = Date.now() + 600000;
  while (Number((await provider.getHeadInfo()).last_irreversible_block) < Number(checkpoint.confirmed.block)) {
    if (Date.now() > deadline) throw Error("The upgrade is still confirming. Rerun this exact release to resume its checkpoint.");
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  assert(await verifyUpload(provider, checkpoint.confirmed), "The irreversible upload did not verify; preserve the checkpoint");
  assert.equal((await client.reads.publications.get_library_version({}))?.media_collection_version,1,"Media collection capability did not verify");
  assert.deepEqual(await snapshot(), checkpoint.original, "Existing dependency, resource or media configuration changed");
  console.log("Media collection version 1 is active. Existing posts, keys, dependencies and storage configuration are retained.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
