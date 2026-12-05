/** Isolated Claims deployment and an in-place Publications callback upgrade.
 * Retains exact transactions when interrupted. Never initializes existing
 * contracts, changes token configuration, transfers funds or reads user keys. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Contract, Transaction, type Signer, type TransactionJson } from "koilib";
import { claimsAbi, ABIS } from "@osp/proto";
import { loadDeployment, ProtocolClient } from "@osp/sdk";
import { contractSigner, deployerSigner, networkFromArgs, parseArgs, providerFor, readDeployment, requireSeed, sha256Hex, REPO_ROOT, type DeployedContract } from "./common.ts";
import { submitMeasured } from "./deployment-transactions.ts";
import { confirmDeploymentTransaction, requireFreshDeploymentHead } from "./deployment-confirmation.ts";
import { verifyUpload } from "./verify-upload.ts";

const args = parseArgs(process.argv.slice(2)), { name: network, preset } = networkFromArgs(args), action = String(args.action ?? "simulate");
assert(["mainnet", "harbinger"].includes(network), "Choose mainnet or harbinger");
assert(["accounts", "simulate", "deploy", "verify"].includes(action), "Choose accounts, simulate, deploy or verify");
const raw = readDeployment(network); assert(raw, "Missing existing protocol deployment");
const deployment = loadDeployment(raw), provider = providerFor(preset), client = new ProtocolClient({ deployment, rpc: provider });
const manifestPath = join(REPO_ROOT, `deployments/claims/${network}.json`), progressPath = join(REPO_ROOT, `deployment-progress/claims/${network}.json`);
const write = (path: string, value: unknown) => { mkdirSync(dirname(path), { recursive: true, mode: 0o700 }); writeFileSync(path + ".tmp", JSON.stringify(value, null, 2) + "\n", { flush: true, mode: 0o600 }); renameSync(path + ".tmp", path); };
const chainId = await provider.getChainId(); assert.equal(chainId, deployment.chainId, "RPC chain does not match the deployment"); assert.equal(chainId, preset.expectedChainId, "Wrong network");
await requireFreshDeploymentHead(provider);
if (action === "verify") {
  const status = await client.reads.publications.get_claims_contract({}); assert.equal(status?.version, 1, "Claims is not active");
  const c = new Contract({ id: status.address, abi: claimsAbi as never, provider }); const result = (await c.functions.get_status!({})).result;
  assert.equal(result?.publications, deployment.contracts.publications.address); assert.equal(result?.version, 1);
  console.log(`Claims v1 is active at ${status.address}. Publications: ${deployment.contracts.publications.address}`);
} else {
  const seed = requireSeed(network), payer = deployerSigner(preset, provider), gameOwner = contractSigner(network, "claims", seed, provider), publicationsOwner = contractSigner(network, "publications", seed, provider);
  assert.equal(publicationsOwner.getAddress(), deployment.contracts.publications.address, "The original seed must derive the existing Publications account");
  assert.notEqual(payer.getAddress(), publicationsOwner.getAddress(), "Deployment payer must be separate");
  console.log(`Claims contract: ${gameOwner.getAddress()}\nPublications: ${publicationsOwner.getAddress()}\nDeployment payer: ${payer.getAddress()}`);
  if (action !== "accounts") {
    const snapshot = async () => {
      const [dependencies, usage, music] = await Promise.all([client.reads.publications.get_dependencies({}), client.reads.publications.get_token_contract({}), client.reads.publications.get_music_config({})]);
      assert(dependencies && usage && music?.value, "Existing configuration is unavailable");
      assert.equal(dependencies.identity, deployment.contracts.identity.address); assert.equal(dependencies.relationships, deployment.contracts.relationships.address);
      return JSON.parse(JSON.stringify({ dependencies, usage, music: music.value }));
    };
    const original = await snapshot();
    type Pending = { address: string; chainId: string; txId: string; startBlock: string; transaction: TransactionJson; wasmSha256: string; abiSha256: string; rcUsed: string; confirmed?: DeployedContract };
    const saved: { chainId: string; claims: string; publications: string; original: unknown; steps: Record<string, Pending> } = existsSync(progressPath) ? JSON.parse(readFileSync(progressPath, "utf8")) : { chainId, claims: gameOwner.getAddress(), publications: publicationsOwner.getAddress(), original, steps: {} };
    assert.equal(saved.chainId, chainId); assert.equal(saved.claims, gameOwner.getAddress()); assert.equal(saved.publications, publicationsOwner.getAddress());
    assert.deepEqual(saved.original, original, "Existing dependencies, usage or music configuration changed; review before resuming");
    const previous = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : undefined;
    if (previous) { assert.equal(previous.chainId, chainId); assert.equal(previous.claims, gameOwner.getAddress()); assert.equal(previous.publications, publicationsOwner.getAddress()); }
    async function upload(name: "claims" | "publications", owner: Signer, abiModel: unknown, next: Array<{ name: string; args: Record<string, unknown> }>) {
      const dir = join(REPO_ROOT, "packages/contracts/build/release"), wasm = readFileSync(join(dir, name + ".wasm")), abi = readFileSync(join(dir, name + ".abi"), "utf8"), wasmSha256 = sha256Hex(wasm), abiSha256 = sha256Hex(Buffer.from(abi));
      if (name === "publications") {
        const live = await provider.call<{ meta?: { abi?: string } }>("contract_meta_store.get_contract_meta", { contract_id: owner.getAddress() });
        assert(live.meta?.abi, "The current Publications ABI is unavailable; refusing an unverified upgrade");
        const currentMethods = JSON.parse(live.meta.abi).methods, nextMethods = JSON.parse(abi).methods;
        assert(currentMethods && nextMethods, "Publications ABI methods are unavailable");
        for (const [method, signature] of Object.entries(currentMethods)) {
          const old = signature as { "entry-point": string; argument?: string; return?: string }, next = nextMethods[method];
          assert(next && next["entry-point"] === old["entry-point"] && next.argument === old.argument && next.return === old.return, `The live Publications method ${method} is newer or incompatible; preserve it before upgrading`);
        }
      }
      let checkpoint = saved.steps[name], resuming = !!checkpoint;
      const old = previous?.uploads?.[name] as DeployedContract | undefined;
      if (!checkpoint && old && old.wasmSha256 === wasmSha256 && old.abiSha256 === abiSha256 && await verifyUpload(provider, old)) { console.log(`${name} already matches this release`); return old; }
      if (checkpoint) { assert.equal(checkpoint.wasmSha256, wasmSha256, "Pending bytecode differs; preserve and reconcile the original release"); assert.equal(checkpoint.abiSha256, abiSha256); assert.equal(checkpoint.address, owner.getAddress()); }
      if (!checkpoint) {
        const contract = new Contract({ id: owner.getAddress(), abi: abiModel as never, bytecode: wasm, signer: owner, provider, options: { payer: payer.getAddress() } });
        const nextOperations = await Promise.all(next.map(op => contract.encodeOperation(op)));
        const prepared = await contract.deploy({ abi, sendTransaction: false, signTransaction: false, nextOperations });
        await submitMeasured(prepared.transaction as TransactionJson, provider, [owner, payer], { dryRun: action === "simulate", log: console.log, beforeBroadcast: async (transaction, receipt) => {
          const head = await requireFreshDeploymentHead(provider);
          checkpoint = { address: owner.getAddress(), chainId, transaction, txId: transaction.id!, startBlock: head.head_topology.height, wasmSha256, abiSha256, rcUsed: String(receipt.rc_used) }; saved.steps[name] = checkpoint; write(progressPath, saved);
        } });
        if (action === "simulate") { console.log(`${name} simulation passed`); return undefined; }
      }
      assert(checkpoint);
      if (resuming && !checkpoint.confirmed) { assert.equal(Transaction.computeTransactionId(checkpoint.transaction.header!), checkpoint.txId); try { await provider.sendTransaction(checkpoint.transaction, true); } catch { console.log(`Reconciling ${name}'s saved transaction`); } }
      if (!checkpoint.confirmed) { const confirmed = await confirmDeploymentTransaction(provider, checkpoint.txId, Number(checkpoint.startBlock), { log: console.log }); checkpoint.confirmed = { address: checkpoint.address, txId: checkpoint.txId, block: String(confirmed.blockNumber), wasmSha256, abiSha256, rcUsed: checkpoint.rcUsed }; write(progressPath, saved); }
      assert(await verifyUpload(provider, checkpoint.confirmed), `${name} upload did not verify`);
      const deadline = Date.now() + 600000;
      while (Number((await provider.getHeadInfo()).last_irreversible_block) < Number(checkpoint.confirmed.block)) { if (Date.now() >= deadline) throw Error(`Keep the checkpoint and rerun to finish confirming ${name}`); await new Promise(r => setTimeout(r, 2500)); }
      assert(await verifyUpload(provider, checkpoint.confirmed), `${name} irreversible upload did not verify`);
      return checkpoint.confirmed;
    }
    const claims = await upload("claims", gameOwner, claimsAbi, [{ name: "set_publications", args: { address: publicationsOwner.getAddress() } }, { name: "get_status", args: {} }]);
    // A dry-run upload of Publications depends on the auxiliary contract already
    // existing; simulation of the second step is done after confirmed first deploy.
    if (action === "simulate" && !claims) console.log("Claims upload simulation passed. Publications will be simulated independently before its upload during deploy.");
    else {
      const publications = await upload("publications", publicationsOwner, ABIS.publications, [{ name: "set_claims_contract", args: { address: gameOwner.getAddress() } }, { name: "get_claims_contract", args: {} }]);
      if (action === "deploy") {
        assert(claims && publications); assert.deepEqual(await snapshot(), original, "Existing protocol configuration changed");
        const status = await client.reads.publications.get_claims_contract({}); assert.equal(status?.version, 1); assert.equal(status.address, gameOwner.getAddress());
        const game = new Contract({ id: gameOwner.getAddress(), abi: claimsAbi as never, provider }); assert.equal((await game.functions.get_status!({})).result?.publications, publicationsOwner.getAddress());
        write(manifestPath, { version: 1, network, chainId, claims: gameOwner.getAddress(), publications: publicationsOwner.getAddress(), deployedAt: new Date().toISOString(), uploads: { claims, publications } });
        const current = readDeployment(network)!; current.contracts.publications = publications; write(join(REPO_ROOT, `deployments/${network}.json`), current);
        console.log("Claims v1 deployment is irreversible and verified. Existing token, identity, messaging, media and resource configuration is preserved.");
      }
    }
  }
}
