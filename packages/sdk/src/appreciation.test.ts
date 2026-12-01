import { describe, expect, it, vi } from "vitest";
import { DEFAULT_TIPPING, appreciationPurchaseOperations, reactionTipAmount, sanitizeTipping, validAppreciationPurchaseBundle } from "./appreciation.js";
import { fixtureDeployment } from "./testing/fixtures.js";
import { ProtocolClient } from "./client/protocolClient.js";
import { ProtocolContracts } from "./client/contracts.js";
import { decode, encode, fromBase64url, toBase64url } from "./encoding.js";

describe("explicit reaction tipping preferences", () => {
  it("never spends by default, on removal or on unselected reactions", () => {
    expect(reactionTipAmount(DEFAULT_TIPPING, 1, false)).toBeUndefined();
    const p = { ...DEFAULT_TIPPING, enabled: true, allReactions: false, reactions: [1] };
    expect(reactionTipAmount(p, 1, false)).toBe("25000000");
    expect(reactionTipAmount(p, 1, true)).toBeUndefined();
    expect(reactionTipAmount(p, 2, false)).toBeUndefined();
    expect(reactionTipAmount({ ...p, allReactions: true, amount: "0.75" }, 5, false)).toBe("75000000");
  });
  it("sanitizes corrupted stored settings without enabling spending", () => {
    expect(sanitizeTipping({ enabled: "yes", amount: "100", reactions: [1, 1, -1, 6, 2.5] })).toEqual({ ...DEFAULT_TIPPING, reactions: [1] });
  });
});
it("binds the native approval to the exact signed purchase, amount and cleanup", async () => {
  const deployment = { ...fixtureDeployment(), appreciation: true };
  const account = deployment.contracts.identity.address, native = deployment.contracts.relationships.address;
  const contracts = new ProtocolContracts(deployment);
  const provider = { getChainId: vi.fn().mockResolvedValue(deployment.chainId), invokeGetContractAddress: vi.fn().mockResolvedValue({ value: { address: native } }) };
  const client = new ProtocolClient({ deployment, rpc: provider as never });
  const ops = await appreciationPurchaseOperations(client, account, account, "25000000", new Uint8Array(16).fill(9));
  expect(validAppreciationPurchaseBundle(contracts, ops, account, native)).toBe(true);
  expect(validAppreciationPurchaseBundle(contracts, ops, account, account)).toBe(false);
  const changed = structuredClone(ops), approval = decode("token.appreciation_native_approval", fromBase64url(changed[0]!.call_contract!.args!));
  approval.value = "100000000";
  changed[0]!.call_contract!.args = toBase64url(encode("token.appreciation_native_approval", approval));
  expect(validAppreciationPurchaseBundle(contracts, changed, account, native)).toBe(false);
  expect(validAppreciationPurchaseBundle(contracts, ops.slice(0, 2), account, native)).toBe(false);
  const wrongPayer = structuredClone(ops);
  wrongPayer[1] = await client.ops.token.deposit_appreciation({ account, payer: native, value: "25000000", nonce: new Uint8Array(16) });
  expect(validAppreciationPurchaseBundle(contracts, wrongPayer, account, native)).toBe(false);
});
