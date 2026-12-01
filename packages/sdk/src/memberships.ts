import type { OperationJson } from "koilib";
import type { ProtocolClient } from "./client/protocolClient.js";
import type { MembershipQuote, MembershipPurchase } from "./client/types.js";
import { encode, toBase64url } from "./encoding.js";

export const MEMBERSHIP_TERMS = [1, 3, 6, 12] as const;
export const MEMBERSHIP_PLANS = [
  { tier: 1, name: "Silver", monthlyCredits: 1000, monthlyCents: [700, 600, 550, 500] },
  { tier: 2, name: "Gold", monthlyCredits: 3000, monthlyCents: [900, 800, 750, 700] },
  { tier: 3, name: "Diamond", monthlyCredits: 5000, monthlyCents: [1100, 1000, 950, 900] },
] as const;
export function membershipTerms(tier: number, months: number) {
  const plan = MEMBERSHIP_PLANS.find(p => p.tier === tier), index = MEMBERSHIP_TERMS.indexOf(months as 1);
  if (!plan || index < 0) throw new Error("Choose a membership and billing period.");
  return { ...plan, months, monthlyCents: plan.monthlyCents[index]!, totalCents: plan.monthlyCents[index]! * months };
}
export function activeMembership(values: MembershipPurchase[], now = Date.now()): MembershipPurchase | undefined {
  return values.find(v => Number(v.periods[0]) <= now && Number(v.periods.at(-1)) > now);
}
export async function membershipPurchaseOperations(client: ProtocolClient, quote: MembershipQuote, signature: Uint8Array): Promise<OperationJson[]> {
  const cfg = (await client.reads.token.get_membership_config({}))?.value;
  if (!cfg || cfg.version !== 1 || cfg.identity !== client.deployment.contracts.identity.address) throw new Error("Memberships are awaiting activation on this network.");
  const plan = membershipTerms(quote.tier, quote.months);
  if (quote.contract_id !== client.deployment.contracts.token.address || quote.usd_cents !== plan.totalCents || quote.monthly_credits !== plan.monthlyCredits || Number(quote.expires_at) <= Date.now()) throw new Error("Membership quote changed or expired. Review a new quote.");
  const approve = (value: string): OperationJson => ({ call_contract: { contract_id: cfg.native_token, entry_point: 0x74e21680,
    args: toBase64url(encode("token.appreciation_native_approval", { owner: quote.payer, spender: quote.contract_id, value })) } });
  return [approve(quote.amount), await client.ops.token.purchase_membership({ quote, signature }), approve("0")];
}
