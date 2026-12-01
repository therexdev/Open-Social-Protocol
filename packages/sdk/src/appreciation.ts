import type { OperationJson } from "koilib";
import { bytesEqual, decode, encode, fromBase64url, toBase64url } from "./encoding.js";
import { randomBytes } from "./crypto/keys.js";
import type { ProtocolClient } from "./client/protocolClient.js";
import type { ProtocolContracts } from "./client/contracts.js";
import { resolveNativeToken } from "./wallet.js";

export const OSAT_DECIMALS = 8;
export const TIP_AMOUNTS = ["0.25", "0.5", "0.75", "1"] as const;
export type TipAmount = typeof TIP_AMOUNTS[number];
export interface TippingPreferences { enabled: boolean; amount: TipAmount; allReactions: boolean; reactions: number[]; }
export const DEFAULT_TIPPING: TippingPreferences = { enabled: false, amount: "0.25", allReactions: true, reactions: [1] };
export function sanitizeTipping(input: unknown): TippingPreferences {
  const r = input && typeof input === "object" ? input as Partial<TippingPreferences> : {};
  return { enabled: r.enabled === true, amount: TIP_AMOUNTS.includes(r.amount as TipAmount) ? r.amount! : "0.25", allReactions: r.allReactions !== false,
    reactions: Array.isArray(r.reactions) ? [...new Set(r.reactions.filter(n => Number.isInteger(n) && n >= 1 && n <= 5))] : [1] };
}
export function reactionTipAmount(preferences: TippingPreferences, reaction: number, remove: boolean): string | undefined {
  const p = sanitizeTipping(preferences);
  if (!p.enabled || remove || reaction < 1 || reaction > 5 || (!p.allReactions && !p.reactions.includes(reaction))) return undefined;
  return ({ "0.25": "25000000", "0.5": "50000000", "0.75": "75000000", "1": "100000000" } as const)[p.amount];
}
export function appreciationAvailable(client: Pick<ProtocolClient, "deployment"> | undefined): boolean {
  return client?.deployment?.appreciation === true && !client.deployment.contracts.token.reserved;
}
const APPROVE = 0x74e21680;
/** Exact one-use allowance, deposit, explicit cleanup. All three are one transaction. */
export async function appreciationPurchaseOperations(client: ProtocolClient, account: string, payer: string, value: string, nonce = randomBytes(16)): Promise<OperationJson[]> {
  if (!appreciationAvailable(client)) throw new Error("OSAT appreciation is awaiting activation on this network.");
  const native = await resolveNativeToken(client), spender = client.deployment.contracts.token.address;
  const approve = (amount: string): OperationJson => ({ call_contract: { contract_id: native, entry_point: APPROVE, args: toBase64url(encode("token.appreciation_native_approval", { owner: payer, spender, value: amount })) } });
  return [approve(value), await client.ops.token.deposit_appreciation({ account, payer, value, nonce }), approve("0")];
}
/** Sponsor approvals are accepted only for this exact bounded, same-owner bundle. */
export function validAppreciationPurchaseBundle(contracts: ProtocolContracts, operations: OperationJson[], payee: string, native: string): boolean {
  if (!contracts.deployment.appreciation || operations.length !== 3) return false;
  try {
    const deposit = contracts.decodeOperation(operations[1]!);
    if (deposit?.contract !== "token" || deposit.method !== "deposit_appreciation" || deposit.args.payer !== payee || !/^\d+$/.test(String(deposit.args.value)) || BigInt(String(deposit.args.value)) <= 0n) return false;
    const value = String(deposit.args.value), spender = contracts.deployment.contracts.token.address;
    for (const [index, amount] of [[0, value], [2, "0"]] as const) {
      const call = operations[index]?.call_contract;
      if (call?.contract_id !== native || call.entry_point !== APPROVE) return false;
      const expected = encode("token.appreciation_native_approval", { owner: payee, spender, value: amount });
      if (!bytesEqual(fromBase64url(call.args ?? ""), expected)) return false;
    }
    const nonce = deposit.args.nonce;
    return nonce instanceof Uint8Array && nonce.length === 16;
  } catch { return false; }
}

export function decodeNativeApproval(args: string): { owner: string; spender: string; value: string } {
  return decode("token.appreciation_native_approval", fromBase64url(args));
}
