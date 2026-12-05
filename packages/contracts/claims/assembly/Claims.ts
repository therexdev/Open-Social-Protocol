import { System, Storage, Protobuf, Arrays, authority } from "@koinos/sdk-as";
import { claims } from "./proto/claims";
import { Util } from "./common/util";
import { ContentReference } from "./common/content";
System.setSystemBufferSize(128 * 1024);
const DAY: u64 = 86400000;
export class Claims {
  id: Uint8Array = System.getContractId();
  config: Storage.Obj<claims.get_status_result> = new Storage.Obj<claims.get_status_result>(this.id, 1, claims.get_status_result.decode, claims.get_status_result.encode, null);
  records: Storage.Map<Uint8Array, claims.claim_record> = new Storage.Map<Uint8Array, claims.claim_record>(this.id, 2, claims.claim_record.decode, claims.claim_record.encode, null);
  ballots: Storage.Map<Uint8Array, claims.ballot> = new Storage.Map<Uint8Array, claims.ballot>(this.id, 3, claims.ballot.decode, claims.ballot.encode, null);
  counters: Storage.Map<Uint8Array, claims.counter> = new Storage.Map<Uint8Array, claims.counter>(this.id, 4, claims.counter.decode, claims.counter.encode, null);
  indexes: Storage.Map<Uint8Array, claims.claim_ref> = new Storage.Map<Uint8Array, claims.claim_ref>(this.id, 5, claims.claim_ref.decode, claims.claim_ref.encode, null);
  history: Storage.Map<Uint8Array, claims.history_entry> = new Storage.Map<Uint8Array, claims.history_entry>(this.id, 6, claims.history_entry.decode, claims.history_entry.encode, null);
  results: Storage.Map<Uint8Array, claims.result_change> = new Storage.Map<Uint8Array, claims.result_change>(this.id, 7, claims.result_change.decode, claims.result_change.encode, null);
  set_publications(args: claims.set_publications_arguments): claims.set_publications_result {
    System.requireAuthority(authority.authorization_type.contract_call, this.id);
    const address = Util.requireAddress(args.address, "publications"), old = this.config.get();
    System.require(old == null || Arrays.equal(old!.publications!, address), "Publications dependency is immutable");
    this.config.put(old == null ? new claims.get_status_result(2, address) : old!); return new claims.set_publications_result();
  }
  get_status(args: claims.get_status_arguments): claims.get_status_result { const c = this.config.get(); if (c != null) { c!.version = 2; c!.admin_version = 1; } return c == null ? new claims.get_status_result() : c!; }
  set_result_admin(args: claims.set_result_admin_arguments): claims.set_result_admin_result {
    System.requireAuthority(authority.authorization_type.contract_call, this.id);
    const c = this.config.get(); System.require(c != null, "configure Publications first");
    const next: Uint8Array | null = Util.isEmpty(args.address) ? null : Util.requireAddress(args.address, "result admin");
    const previous = c!.result_admin; c!.result_admin = next; this.config.put(c!);
    System.event("osp.claims.result_admin_changed", Protobuf.encode(new claims.result_admin_changed_event(previous, next, Util.now()), claims.result_admin_changed_event.encode), [this.id]);
    return new claims.set_result_admin_result();
  }
  relay(): void { const c = this.config.get(), caller = System.getCaller().caller; System.require(c != null && caller != null && Arrays.equal(c!.publications!, caller!), "only Publications may relay claims"); }
  hash(v: Uint8Array | null): Uint8Array { const id = Util.requireBytes(v, 32, "post id"); System.require(id.length == 32, "post id must be 32 bytes"); return id; }
  scope(kind: u8, key: Uint8Array | null = null): Uint8Array { const prefix = new Uint8Array(1); prefix[0] = kind; return key == null ? prefix : Util.concat([prefix, key!]); }
  total(scope: Uint8Array): u64 { const c = this.counters.get(scope); return c == null ? 0 : c!.count; }
  add(scope: Uint8Array, id: Uint8Array): void { const count = this.total(scope) + 1; this.counters.put(scope, new claims.counter(count)); this.indexes.put(Util.concat([scope, Util.u64be(count)]), new claims.claim_ref(id)); }
  effective(c: claims.claim_record | null): claims.claim_record | null { if (c != null && c!.outcome == 0 && Util.now() >= c!.expires_at) c!.outcome = c!.rules_version == 2 ? 4 : 3; return c; }
  remember(c: claims.claim_record, actor: Uint8Array, option: u32): claims.ballot {
    const key = Util.concat([c.post_id!, actor]), previous = this.ballots.get(key), now = Util.now();
    if (previous == null) { this.add(this.scope(3, actor), c.post_id!); this.add(this.scope(5, c.post_id), actor); }
    const b = new claims.ballot(c.post_id, actor, option, previous == null ? option : previous!.first_option, previous == null ? now : previous!.first_at, now, previous == null ? 0 : previous!.changes + 1);
    b.updated_block = System.getHeadInfo().head_topology!.height + 1;
    this.ballots.put(key, b); c.history_count++;
    this.history.put(Util.concat([c.post_id!, Util.u64be(c.history_count)]), new claims.history_entry(b, now, System.getHeadInfo().head_topology!.height + 1));
    return b;
  }
  emit(c: claims.claim_record, b: claims.ballot | null = null): void { this.records.put(c.post_id!, c); System.event("osp.claims.changed", Protobuf.encode(new claims.changed_event(c.post_id, c, b, Util.now()), claims.changed_event.encode), [c.author!]); }
  register_claim(args: claims.register_claim_arguments): claims.register_claim_result {
    this.relay(); const id = this.hash(args.post_id), author = Util.requireAddress(args.author, "author"), now = Util.now();
    System.require(!this.records.has(id), "claim already registered"); this.hash(args.content_hash);
    System.require(ContentReference.text(args.snapshot_ref!, 16384), "claim text must be content-addressed");
    System.require(args.rules_version == 2 && args.voting_days == 0, "use the updated prediction rules");
    System.require(args.confirms_at >= now + 8 * DAY && args.confirms_at <= now + 3660 * DAY, "confirmation needs 24 hours voting plus seven days");
    const latest = args.confirms_at - 7 * DAY, cap = now + 30 * DAY;
    const expected = latest < cap ? latest : cap;
    System.require(args.closes_at >= now + DAY && args.closes_at <= latest && args.closes_at <= cap && args.closes_at >= expected - 300000 && args.closes_at <= expected + 300000, "voting deadline must match the automatic period");
    System.require(args.expires_at == args.confirms_at + 14 * DAY, "confirmation window must be fourteen days");
    System.require(Util.isEmpty(args.resolver) || Arrays.equal(args.resolver!, author), "the claim owner must confirm");
    if (!Util.isEmpty(args.parent_id)) { const parent = this.hash(args.parent_id); System.require(this.records.has(parent), "referenced claim not found"); this.add(this.scope(2, parent), id); }
    const resolver = author;
    const c = new claims.claim_record(id, author, args.content_hash, args.snapshot_ref, now, args.closes_at, args.confirms_at, args.expires_at, args.parent_id, resolver, 1, 0, 0, "", 0, 0, 0);
    c.rules_version = 2;
    c.created_block = System.getHeadInfo().head_topology!.height + 1;
    this.add(this.scope(0), id); this.add(this.scope(1, author), id);
    const b = this.remember(c, author, 0); this.emit(c, b); return new claims.register_claim_result();
  }
  record_answer(args: claims.record_answer_arguments): claims.record_answer_result {
    this.relay(); const id = this.hash(args.post_id), actor = Util.requireAddress(args.actor, "actor"), c = this.records.get(id);
    System.require(c != null, "claim not found"); System.require(Util.now() < c!.closes_at && c!.outcome == 0, "claim voting is closed");
    System.require(args.option < 2, "choose Agree or Disagree"); System.require(!Arrays.equal(actor, c!.author!) || args.option == 0, "publish a new claim to change your own prediction");
    const previous = this.ballots.get(Util.concat([id, actor])); System.require(previous == null || previous!.option != args.option, "answer already selected");
    System.require(c!.agrees + c!.disagrees < 1000000 || previous != null, "claim capacity reached");
    if (previous != null) { if (previous!.option == 0) c!.agrees--; else c!.disagrees--; }
    if (args.option == 0) c!.agrees++; else c!.disagrees++;
    const b = this.remember(c!, actor, args.option); this.emit(c!, b); return new claims.record_answer_result();
  }
  record_result(args: claims.record_result_arguments): claims.record_result_result {
    this.relay(); const c = this.records.get(this.hash(args.post_id)), actor = Util.requireAddress(args.actor, "actor"), now = Util.now();
    System.require(c != null && c!.outcome == 0, "claim missing or already resolved"); System.require(now >= c!.confirms_at, "confirmation date has not arrived");
    if (c!.rules_version == 2) {
      System.require(now < c!.expires_at, "confirmation window ended; claim is Unconfirmed");
      System.require(Arrays.equal(actor, c!.author!), "only the claim owner may confirm");
      System.require(args.outcome == 1 || args.outcome == 2, "confirm Right or Wrong");
      System.require(ContentReference.text(args.evidence_ref!, 16384), "content-addressed confirmation is required");
    } else {
    System.require(args.outcome >= 1 && args.outcome <= 3, "invalid outcome");
    if (now >= c!.expires_at) System.require(args.outcome == 3, "expired claims can only become Invalid");
    else { System.require(Arrays.equal(actor, c!.resolver!), "only the designated resolver may confirm"); System.require(ContentReference.text(args.evidence_ref!, 16384), "content-addressed evidence is required"); }
    }
    this.saveResult(c!, actor, args.outcome, args.evidence_ref!, this.hash(args.resolution_post), false);
    this.emit(c!); return new claims.record_result_result();
  }
  snapshot(c: claims.claim_record): claims.result_snapshot {
    const expired = c.outcome == 0 && Util.now() >= c.expires_at;
    return new claims.result_snapshot(expired ? (c.rules_version == 2 ? 4 : 3) : c.outcome, c.outcome == 0 ? null : c.resolver,
      c.evidence_ref, expired ? c.expires_at : c.resolved_at, c.resolved_block, c.resolution_post, c.result_revision, c.admin_corrected);
  }
  saveResult(c: claims.claim_record, actor: Uint8Array, outcome: u32, evidence: string, post: Uint8Array, admin: bool): void {
    const previous = this.snapshot(c);
    c.result_revision++; c.outcome = outcome; c.evidence_ref = evidence; c.resolved_at = Util.now(); c.resolution_post = post;
    c.resolved_block = System.getHeadInfo().head_topology!.height + 1; c.resolver = actor; c.admin_corrected = admin;
    const change = new claims.result_change(previous, this.snapshot(c));
    this.results.put(Util.concat([c.post_id!, Util.u64be(c.result_revision)]), change);
    if (admin) System.event("osp.claims.result_corrected", Protobuf.encode(new claims.result_corrected_event(c.post_id, change), claims.result_corrected_event.encode), [c.author!, actor]);
  }
  correct_result(args: claims.correct_result_arguments): claims.correct_result_result {
    this.relay(); const config = this.config.get(), actor = Util.requireAddress(args.actor, "actor");
    System.require(config != null && !Util.isEmpty(config!.result_admin) && Arrays.equal(actor, config!.result_admin!), "only the configured result admin may correct");
    const c = this.records.get(this.hash(args.post_id)); System.require(c != null, "claim not found");
    System.require(Util.now() >= c!.confirms_at, "confirmation date has not arrived");
    System.require(c!.result_revision == args.expected_revision && this.snapshot(c!).outcome == args.expected_outcome, "result changed; refresh before correcting");
    System.require(args.outcome == 1 || args.outcome == 2 || args.outcome == 4, "correct to Right, Wrong or Unconfirmed");
    System.require(args.outcome != this.snapshot(c!).outcome, "result is already selected");
    System.require(args.evidence_ref != null && ContentReference.text(args.evidence_ref!, 16384), "a public content-addressed correction reason is required");
    this.saveResult(c!, actor, args.outcome, args.evidence_ref!, this.hash(args.resolution_post), true);
    this.emit(c!); return new claims.correct_result_result();
  }
  get_result_history(args: claims.get_result_history_arguments): claims.get_result_history_result {
    const id = this.hash(args.post_id), c = this.records.get(id);
    let i = c == null ? 0 : args.cursor == 0 || args.cursor > c!.result_revision ? c!.result_revision : args.cursor;
    const values = new Array<claims.result_change>(), limit = this.limit(args.limit);
    while (i > 0 && values.length < <i32>limit) { const value = this.results.get(Util.concat([id, Util.u64be(i)])); if (value != null) values.push(value!); i--; }
    return new claims.get_result_history_result(values, i, Util.now());
  }
  get_claim(args: claims.get_claim_arguments): claims.get_claim_result { const id = this.hash(args.post_id); return new claims.get_claim_result(this.effective(this.records.get(id)), Util.isEmpty(args.viewer) ? null : this.ballots.get(Util.concat([id, Util.requireAddress(args.viewer, "viewer")])), Util.now()); }
  limit(n: u32): u32 { return n == 0 ? 20 : (n > 30 ? 30 : n); }
  list_claims(args: claims.list_claims_arguments): claims.list_claims_result {
    const scope = !Util.isEmpty(args.parent_id) ? this.scope(2, this.hash(args.parent_id)) : !Util.isEmpty(args.author) ? this.scope(1, Util.requireAddress(args.author, "author")) : this.scope(0);
    let i = args.cursor == 0 || args.cursor > this.total(scope) ? this.total(scope) : args.cursor;
    const values = new Array<claims.call_view>(), limit = this.limit(args.limit);
    while (i > 0 && values.length < <i32>limit) { const ref = this.indexes.get(Util.concat([scope, Util.u64be(i)])); if (ref != null) { const c = this.effective(this.records.get(ref!.id!)); values.push(new claims.call_view(c, Util.isEmpty(args.viewer) ? null : this.ballots.get(Util.concat([ref!.id!, args.viewer!])))); } i--; }
    return new claims.list_claims_result(values, i, Util.now());
  }
  list_calls(args: claims.list_calls_arguments): claims.list_calls_result {
    const account = Util.requireAddress(args.account, "account"), scope = this.scope(3, account); let i = args.cursor == 0 || args.cursor > this.total(scope) ? this.total(scope) : args.cursor;
    const values = new Array<claims.call_view>(), limit = this.limit(args.limit);
    while (i > 0 && values.length < <i32>limit) { const ref = this.indexes.get(Util.concat([scope, Util.u64be(i)])); if (ref != null) values.push(new claims.call_view(this.effective(this.records.get(ref!.id!)), this.ballots.get(Util.concat([ref!.id!, account])))); i--; }
    return new claims.list_calls_result(values, i, Util.now());
  }
  get_history(args: claims.get_history_arguments): claims.get_history_result {
    const id = this.hash(args.post_id), c = this.records.get(id); let i = c == null ? 0 : args.cursor == 0 || args.cursor > c!.history_count ? c!.history_count : args.cursor;
    const values = new Array<claims.history_entry>(), limit = this.limit(args.limit);
    while (i > 0 && values.length < <i32>limit) { const value = this.history.get(Util.concat([id, Util.u64be(i)])); if (value != null) values.push(value!); i--; }
    return new claims.get_history_result(values, i, Util.now());
  }
  list_participants(args: claims.list_participants_arguments): claims.list_participants_result {
    const id = this.hash(args.post_id), scope = this.scope(5, id); let i = args.cursor == 0 || args.cursor > this.total(scope) ? this.total(scope) : args.cursor;
    const values = new Array<claims.ballot>(), limit = this.limit(args.limit);
    while (i > 0 && values.length < <i32>limit) { const ref = this.indexes.get(Util.concat([scope, Util.u64be(i)])); if (ref != null) { const b = this.ballots.get(Util.concat([id, ref!.id!])); if (b != null) values.push(b!); } i--; }
    return new claims.list_participants_result(values, i, Util.now());
  }
}
