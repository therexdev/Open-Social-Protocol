import test from "node:test";
import assert from "node:assert/strict";
import { validateVisibilityUpgrade } from "./upgrade-post-visibility.ts";
const target = { chainId: "mainnet", expectedChainId: "mainnet", address: "publications", signer: "publications", payer: "deployment-payer", identity: "identity", expectedIdentity: "identity", relationships: "relationships", expectedRelationships: "relationships", library: { version: 1, quote_reference_version: 1, hosted_manifest_version: 1 } };
test("visibility upgrade accepts only the existing contract, network and configured dependencies", () => {
  validateVisibilityUpgrade(target);
  for (const patch of [{ chainId: "testnet" }, { signer: "another-contract" }, { payer: "publications" }, { identity: "other" }, { relationships: "other" }, { library: { ...target.library, post_visibility_version: 2 } }]) assert.throws(() => validateVisibilityUpgrade({ ...target, ...patch }));
});
