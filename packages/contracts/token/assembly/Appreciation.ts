import { Arrays, Crypto, authority, Protobuf, Storage, System, Token as NativeToken } from "@koinos/sdk-as";
import { token } from "./proto/token";
import { publications } from "./proto/publications";
import { Actor } from "./common/actor";
import { Util } from "./common/util";

/** Independent state spaces: no migration of the legacy OSAT reward balances. */
export class Appreciation {
  id: Uint8Array = System.getContractId();
  config: Storage.Obj<token.appreciation_config> = new Storage.Obj<token.appreciation_config>(this.id, 40, token.appreciation_config.decode, token.appreciation_config.encode, null);
  balances: Storage.Map<Uint8Array, token.appreciation_balance> = new Storage.Map<Uint8Array, token.appreciation_balance>(this.id, 41, token.appreciation_balance.decode, token.appreciation_balance.encode, () => new token.appreciation_balance());
  earnings: Storage.Map<Uint8Array, token.appreciation_balance> = new Storage.Map<Uint8Array, token.appreciation_balance>(this.id, 42, token.appreciation_balance.decode, token.appreciation_balance.encode, () => new token.appreciation_balance());
  nonces: Storage.Map<Uint8Array, token.appreciation_balance> = new Storage.Map<Uint8Array, token.appreciation_balance>(this.id, 43, token.appreciation_balance.decode, token.appreciation_balance.encode, null);
  cfg(): token.appreciation_config { const cfg = this.config.get(); System.require(cfg != null, "OSAT appreciation is not activated"); return cfg!; }
  init(args: token.init_appreciation_arguments): void {
    System.requireAuthority(authority.authorization_type.contract_call, this.id);
    System.require(this.config.get() == null, "OSAT appreciation already initialized");
    this.config.put(new token.appreciation_config(Util.requireAddress(args.identity, "identity"), Util.requireAddress(args.publications, "publications"), Util.requireAddress(args.native_token, "KOIN contract"), 0, 1));
  }
  authorize(account: Uint8Array): Uint8Array { return Actor.requireAuthorized(this.cfg().identity!, account, null, 0); }
  fresh(account: Uint8Array, nonce: Uint8Array | null): void {
    System.require(nonce != null && nonce!.length == 16, "OSAT operation nonce must be 16 bytes");
    const key = Util.concat([account, nonce!]);
    System.require(!this.nonces.has(key), "OSAT operation already processed; do not pay again");
    this.nonces.put(key, new token.appreciation_balance(1));
  }
  credit(account: Uint8Array, amount: u64): void {
    const balance = this.balances.get(account)!;
    System.require(balance.value <= u64.MAX_VALUE - amount, "OSAT balance overflow");
    balance.value += amount; this.balances.put(account, balance);
  }
  debit(account: Uint8Array, amount: u64): void {
    const balance = this.balances.get(account)!;
    System.require(amount > 0 && balance.value >= amount, "Not enough OSAT. Add OSAT in your wallet.");
    balance.value -= amount; this.balances.put(account, balance);
  }
  deposit(args: token.deposit_appreciation_arguments): void {
    const cfg = this.cfg(), account = Util.requireAddress(args.account, "account"), payer = Util.requireAddress(args.payer, "payer");
    const owner = this.authorize(account);
    System.require(Arrays.equal(owner, payer), "KOIN must come from the signing owner");
    System.require(args.value > 0 && cfg.supply <= u64.MAX_VALUE - args.value, "invalid OSAT purchase amount");
    this.fresh(account, args.nonce);
    const native = new NativeToken(cfg.native_token!);
    // The transaction grants this contract an exact KOIN allowance immediately
    // before this call. No unlimited allowance or custodial signing key is used.
    System.require(native.transfer(payer, this.id, args.value), "KOIN deposit failed");
    cfg.supply += args.value; this.config.put(cfg); this.credit(account, args.value);
    System.require(native.balanceOf(this.id) >= cfg.supply, "insufficient KOIN reserve");
    System.event("osp.token.appreciation_deposited", Protobuf.encode(new token.appreciation_deposited_event(account, payer, args.value, args.nonce), token.appreciation_deposited_event.encode), [account, payer]);
  }
  redeem(args: token.redeem_appreciation_arguments): void {
    const cfg = this.cfg(), account = Util.requireAddress(args.account, "account"), to = Util.requireAddress(args.to, "recipient");
    const owner = this.authorize(account);
    System.require(Arrays.equal(owner, to), "redemption must go to the signing owner");
    System.require(cfg.supply >= args.value, "invalid OSAT supply");
    this.fresh(account, args.nonce); this.debit(account, args.value);
    cfg.supply -= args.value; this.config.put(cfg);
    const native = new NativeToken(cfg.native_token!);
    System.require(native.balanceOf(this.id) >= cfg.supply + args.value, "KOIN redemption reserve unavailable");
    System.require(native.transfer(this.id, to, args.value), "KOIN redemption unavailable; reserve Mana may be locked");
    System.event("osp.token.appreciation_redeemed", Protobuf.encode(new token.appreciation_redeemed_event(account, to, args.value, args.nonce), token.appreciation_redeemed_event.encode), [account, to]);
  }
  contentKey(id: Uint8Array): Uint8Array { return id.length <= 33 ? id : Util.concat([id.slice(0, 1), System.hash(Crypto.multicodec.sha2_256, id)!.slice(2)]); }
  target(id: Uint8Array, account: Uint8Array): publications.post_record {
    if (id.length == 32) {
      const result = System.call(this.cfg().publications!, 0xe7392850, Protobuf.encode(new publications.get_post_arguments(id), publications.get_post_arguments.encode));
      System.require(result.code == 0 && result.res.object != null, "content lookup failed");
      const post = Protobuf.decode<publications.get_post_result>(result.res.object!, publications.get_post_result.decode).value;
      System.require(post != null, "content not found"); return post!;
    }
    System.require((id.length == 33 && id[0] == 1) || (id.length == 65 && id[0] == 2), "invalid content id");
    const result = System.call(this.cfg().publications!, 0x1b115990, Protobuf.encode(new publications.get_music_vote_target_arguments(id.slice(1), account), publications.get_music_vote_target_arguments.encode));
    System.require(result.code == 0 && result.res.object != null, "content lookup failed");
    const post = Protobuf.decode<publications.get_music_vote_target_result>(result.res.object!, publications.get_music_vote_target_result.decode).value;
    System.require(post != null, "content is incomplete or inaccessible"); return post!;
  }
  tip(args: token.tip_reaction_arguments): void {
    const cfg = this.cfg(), account = Util.requireAddress(args.account, "account"), postId = Util.requireBytes(args.post_id, 65, "content id");
    this.authorize(account);
    System.require(args.reaction >= 1 && args.reaction <= 5, "invalid tipping reaction");
    System.require(args.value == 25000000 || args.value == 50000000 || args.value == 75000000 || args.value == 100000000, "choose 0.25, 0.5, 0.75 or 1 OSAT");
    // Bind the payment to the matching reaction in the SAME atomic transaction.
    // A reaction removal can never trigger payment. Requiring exactly one of
    // each also prevents a malformed bundle multiplying one reaction's tips.
    const ops = System.getTransaction().operations;
    System.require(ops.length == 2, "OSAT tips require one reaction and one payment");
    const payment = ops[1].call_contract;
    System.require(Util.isEmpty(System.getCaller().caller) && payment != null && Arrays.equal(payment!.contract_id!, this.id) && payment!.entry_point == 0xb80a78d3, "OSAT payment must be the second top-level operation");
    const call = ops[0].call_contract;
    System.require(call != null && Arrays.equal(call!.contract_id!, cfg.publications!) && call!.entry_point == 0x27597608, "OSAT tip requires a reaction first");
    const reaction = Protobuf.decode<publications.react_arguments>(call!.args!, publications.react_arguments.decode);
    System.require(!reaction.remove && Arrays.equal(reaction.actor!, account) && Arrays.equal(reaction.post_id!, postId) && reaction.reaction == args.reaction, "OSAT tip does not match the reaction");
    const post = this.target(postId, account);
    System.require(post.state == 0, "content is not available for appreciation");
    const recipient = post.author!;
    System.require(!Arrays.equal(account, recipient), "self reactions do not send OSAT");
    this.fresh(account, args.nonce); this.debit(account, args.value); this.credit(recipient, args.value);
    const earned = this.earnings.get(this.contentKey(postId))!;
    System.require(earned.value <= u64.MAX_VALUE - args.value, "OSAT earnings overflow");
    earned.value += args.value; this.earnings.put(this.contentKey(postId), earned);
    const comment = postId.length == 65 || (post.reply_to != null && post.reply_to!.length > 0);
    System.event("osp.token.appreciation_tipped", Protobuf.encode(new token.appreciation_tipped_event(account, recipient, postId, args.reaction, args.value, earned.value, args.nonce, comment), token.appreciation_tipped_event.encode), [account, recipient]);
  }
}
