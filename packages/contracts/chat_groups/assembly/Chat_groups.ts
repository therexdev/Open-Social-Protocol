import { System, Storage, Protobuf, Arrays, Crypto, authority } from "@koinos/sdk-as";
import { chat_groups } from "./proto/chat_groups";
import { identity } from "./proto/identity";
import { Util } from "./common/util";
import { RESOLVE_ACTOR_ENTRY_POINT } from "./common/actor";

System.setSystemBufferSize(128 * 1024);

export class Chat_groups {
  id: Uint8Array = System.getContractId();
  groups: Storage.Map<Uint8Array, chat_groups.group_record> = new Storage.Map<Uint8Array, chat_groups.group_record>(this.id, 1, chat_groups.group_record.decode, chat_groups.group_record.encode, null);
  config: Storage.Obj<chat_groups.get_status_result> = new Storage.Obj<chat_groups.get_status_result>(this.id, 2, chat_groups.get_status_result.decode, chat_groups.get_status_result.encode, null);
  set_identity_contract(args: chat_groups.set_identity_contract_arguments): chat_groups.set_identity_contract_result {
    System.requireAuthority(authority.authorization_type.contract_call, this.id);
    this.config.put(new chat_groups.get_status_result(2, Util.requireAddress(args.address, "identity")));
    return new chat_groups.set_identity_contract_result();
  }
  get_status(args: chat_groups.get_status_arguments): chat_groups.get_status_result {
    const c = this.config.get(); return c != null ? new chat_groups.get_status_result(2, c!.identity) : new chat_groups.get_status_result();
  }
  get_group(args: chat_groups.get_group_arguments): chat_groups.get_group_result {
    return new chat_groups.get_group_result(this.groups.get(this.id32(args.id)));
  }
  id32(v: Uint8Array | null): Uint8Array { const b = Util.requireBytes(v, 32, "id"); System.require(b.length == 32, "id must be 32 bytes"); return b; }
  same(a: Uint8Array | null, b: Uint8Array | null): bool { return a != null && b != null && Arrays.equal(a!, b!); }
  member(g: chat_groups.group_state, account: Uint8Array): chat_groups.member | null {
    for (let i = 0; i < g.members.length; i++) if (this.same(g.members[i].account, account)) return g.members[i];
    return null;
  }
  contains(xs: Uint8Array[], value: Uint8Array): bool { for (let i = 0; i < xs.length; i++) if (Arrays.equal(xs[i], value)) return true; return false; }
  allowed(g: chat_groups.group_state, account: Uint8Array, r: chat_groups.access_rule | null): bool {
    const m = this.member(g, account);
    if (m == null || r == null || g.closed) return false;
    if (r!.everyone || this.contains(r!.people, account)) return true;
    for (let i = 0; i < r!.tags.length; i++) if (this.contains(m!.tags, r!.tags[i])) return true;
    return false;
  }
  room(g: chat_groups.group_state, id: Uint8Array): chat_groups.channel | null {
    for (let i = 0; i < g.channels.length; i++) if (this.same(g.channels[i].id, id)) return g.channels[i]; return null;
  }
  checkRule(r: chat_groups.access_rule | null, tags: Uint8Array[]): void {
    System.require(r != null, "missing permission rule");
    System.require(r!.people.length <= 128 && r!.tags.length <= 32, "permission too large");
    for (let i = 0; i < r!.people.length; i++) { Util.requireAddress(r!.people[i], "permission account"); for (let j = 0; j < i; j++) System.require(!Arrays.equal(r!.people[i], r!.people[j]), "duplicate permission account"); }
    for (let i = 0; i < r!.tags.length; i++) { System.require(this.contains(tags, r!.tags[i]), "unknown permission tag"); for (let j = 0; j < i; j++) System.require(!Arrays.equal(r!.tags[i], r!.tags[j]), "duplicate permission tag"); }
  }
  validate(g: chat_groups.group_state): void {
    Util.requireAddress(g.owner, "owner"); this.id32(g.metadata_hash);
    if (!Util.isEmpty(g.admission_authority)) Util.requireAddress(g.admission_authority, "admission authority");
    System.require(g.members.length > 0 && g.members.length <= 128, "group needs 1-128 members");
    System.require(g.channels.length > 0 && g.channels.length <= 32, "group needs 1-32 channels");
    System.require(g.tags.length <= 32, "too many tags");
    const tags = new Array<Uint8Array>();
    for (let i = 0; i < g.tags.length; i++) { const id = this.id32(g.tags[i].id); this.id32(g.tags[i].metadata_hash); System.require(!this.contains(tags, id), "duplicate tag"); tags.push(id); }
    const accounts = new Array<Uint8Array>();
    for (let i = 0; i < g.members.length; i++) {
      const m = g.members[i], a = Util.requireAddress(m.account, "member");
      System.require(!this.contains(accounts, a), "duplicate member"); accounts.push(a);
      System.require(m.tags.length <= 32, "too many member tags");
      for (let j = 0; j < m.tags.length; j++) { System.require(this.contains(tags, m.tags[j]), "unknown member tag"); for (let k = 0; k < j; k++) System.require(!Arrays.equal(m.tags[j], m.tags[k]), "duplicate member tag"); }
    }
    System.require(this.member(g, g.owner!) != null, "owner must be a member");
    this.checkRule(g.create_channels, tags);
    const rooms = new Array<Uint8Array>();
    for (let i = 0; i < g.channels.length; i++) {
      const c = g.channels[i], id = this.id32(c.id); this.id32(c.metadata_hash);
      System.require(!this.contains(rooms, id), "duplicate channel"); rooms.push(id);
      this.checkRule(c.view, tags); this.checkRule(c.send, tags); this.checkRule(c.upload, tags); this.checkRule(c.react, tags); this.checkRule(c.moderate, tags); this.checkRule(c.manage, tags);
    }
  }
  equalRoom(a: chat_groups.channel, b: chat_groups.channel): bool { return Arrays.equal(Protobuf.encode(a, chat_groups.channel.encode), Protobuf.encode(b, chat_groups.channel.encode)); }
  equalRule(a: chat_groups.access_rule | null, b: chat_groups.access_rule | null): bool {
    if (a == null || b == null) return a == null && b == null;
    return Arrays.equal(Protobuf.encode(a!, chat_groups.access_rule.encode), Protobuf.encode(b!, chat_groups.access_rule.encode));
  }
  authorizeChange(old: chat_groups.group_state, next: chat_groups.group_state, actor: Uint8Array): void {
    System.require(!old.closed, "group closed");
    if (this.same(old.owner, actor)) return;
    System.require(this.member(old, actor) != null, "group member required");
    System.require((Util.isEmpty(old.admission_authority) && Util.isEmpty(next.admission_authority) || this.same(old.admission_authority, next.admission_authority)) && this.same(old.owner, next.owner) && this.same(old.metadata_hash, next.metadata_hash) && old.closed == next.closed && this.equalRule(old.create_channels, next.create_channels), "owner permission required");
    System.require(old.tags.length == next.tags.length, "owner manages tags");
    for (let i = 0; i < old.tags.length; i++) System.require(Arrays.equal(Protobuf.encode(old.tags[i], chat_groups.member_tag.encode), Protobuf.encode(next.tags[i], chat_groups.member_tag.encode)), "owner manages tags");
    const leaving = this.member(next, actor) == null;
    System.require(old.members.length == next.members.length + (leaving ? 1 : 0), "owner manages membership");
    let n = 0;
    for (let i = 0; i < old.members.length; i++) {
      if (leaving && this.same(old.members[i].account, actor)) continue;
      System.require(n < next.members.length && Arrays.equal(Protobuf.encode(old.members[i], chat_groups.member.encode), Protobuf.encode(next.members[n], chat_groups.member.encode)), "owner manages membership and tags"); n++;
    }
    if (leaving) {
      System.require(old.channels.length == next.channels.length, "leave cannot change channels");
      for (let i = 0; i < old.channels.length; i++) System.require(this.equalRoom(old.channels[i], next.channels[i]), "leave cannot change channels");
      return;
    }
    for (let i = 0; i < old.channels.length; i++) {
      const c = old.channels[i], replacement = this.room(next, c.id!);
      if (replacement == null || !this.equalRoom(c, replacement!)) System.require(this.allowed(old, actor, c.view) && this.allowed(old, actor, c.manage), "cannot manage this channel");
    }
    for (let i = 0; i < next.channels.length; i++) if (this.room(old, next.channels[i].id!) == null) System.require(this.allowed(old, actor, old.create_channels), "cannot create channels");
  }
  authorizeAdmission(old: chat_groups.group_state, next: chat_groups.group_state, actor: Uint8Array, signature: Uint8Array | null, digest: Uint8Array): void {
    System.require(!old.closed && !Util.isEmpty(old.admission_authority), "joining is not enabled");
    System.require(signature != null && signature!.length == 65, "admission signature required");
    const key = System.recoverPublicKey(signature!, digest);
    System.require(key != null && this.same(Crypto.addressFromPublicKey(key!), old.admission_authority), "invalid admission signature");
    // Compare the entire serialized state, including all present/future permissions.
    // An admission can only append this applicant with zero tags.
    const expected = Protobuf.decode<chat_groups.group_state>(Protobuf.encode(old, chat_groups.group_state.encode), chat_groups.group_state.decode);
    expected.members.push(new chat_groups.member(actor, []));
    System.require(Arrays.equal(Protobuf.encode(expected, chat_groups.group_state.encode), Protobuf.encode(next, chat_groups.group_state.encode)), "admission can only add the applicant without tags");
  }
  apply(args: chat_groups.apply_arguments): chat_groups.apply_result {
    const statement = Util.requireBytes(args.statement, 60 * 1024, "statement"), signature = Util.requireBytes(args.signature, 65, "signature");
    System.require(signature.length == 65, "invalid signature length");
    const command = Protobuf.decode<chat_groups.command>(statement, chat_groups.command.decode);
    System.require(this.same(command.chain_id, System.getChainId()) && this.same(command.contract_id, this.id), "wrong command domain");
    const id = this.id32(command.group_id), actor = Util.requireAddress(command.actor, "actor");
    const digest = System.hash(Crypto.multicodec.sha2_256, Util.concat([Util.str("osp/chat-admin/v1"), statement]))!;
    const commandHash = digest.slice(digest.length - 32);
    const old = this.groups.get(id);
    if (old != null && this.same(old!.command_hash, commandHash)) return new chat_groups.apply_result(old);
    System.require(command.expires_at > Util.now() && command.expires_at <= Util.now() + 24 * 60 * 60 * 1000, "expired command");
    const dep = this.config.get(); System.require(dep != null && !Util.isEmpty(dep!.identity), "identity not configured");
    const resolved = System.call(dep!.identity!, RESOLVE_ACTOR_ENTRY_POINT, Protobuf.encode(new identity.resolve_actor_arguments(actor, null, 0), identity.resolve_actor_arguments.encode));
    System.require(resolved.code == 0 && resolved.res.object != null, "identity lookup failed");
    const identityResult = Protobuf.decode<identity.resolve_actor_result>(resolved.res.object!, identity.resolve_actor_result.decode);
    System.require(identityResult.ok, "actor is not registered");
    const publicKey = System.recoverPublicKey(signature, digest);
    System.require(publicKey != null && this.same(Crypto.addressFromPublicKey(publicKey!), identityResult.signer), "invalid actor signature");
    System.require(command.state != null, "missing group state"); const next = command.state!;
    this.validate(next);
    System.require(command.previous_revision < 0xffffffff, "revision exhausted");
    if (old == null) { System.require(command.previous_revision == 0 && this.same(next.owner, actor) && !next.closed, "invalid group creation"); }
    else { System.require(command.previous_revision == old!.revision, "group changed; reload"); if (this.member(old!.state!, actor) == null) this.authorizeAdmission(old!.state!, next, actor, args.admission_signature, digest);
      else this.authorizeChange(old!.state!, next, actor); }
    const result = new chat_groups.group_record(command.previous_revision + 1, next, commandHash, System.getHeadInfo().head_topology!.height + 1);
    this.groups.put(id, result);
    System.event("osp.chat_groups.changed", Protobuf.encode(new chat_groups.changed_event(id, result), chat_groups.changed_event.encode), [actor]);
    return new chat_groups.apply_result(result);
  }
}
