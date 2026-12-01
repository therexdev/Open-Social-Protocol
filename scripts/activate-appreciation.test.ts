import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Signer, utils, type TransactionJson } from "koilib";
import { ABIS } from "@osp/proto";
import { decode, encode, fromBase64url, JsonRpcProvider, toBase64url } from "@osp/sdk";
import { fixtureDeployment, fakeReceipt } from "../packages/sdk/src/testing/fixtures.ts";
import { contractSigner, DEPLOYMENTS_DIR, DEPLOYMENT_PROGRESS_DIR, providerFor, readContractArtifacts } from "./common.ts";

test("the actual activation CLI prepares the compiled WASM, initialization and registry entry without broadcasting", async () => {
  const network = `osat-activation-test-${process.pid}`;
  const seed = "osat-activation-regression-fixture-seed";
  const payer = Signer.fromSeed("osat-activation-regression-payer");
  const provider = providerFor({ rpc: ["http://fixture.invalid"], wifEnv: "KOINOS_DEPLOYER_WIF" });
  const owner = contractSigner(network, "token", seed, provider);
  const native = Signer.fromSeed("osat-activation-regression-native").getAddress();
  const deployment = { ...fixtureDeployment(), network, economy: "token-free" as const };
  deployment.contracts.token = { address: owner.getAddress(), reserved: true } as typeof deployment.contracts.token;
  const manifest = join(DEPLOYMENTS_DIR, `${network}.json`);
  const checkpoint = join(DEPLOYMENT_PROGRESS_DIR, `${network}-appreciation.json`);
  assert(!existsSync(manifest) && !existsSync(checkpoint), "test files must not overwrite existing deployment state");
  const text = JSON.stringify(deployment);
  const originalCall = JsonRpcProvider.prototype.call;
  const originalArgs = process.argv;
  const keys = ["OSP_CONTRACT_SEED", "KOINOS_DEPLOYER_WIF", "KOINOS_RPC"] as const;
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const submitted: Array<{ transaction: TransactionJson; broadcast: boolean }> = [];
  writeFileSync(manifest, text);
  try {
    process.argv = [process.execPath, "scripts/activate-appreciation.ts", "--network", network, "--rpc", "http://fixture.invalid"];
    process.env.OSP_CONTRACT_SEED = seed;
    process.env.KOINOS_DEPLOYER_WIF = payer.getPrivateKey("wif");
    delete process.env.KOINOS_RPC;
    // All RPC calls are replaced, including submission. The real CLI, koilib
    // Contract.deploy and transaction signing still execute unchanged.
    JsonRpcProvider.prototype.call = async function<T>(method: string, raw: unknown): Promise<T> {
      const args = raw as Record<string, unknown>;
      switch (method) {
        case "chain.get_chain_id": return { chain_id: deployment.chainId } as T;
        case "chain.get_account_nonce": return { nonce: "CAA=" } as T;
        case "chain.get_account_rc": return { rc: "1000000000000" } as T;
        case "chain.invoke_system_call": {
          const address = utils.decodeBase58(native);
          return { value: toBase64url(new Uint8Array([10, address.length + 2, 10, address.length, ...address])) } as T;
        }
        case "chain.read_contract": {
          assert.equal(args.contract_id, deployment.contracts.registry.address);
          if (args.entry_point === ABIS.registry.methods.get_contract!.entry_point) return { result: "" } as T;
          assert.equal(args.entry_point, ABIS.registry.methods.get_config!.entry_point);
          return { result: toBase64url(encode("registry.get_config_result", { value: { admin: payer.getAddress() } })) } as T;
        }
        case "chain.submit_transaction": {
          assert.equal(args.broadcast, false, "a dry run must never broadcast");
          const transaction = args.transaction as TransactionJson;
          submitted.push({ transaction, broadcast: false });
          return { receipt: fakeReceipt(transaction, { rc_used: "10000" }) } as T;
        }
        default: throw new Error(`Unexpected activation RPC: ${method}`);
      }
    };
    await import(pathToFileURL(join(DEPLOYMENTS_DIR, "..", "scripts", "activate-appreciation.ts")).href);
    assert.equal(submitted.length, 1);
    const tx = submitted[0]!.transaction;
    assert.equal(tx.header?.payer, payer.getAddress());
    assert.deepEqual((await Signer.recoverAddresses(tx)).sort(), [owner.getAddress(), payer.getAddress()].sort());
    const [upload, init, register] = tx.operations!;
    assert.equal(tx.operations?.length, 3);
    assert.equal(upload!.upload_contract?.contract_id, owner.getAddress());
    const bytecode = upload!.upload_contract!.bytecode;
    assert(bytecode, "deployment must include compiled WASM");
    assert.deepEqual(Buffer.from(fromBase64url(bytecode)), readContractArtifacts("token").wasm);
    assert.equal(upload!.upload_contract?.authorizes_upload_contract, undefined, "upgrade authority must remain with the existing key");
    assert.equal(init!.call_contract?.entry_point, ABIS.token.methods.init_appreciation!.entry_point);
    assert.deepEqual(decode("token.init_appreciation_arguments", fromBase64url(init!.call_contract!.args!)), {
      identity: deployment.contracts.identity.address, publications: deployment.contracts.publications.address, native_token: native,
    });
    assert.equal(register!.call_contract?.entry_point, ABIS.registry.methods.propose_contract!.entry_point);
    assert.equal(readFileSync(manifest, "utf8"), text, "simulation must not activate the saved manifest");
    assert.equal(existsSync(checkpoint), false, "simulation must not save an upload checkpoint");
  } finally {
    JsonRpcProvider.prototype.call = originalCall;
    process.argv = originalArgs;
    for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    rmSync(manifest, { force: true });
    rmSync(checkpoint, { force: true });
  }
});
