import { Arrays, Base58, MockVM, Protobuf, protocol, chain, system_calls } from "@koinos/sdk-as";
import { Memberships, monthBoundary, membershipPrice } from "../Memberships";
import { token } from "../proto/token";
import { identity } from "../proto/identity";
import { Testing } from "../common/testing";
import { QUOTE_TIME, QUOTE_CHAIN, QUOTE_SIGNER, signedMembership } from "./membershipFixture";
import {ROTATED_SIGNER,rotatedMembership} from "./membershipRotationFixture";
const ID=Base58.decode("122H3z8pc9z9xWpdirvsx1YsbTRwQHEEXu"),ALICE=Base58.decode("1DQzuCcTKacbs9GGScRTU1Hc8BsyARTPqe"),BOB=Base58.decode("1BrPkP7JhBwT4MuRDMWiiysGEu4XkyXuCH"),DEP=Base58.decode("1NvZvWNqDX7t93inmLBvbv6kxhpEZYRFWK");
let c!:Memberships;
function setup():void {
  Testing.setup(ID,QUOTE_TIME);MockVM.setChainId(QUOTE_CHAIN);Testing.authorize([ID]);c=new Memberships();
  c.init(new token.membership_config(DEP,DEP,BOB,DEP,QUOTE_SIGNER,1));MockVM.commitTransaction();
  const tx=new protocol.transaction();tx.id=new Uint8Array(34).fill(4);MockVM.setTransaction(tx);
  Testing.authorize([ALICE]);
  MockVM.setCallContractResults([new system_calls.exit_arguments(0,new chain.result(Protobuf.encode(new identity.resolve_actor_result(true,ALICE,""),identity.resolve_actor_result.encode))),new system_calls.exit_arguments(0,new chain.result(new Uint8Array(0))),new system_calls.exit_arguments(0,new chain.result(new Uint8Array(0)))]);
}
describe("Paid memberships",()=>{
  beforeEach(setup);
  it("verifies a server signature and records calendar terms without minting OSAT",()=>{
    const p=c.purchase(signedMembership());expect(p.quote!.usd_cents).toBe(1800);expect(p.periods.length).toBe(4);
    expect(p.periods[1]).toBe(1803816000000); // Feb 28 2027, noon UTC
    expect(p.periods[2]).toBe(1806494400000); // Mar 31 2027, noon UTC
    expect(c.list(ALICE).length).toBe(1);expect(Arrays.equal(p.transaction_id!,new Uint8Array(34).fill(4))).toBe(true);
    expect(Testing.eventNames().includes("osp.token.membership_purchased")).toBe(true);
  });
  it("prices every term exactly and keeps $4 monthly on annual plans after credits",()=>{
    expect(membershipPrice(1,1)).toBe(700);expect(membershipPrice(1,3)).toBe(1800);expect(membershipPrice(1,6)).toBe(3300);expect(membershipPrice(1,12)).toBe(6000);
    expect(membershipPrice(2,12)).toBe(8400);expect(membershipPrice(3,12)).toBe(10800);
  });
  it("only the contract owner can rotate quote signing authority",()=>{
    expect(()=>{c.setQuoteSigner(BOB);}).toThrow();
    Testing.authorize([ID]);c.setQuoteSigner(BOB);
    expect(Arrays.equal(c.config.get()!.quote_signer!,BOB)).toBe(true);
    expect(Arrays.equal(c.config.get()!.treasury!,BOB)).toBe(true);
    expect(Arrays.equal(c.config.get()!.ai_treasury!,DEP)).toBe(true);
    expect(()=>{c.setQuoteSigner(new Uint8Array(2));}).toThrow();
  });
  it("signer rotation preserves paid receipts and rejects the previous signer's new quotes",()=>{
    const paid=c.purchase(signedMembership());MockVM.commitTransaction();
    Testing.authorize([ID]);c.setQuoteSigner(BOB);MockVM.commitTransaction();
    expect(c.list(ALICE).length).toBe(1);
    expect(c.purchases.get(paid.id!)!.quote!.amount).toBe(paid.quote!.amount);
    Testing.authorize([ALICE]);expect(()=>{c.purchase(signedMembership());}).toThrow();
  });
  it("accepts the independent service's cross-runtime signature after owner rotation",()=>{
    Testing.authorize([ID]);c.setQuoteSigner(ROTATED_SIGNER);MockVM.commitTransaction();Testing.authorize([ALICE]);
    const value=c.purchase(rotatedMembership());expect(value.quote!.tier).toBe(2);expect(value.quote!.monthly_credits).toBe(3000);
    expect(value.quote!.amount).toBe(9000000000);expect(c.list(ALICE).length).toBe(1);
  });
  it("rejects altered conversion, terms, allocation and payer",()=>{
    expect(()=>{const a=signedMembership();a.quote!.amount++;c.purchase(a);}).toThrow();
    expect(()=>{const a=signedMembership();a.quote!.monthly_credits=5000;c.purchase(a);}).toThrow();
    expect(()=>{const a=signedMembership();a.quote!.ai_amount++;c.purchase(a);}).toThrow();
    expect(()=>{const a=signedMembership();a.quote!.payer=BOB;c.purchase(a);}).toThrow();
  });
  it("rejects replay and expiry and hides expired badges",()=>{
    c.purchase(signedMembership());MockVM.commitTransaction();expect(()=>{c.purchase(signedMembership());}).toThrow();
    Testing.setTime(monthBoundary(QUOTE_TIME,3));expect(c.list(ALICE).length).toBe(0);
    expect(()=>{c.purchase(signedMembership());}).toThrow();
  });
  it("uses leap-year and anchored month-end boundaries",()=>{
    expect(monthBoundary(1706702400000,1)).toBe(1709208000000); // Jan 31 -> Feb 29, 2024
    expect(monthBoundary(1706702400000,2)).toBe(1711886400000); // -> Mar 31
  });
});
