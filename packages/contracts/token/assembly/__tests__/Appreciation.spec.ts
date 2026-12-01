import { Base58, MockVM, Protobuf, protocol, chain, system_calls } from "@koinos/sdk-as";
import { Token } from "../Token";
import { Appreciation } from "../Appreciation";
import { token } from "../proto/token";
import { identity } from "../proto/identity";
import { publications } from "../proto/publications";
import { Testing } from "../common/testing";

const ID = Base58.decode("122H3z8pc9z9xWpdirvsx1YsbTRwQHEEXu"), ALICE = Base58.decode("1DQzuCcTKacbs9GGScRTU1Hc8BsyARTPqe"), BOB = Base58.decode("1BrPkP7JhBwT4MuRDMWiiysGEu4XkyXuCH"), DEP = Base58.decode("1NvZvWNqDX7t93inmLBvbv6kxhpEZYRFWK");
let c!: Appreciation;
const POST = new Uint8Array(32).fill(7), NONCE = new Uint8Array(16).fill(8);
function response(bytes: Uint8Array): system_calls.exit_arguments { return new system_calls.exit_arguments(0, new chain.result(bytes)); }
function owner(): system_calls.exit_arguments { return response(Protobuf.encode(new identity.resolve_actor_result(true, ALICE, ""), identity.resolve_actor_result.encode)); }
function nativeBalance(value: u64): system_calls.exit_arguments { return response(Protobuf.encode(new token.balance_of_result(value), token.balance_of_result.encode)); }
function setup(): void {
  Testing.setup(ID); Testing.authorize([ID]); c = new Appreciation();
  c.init(new token.init_appreciation_arguments(DEP, DEP, DEP)); MockVM.commitTransaction();
}
function bundle(remove: bool = false): void {
  const tx = new protocol.transaction();
  tx.operations = [new protocol.operation(), new protocol.operation()];
  tx.operations[0].call_contract = new protocol.call_contract_operation(DEP, 0x27597608, Protobuf.encode(new publications.react_arguments(ALICE, POST, 1, remove), publications.react_arguments.encode));
  tx.operations[1].call_contract = new protocol.call_contract_operation(ID, 0xb80a78d3, Protobuf.encode(new token.tip_reaction_arguments(ALICE, POST, 1, 25000000, NONCE), token.tip_reaction_arguments.encode));
  MockVM.setTransaction(tx);
}
function tipMocks(author: Uint8Array = BOB): void {
  const p = new publications.post_record(); p.author = author;
  MockVM.setCallContractResults([owner(), response(Protobuf.encode(new publications.get_post_result(p), publications.get_post_result.encode))]);
  Testing.authorize([ALICE]);
}
describe("Open Social Appreciation Token", (): void => {
  beforeEach(setup);
  it("uses fractional units without activating the legacy reward economy", (): void => {
    const t = new Token();
    expect(t.decimals(new token.decimals_arguments()).value).toBe(8);
    expect(t.name(new token.name_arguments()).value).toBe("Open Social Appreciation Token");
    expect(t.get_appreciation_config(new token.get_appreciation_config_arguments()).value!.version).toBe(1);
    expect(t.config.get() == null).toBe(true);
  });
  it("issues only after the authorized KOIN deposit succeeds", (): void => {
    Testing.authorize([ALICE]);
    MockVM.setCallContractResults([owner(), response(new Uint8Array(0)), nativeBalance(100000000)]);
    c.deposit(new token.deposit_appreciation_arguments(ALICE, ALICE, 100000000, NONCE));
    expect(c.balances.get(ALICE)!.value).toBe(100000000);
    expect(c.cfg().supply).toBe(100000000);
    expect(Testing.eventNames().includes("osp.token.appreciation_deposited")).toBe(true);
  });
  it("rejects an unauthorized depositor and cannot reuse a payment nonce", (): void => {
    Testing.authorize([ALICE]); MockVM.setCallContractResults([owner()]);
    expect((): void => { c.deposit(new token.deposit_appreciation_arguments(ALICE, BOB, 1, NONCE)); }).toThrow();
    c.fresh(ALICE, NONCE); MockVM.commitTransaction();
    expect((): void => { c.fresh(ALICE, NONCE); }).toThrow();
  });
  it("moves a quarter OSAT to the recorded author and keeps supply unchanged", (): void => {
    c.credit(ALICE, 100000000); const cfg = c.cfg(); cfg.supply = 100000000; c.config.put(cfg); bundle(); tipMocks();
    c.tip(new token.tip_reaction_arguments(ALICE, POST, 1, 25000000, NONCE));
    expect(c.balances.get(ALICE)!.value).toBe(75000000);
    expect(c.balances.get(BOB)!.value).toBe(25000000);
    expect(c.earnings.get(POST)!.value).toBe(25000000);
    expect(c.cfg().supply).toBe(100000000);
  });
  it("rejects removed reactions, mismatched reaction codes and self tipping", (): void => {
    c.credit(ALICE, 100000000); bundle(true); tipMocks(); MockVM.commitTransaction();
    expect((): void => { c.tip(new token.tip_reaction_arguments(ALICE, POST, 1, 25000000, NONCE)); }).toThrow();
    bundle(); tipMocks();
    expect((): void => { c.tip(new token.tip_reaction_arguments(ALICE, POST, 2, 25000000, NONCE)); }).toThrow();
    bundle(); tipMocks(ALICE);
    expect((): void => { c.tip(new token.tip_reaction_arguments(ALICE, POST, 1, 25000000, NONCE)); }).toThrow();
  });
  it("cannot tip when the OSAT balance is insufficient", (): void => {
    bundle(); tipMocks();
    expect((): void => { c.tip(new token.tip_reaction_arguments(ALICE, POST, 1, 25000000, NONCE)); }).toThrow();
  });
  it("burns the redeemed amount and pays only the current signing owner", (): void => {
    c.credit(ALICE, 100000000); const cfg = c.cfg(); cfg.supply = 100000000; c.config.put(cfg);
    Testing.authorize([ALICE]); MockVM.setCallContractResults([owner(), nativeBalance(100000000), response(new Uint8Array(0))]);
    c.redeem(new token.redeem_appreciation_arguments(ALICE, ALICE, 25000000, NONCE));
    expect(c.balances.get(ALICE)!.value).toBe(75000000); expect(c.cfg().supply).toBe(75000000);
    expect(Testing.eventNames().includes("osp.token.appreciation_redeemed")).toBe(true);
  });
});
