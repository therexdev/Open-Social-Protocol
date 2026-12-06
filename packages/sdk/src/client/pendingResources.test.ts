import { expect, it, vi } from "vitest";
import { Signer } from "koilib";
import { ProtocolClient, TransactionOutcomeUnknownError, TransactionRevertedError, isPendingAccountResourcesError } from "./protocolClient.js";
import { fakeProvider, fixtureDeployment } from "../testing/fixtures.js";

const user = Signer.fromSeed("pending resource payer");
const rejected = () => new Error('{"error":"insufficient pending account resources","code":104}');
async function setup(onSend: Parameters<typeof fakeProvider>[0] = {}) {
  const provider = fakeProvider(onSend);
  const client = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
  const operations = [await client.ops.publications.react({ actor: user.getAddress(), post_id: new Uint8Array(32), reaction: 1 })];
  return { provider, client, options: { operations, signer: user, sponsor: null } };
}

it("recovers a full-wallet reservation refusal with measured Mana and the same nonce, journaling the replacement", async () => {
  const h = await setup({ onSend: (tx, broadcast) => {
    if (broadcast && tx.header!.rc_limit === "500000000") throw rejected();
    return { rc_used: "100000" };
  } });
  const journal = vi.fn();
  const result = await h.client.submit({ ...h.options, beforeBroadcast: journal, waitForReceipt: true });
  expect(h.provider.sent.map(s => s.broadcast)).toEqual([true, false, true]);
  const [initial, simulation, retry] = h.provider.sent.map(s => s.transaction);
  expect(simulation).toBe(initial);
  expect(retry!.header!.rc_limit).toBe("120000");
  expect(retry!.header!.nonce).toBe(initial!.header!.nonce);
  expect(retry!.operations).toEqual(initial!.operations);
  expect(retry!.id).not.toBe(initial!.id);
  expect(retry!.signatures).toHaveLength(1);
  expect(journal.mock.calls.map(([tx]) => tx.id)).toEqual([initial!.id, retry!.id]);
  expect(h.provider.nonceCalls).toEqual([user.getAddress()]);
  expect(result.transaction.id).toBe(retry!.id);
  expect(result.block?.blockNumber).toBe(101);
});

it("honors explicit Mana limits instead of replacing them", async () => {
  const h = await setup({ onSend: () => { throw rejected(); } });
  await expect(h.client.submit({ ...h.options, rcLimit: "500000000" })).rejects.toThrow("insufficient pending");
  expect(h.provider.sent.map(s => s.broadcast)).toEqual([true]);
});

it.each(["throw", "receipt"])("never replays an ambiguous broadcast (%s)", async mode => {
  const h = await setup({ onSend: () => {
    if (mode === "throw") throw new Error("connection closed after submission");
    return { rpc_error: "timeout" };
  } });
  await expect(h.client.submit(h.options)).rejects.toThrow();
  expect(h.provider.sent.map(s => s.broadcast)).toEqual([true]);
});

it("does not turn a simulation timeout into an uncertain payment", async () => {
  const error = rejected();
  const h = await setup({ onSend: (_tx, broadcast) => {
    if (broadcast) throw error;
    return { rpc_error: "timeout" };
  } });
  const result = await h.client.submit(h.options).catch(e => e);
  expect(result).toBe(error);
  expect(result).not.toBeInstanceOf(TransactionOutcomeUnknownError);
  expect(h.provider.sent.map(s => s.broadcast)).toEqual([true, false]);
});

it("does not send a replacement when the simulation reverts", async () => {
  const h = await setup({ onSend: (_tx, broadcast) => {
    if (broadcast) throw rejected();
    return { reverted: true, logs: ["reaction unavailable"] };
  } });
  await expect(h.client.submit(h.options)).rejects.toBeInstanceOf(TransactionRevertedError);
  expect(h.provider.sent.map(s => s.broadcast)).toEqual([true, false]);
});

it("bounds recovery when even the measured reservation is still pending", async () => {
  const h = await setup({ onSend: (_tx, broadcast) => {
    if (broadcast) throw rejected();
    return { rc_used: "100000" };
  } });
  await expect(h.client.submit(h.options)).rejects.toThrow("insufficient pending");
  expect(h.provider.sent.map(s => s.broadcast)).toEqual([true, false, true]);
});

it("accepts only the exact pending-resource RPC rejection as safe for recovery", () => {
  expect(isPendingAccountResourcesError(rejected())).toBe(true);
  for (const error of [new Error("insufficient pending account resources"), new Error('{"code":104,"error":"transaction timed out"}'), new Error('{"code":105,"error":"insufficient pending account resources"}'), new TransactionOutcomeUnknownError({ id: "maybe" }, { rpc_error: rejected().message } as never)]) {
    expect(isPendingAccountResourcesError(error)).toBe(false);
  }
});
