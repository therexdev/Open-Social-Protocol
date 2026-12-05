import { expect, it } from "vitest";
import { ABIS } from "@osp/proto";
import { fixtureDeployment } from "../testing/fixtures";
import { protocolReadPriority } from "./protocol";

it("prioritizes only the intended deployed contract methods using their generated ABI", () => {
  const deployment = fixtureDeployment(), priority = protocolReadPriority(deployment);
  const call = (contract: "publications" | "token", entry_point: number) => ({ contract_id: deployment.contracts[contract].address, entry_point });
  for (const method of ["get_post", "get_photo", "get_music", "get_collection"]) {
    const definition = ABIS.publications.methods[method]!;
    expect(definition?.read_only).toBe(true);
    expect(priority("chain.read_contract", call("publications", definition.entry_point))).toBe(1);
    expect(priority("chain.read_contract", { ...call("publications", definition.entry_point), contract_id: "unrelated-contract" })).toBe(0);
  }
  for (const method of ["get_membership", "get_promotions"]) {
    expect(priority("chain.read_contract", call("token", ABIS.token.methods[method]!.entry_point))).toBe(-1);
  }
  expect(priority("chain.read_contract", call("publications", ABIS.publications.methods.get_poll!.entry_point))).toBe(0);
  expect(priority("chain.submit_transaction", call("publications", ABIS.publications.methods.get_post!.entry_point))).toBe(0);
  expect(priority("chain.read_contract", {})).toBe(0);
  for (const method of ["chain.get_account_nonce", "chain.get_account_rc", "chain.get_head_info",
    "transaction_store.get_transactions_by_id", "block_store.get_blocks_by_id", "block_store.get_blocks_by_height"])
    expect(priority(method, {})).toBe(2);
  expect(priority("chain.submit_transaction", {})).toBe(0);
});
