import { Arrays, Crypto, authority, Protobuf, Storage, System, Token as NativeToken, u128 } from "@koinos/sdk-as";
import { token } from "./proto/token";
import { Actor } from "./common/actor";
import { Util } from "./common/util";
import { height } from "./Recharge";

const DAY: u64 = 86400000;
function leap(year: i32): bool { return year % 4 == 0 && (year % 100 != 0 || year % 400 == 0); }
function days(year: i32, month: i32): i32 { return month == 2 ? (leap(year) ? 29 : 28) : ([4, 6, 9, 11].includes(month) ? 30 : 31); }
/** Anchor every boundary to the original day (Jan 31 -> Feb 28 -> Mar 31). */
export function monthBoundary(start: u64, offset: i32): u64 {
  System.require(start < 32503680000000 && offset >= 0 && offset <= 36, "invalid membership date");
  let left = <i32>(start / DAY), year = 1970, month = 1;
  while (left >= (leap(year) ? 366 : 365)) { left -= leap(year) ? 366 : 365; year++; }
  while (left >= days(year, month)) { left -= days(year, month); month++; }
  const day = left + 1, target = month - 1 + offset;
  year += target / 12; month = target % 12 + 1;
  let total = 0;
  for (let y = 1970; y < year; y++) total += leap(y) ? 366 : 365;
  for (let m = 1; m < month; m++) total += days(year, m);
  return <u64>(total + min<i32>(day, days(year, month)) - 1) * DAY + start % DAY;
}
export function membershipPrice(tier: u32, months: u32): u32 {
  System.require(tier >= 1 && tier <= 3 && (months == 1 || months == 3 || months == 6 || months == 12), "unknown membership plan");
  const silver: u32 = months == 1 ? 700 : months == 3 ? 600 : months == 6 ? 550 : 500;
  return (silver + (tier - 1) * 200) * months;
}
export class Memberships {
  id: Uint8Array = System.getContractId();
  config: Storage.Obj<token.membership_config> = new Storage.Obj<token.membership_config>(this.id, 50, token.membership_config.decode, token.membership_config.encode, null);
  purchases: Storage.Map<Uint8Array, token.membership_purchase> = new Storage.Map<Uint8Array, token.membership_purchase>(this.id, 51, token.membership_purchase.decode, token.membership_purchase.encode, null);
  schedules: Storage.Map<Uint8Array, token.membership_schedule> = new Storage.Map<Uint8Array, token.membership_schedule>(this.id, 52, token.membership_schedule.decode, token.membership_schedule.encode, () => new token.membership_schedule());
  init(value: token.membership_config | null): void {
    System.requireAuthority(authority.authorization_type.contract_call, this.id);
    System.require(this.config.get() == null && value != null, "memberships already activated or missing configuration");
    const c = value!;
    Util.requireAddress(c.identity, "identity"); Util.requireAddress(c.native_token, "KOIN");
    Util.requireAddress(c.treasury, "membership treasury"); Util.requireAddress(c.ai_treasury, "KAI treasury"); Util.requireAddress(c.quote_signer, "quote signer");
    System.require(c.version == 1 && !Arrays.equal(c.treasury!, this.id) && !Arrays.equal(c.ai_treasury!, this.id), "invalid membership configuration");
    this.config.put(c);
  }
  setQuoteSigner(address: Uint8Array | null): void {
    System.requireAuthority(authority.authorization_type.contract_call, this.id);
    const c = this.config.get();
    System.require(c != null, "memberships are not activated");
    c!.quote_signer = Util.requireAddress(address, "membership quote signer");
    this.config.put(c!);
    // Existing receipts, schedules, OSAT balances and treasuries are unchanged.
    System.event("osp.token.membership_quote_signer_updated", Protobuf.encode(c!, token.membership_config.encode), []);
  }
  list(account: Uint8Array): token.membership_purchase[] {
    const values = this.schedules.get(account)!.values, active = new Array<token.membership_purchase>(), now = Util.now();
    for (let i = 0; i < values.length; i++) if (values[i].periods[values[i].periods.length - 1] > now) active.push(values[i]);
    return active;
  }
  purchase(args: token.purchase_membership_arguments): token.membership_purchase {
    const c = this.config.get(); System.require(c != null && args.quote != null, "memberships are not activated");
    const q = args.quote!, now = Util.now(), chain = System.getChainId();
    System.require(q.chain_id != null && Arrays.equal(q.chain_id!, chain) && q.contract_id != null && Arrays.equal(q.contract_id!, this.id), "membership quote domain mismatch");
    const account = Util.requireAddress(q.account, "account"), payer = Util.requireAddress(q.payer, "payer");
    System.require(q.version == 1 && q.usd_cents == membershipPrice(q.tier, q.months) && q.monthly_credits == 1000 + (q.tier - 1) * 2000, "membership terms mismatch");
    // Preflight uses the latest head timestamp; block execution uses its own
    // timestamp. Allow bounded issuer skew without changing the signed expiry.
    System.require(q.issued_at <= now + 30000 && q.expires_at > now && q.expires_at > q.issued_at && q.expires_at - q.issued_at <= 300000, "membership quote expired");
    System.require(q.amount > 1 && q.nonce != null && q.nonce!.length == 32 && args.signature != null && args.signature!.length == 65, "invalid membership quote");
    const aiCents = <u64>q.monthly_credits * q.months / 10;
    const allocation = (u128.fromU64(q.amount) * u128.fromU64(aiCents) + u128.fromU64(q.usd_cents - 1)) / u128.fromU64(q.usd_cents);
    System.require(q.ai_amount == allocation.toU64() && q.ai_amount < q.amount, "membership revenue allocation mismatch");
    const digest = System.hash(Crypto.multicodec.sha2_256, Util.concat([Uint8Array.wrap(String.UTF8.encode("OSP-MEMBERSHIP-QUOTE-V1")), Protobuf.encode(q, token.membership_quote.encode)]));
    System.require(digest != null, "quote hash failed");
    const pub = System.recoverPublicKey(args.signature!, digest!);
    System.require(pub != null && Arrays.equal(Crypto.addressFromPublicKey(pub!), c!.quote_signer!), "invalid membership quote signature");
    const key = q.nonce!; System.require(!this.purchases.has(key), "membership already paid; do not pay again");
    System.require(Arrays.equal(Actor.requireAuthorized(c!.identity!, account, null, 0), payer), "membership payer must be the account owner");
    const values = this.list(account);
    let start = now;
    if (values.length > 0) start = values[values.length - 1].periods[values[values.length - 1].periods.length - 1];
    System.require(values.length < 24 && monthBoundary(start, <i32>q.months) <= monthBoundary(now, 36), "membership may be prepaid up to three years");
    const periods = new Array<u64>(); for (let n: u32 = 0; n <= q.months; n++) periods.push(monthBoundary(start, <i32>n));
    const native = new NativeToken(c!.native_token!);
    System.require(native.transfer(payer, c!.ai_treasury!, q.ai_amount), "KAI allocation transfer failed");
    System.require(native.transfer(payer, c!.treasury!, q.amount - q.ai_amount), "membership transfer failed");
    const value = new token.membership_purchase(key, q, periods, System.getTransaction().id, height());
    this.purchases.put(key, value); values.push(value); this.schedules.put(account, new token.membership_schedule(values));
    System.event("osp.token.membership_purchased", Protobuf.encode(new token.membership_purchased_event(value), token.membership_purchased_event.encode), [account, payer]);
    return value;
  }
}
