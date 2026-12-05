import { expect, it } from "vitest";
import { ProtocolClient, Signer, encode, toBase64url, getRoot } from "@osp/sdk";
import { ABIS } from "@osp/proto";
import { buildAllowlist } from "./policy.js";
import { validateOperations, type ValidationContext } from "./validate.js";
import { fakeProvider, fixtureDeployment } from "./__tests__/helpers.js";
it("accepts prediction publishing with an older schema and retains the exact signed argument bytes", async () => {
  const deployment = fixtureDeployment(), client = new ProtocolClient({ deployment, rpc: fakeProvider() });
  const account = Signer.fromSeed("claims-compatibility-user").getAddress();
  const context: ValidationContext = { contracts: client.contracts, sponsor: Signer.fromSeed("claims-compatibility-payer").getAddress(), chainId: deployment.chainId, allowlist: buildAllowlist(deployment), limits: { maxBytesPerOp: 65536, maxOpsPerTx: 4, maxRcPerOp: "2500000000" } };
  const args = encode("publications.publish_arguments", { author: account, sequence: "1", poll: { question: "content reference", options: ["0", "1"], closes_at: "1800691200000", forecast: { rules_version: 2, voting_days: 0, confirms_at: "1801296000000", expires_at: "1802505600000" } } });
  const op = { call_contract: { contract_id: deployment.contracts.publications.address, entry_point: ABIS.publications.methods.publish!.entry_point, args: toBase64url(args) } };
  const type = getRoot().lookupType("publications.poll_definition"), forecast = type.fields.forecast!;
  type.remove(forecast);
  try {
    const result = await validateOperations([op], account, context);
    expect(result[0]?.actor).toBe(account);
    expect(result[0]?.operation.args).toBe(op.call_contract.args);
    expect(client.contracts.decodeOperation(op)?.args.poll).not.toHaveProperty("forecast");
  } finally { type.add(forecast); }
});

it("retains admin-correction fields when the sponsor uses the earlier result schema", async () => {
  const deployment = fixtureDeployment(), client = new ProtocolClient({deployment,rpc:fakeProvider()});
  const account = Signer.fromSeed("claims-compatibility-admin").getAddress();
  const context: ValidationContext = {contracts:client.contracts,sponsor:Signer.fromSeed("claims-compatibility-payer").getAddress(),chainId:deployment.chainId,allowlist:buildAllowlist(deployment),limits:{maxBytesPerOp:65536,maxOpsPerTx:4,maxRcPerOp:"1000000000"}};
  const args = encode("publications.publish_arguments",{author:account,sequence:"1",forecast_resolution:{post_id:new Uint8Array(32).fill(1),outcome:2,evidence_ref:"content reference",admin_correction:true,expected_revision:"4",expected_outcome:1}});
  const op = {call_contract:{contract_id:deployment.contracts.publications.address,entry_point:ABIS.publications.methods.publish!.entry_point,args:toBase64url(args)}};
  const type = getRoot().lookupType("publications.forecast_result"), fields = ["admin_correction","expected_revision","expected_outcome"].map(name=>type.fields[name]!);
  fields.forEach(field=>type.remove(field));
  try {
    const result = await validateOperations([op],account,context);
    expect(result[0]?.actor).toBe(account); expect(result[0]?.operation.args).toBe(op.call_contract.args);
    expect(client.contracts.decodeOperation(op)?.args.forecast_resolution).not.toHaveProperty("admin_correction");
  } finally { fields.forEach(field=>type.add(field)); }
});
