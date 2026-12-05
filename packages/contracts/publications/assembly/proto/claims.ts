import { Writer, Reader } from "as-proto";

export namespace claims {
  export class claim_record {
    static encode(message: claim_record, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_author = message.author;
      if (unique_name_author !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_author);
      }

      const unique_name_content_hash = message.content_hash;
      if (unique_name_content_hash !== null) {
        writer.uint32(26);
        writer.bytes(unique_name_content_hash);
      }

      const unique_name_snapshot_ref = message.snapshot_ref;
      if (unique_name_snapshot_ref !== null) {
        writer.uint32(34);
        writer.string(unique_name_snapshot_ref);
      }

      if (message.created_at != 0) {
        writer.uint32(40);
        writer.uint64(message.created_at);
      }

      if (message.closes_at != 0) {
        writer.uint32(48);
        writer.uint64(message.closes_at);
      }

      if (message.confirms_at != 0) {
        writer.uint32(56);
        writer.uint64(message.confirms_at);
      }

      if (message.expires_at != 0) {
        writer.uint32(64);
        writer.uint64(message.expires_at);
      }

      const unique_name_parent_id = message.parent_id;
      if (unique_name_parent_id !== null) {
        writer.uint32(74);
        writer.bytes(unique_name_parent_id);
      }

      const unique_name_resolver = message.resolver;
      if (unique_name_resolver !== null) {
        writer.uint32(82);
        writer.bytes(unique_name_resolver);
      }

      if (message.agrees != 0) {
        writer.uint32(88);
        writer.uint32(message.agrees);
      }

      if (message.disagrees != 0) {
        writer.uint32(96);
        writer.uint32(message.disagrees);
      }

      if (message.outcome != 0) {
        writer.uint32(104);
        writer.uint32(message.outcome);
      }

      const unique_name_evidence_ref = message.evidence_ref;
      if (unique_name_evidence_ref !== null) {
        writer.uint32(114);
        writer.string(unique_name_evidence_ref);
      }

      if (message.resolved_at != 0) {
        writer.uint32(120);
        writer.uint64(message.resolved_at);
      }

      if (message.history_count != 0) {
        writer.uint32(128);
        writer.uint64(message.history_count);
      }

      if (message.voting_days != 0) {
        writer.uint32(136);
        writer.uint32(message.voting_days);
      }

      const unique_name_resolution_post = message.resolution_post;
      if (unique_name_resolution_post !== null) {
        writer.uint32(146);
        writer.bytes(unique_name_resolution_post);
      }

      if (message.created_block != 0) {
        writer.uint32(152);
        writer.uint64(message.created_block);
      }

      if (message.resolved_block != 0) {
        writer.uint32(160);
        writer.uint64(message.resolved_block);
      }

      if (message.rules_version != 0) {
        writer.uint32(168);
        writer.uint32(message.rules_version);
      }

      if (message.result_revision != 0) {
        writer.uint32(176);
        writer.uint64(message.result_revision);
      }

      if (message.admin_corrected != false) {
        writer.uint32(184);
        writer.bool(message.admin_corrected);
      }
    }

    static decode(reader: Reader, length: i32): claim_record {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new claim_record();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.author = reader.bytes();
            break;

          case 3:
            message.content_hash = reader.bytes();
            break;

          case 4:
            message.snapshot_ref = reader.string();
            break;

          case 5:
            message.created_at = reader.uint64();
            break;

          case 6:
            message.closes_at = reader.uint64();
            break;

          case 7:
            message.confirms_at = reader.uint64();
            break;

          case 8:
            message.expires_at = reader.uint64();
            break;

          case 9:
            message.parent_id = reader.bytes();
            break;

          case 10:
            message.resolver = reader.bytes();
            break;

          case 11:
            message.agrees = reader.uint32();
            break;

          case 12:
            message.disagrees = reader.uint32();
            break;

          case 13:
            message.outcome = reader.uint32();
            break;

          case 14:
            message.evidence_ref = reader.string();
            break;

          case 15:
            message.resolved_at = reader.uint64();
            break;

          case 16:
            message.history_count = reader.uint64();
            break;

          case 17:
            message.voting_days = reader.uint32();
            break;

          case 18:
            message.resolution_post = reader.bytes();
            break;

          case 19:
            message.created_block = reader.uint64();
            break;

          case 20:
            message.resolved_block = reader.uint64();
            break;

          case 21:
            message.rules_version = reader.uint32();
            break;

          case 22:
            message.result_revision = reader.uint64();
            break;

          case 23:
            message.admin_corrected = reader.bool();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    author: Uint8Array | null;
    content_hash: Uint8Array | null;
    snapshot_ref: string | null;
    created_at: u64;
    closes_at: u64;
    confirms_at: u64;
    expires_at: u64;
    parent_id: Uint8Array | null;
    resolver: Uint8Array | null;
    agrees: u32;
    disagrees: u32;
    outcome: u32;
    evidence_ref: string | null;
    resolved_at: u64;
    history_count: u64;
    voting_days: u32;
    resolution_post: Uint8Array | null;
    created_block: u64;
    resolved_block: u64;
    rules_version: u32;
    result_revision: u64;
    admin_corrected: bool;

    constructor(
      post_id: Uint8Array | null = null,
      author: Uint8Array | null = null,
      content_hash: Uint8Array | null = null,
      snapshot_ref: string | null = null,
      created_at: u64 = 0,
      closes_at: u64 = 0,
      confirms_at: u64 = 0,
      expires_at: u64 = 0,
      parent_id: Uint8Array | null = null,
      resolver: Uint8Array | null = null,
      agrees: u32 = 0,
      disagrees: u32 = 0,
      outcome: u32 = 0,
      evidence_ref: string | null = null,
      resolved_at: u64 = 0,
      history_count: u64 = 0,
      voting_days: u32 = 0,
      resolution_post: Uint8Array | null = null,
      created_block: u64 = 0,
      resolved_block: u64 = 0,
      rules_version: u32 = 0,
      result_revision: u64 = 0,
      admin_corrected: bool = false
    ) {
      this.post_id = post_id;
      this.author = author;
      this.content_hash = content_hash;
      this.snapshot_ref = snapshot_ref;
      this.created_at = created_at;
      this.closes_at = closes_at;
      this.confirms_at = confirms_at;
      this.expires_at = expires_at;
      this.parent_id = parent_id;
      this.resolver = resolver;
      this.agrees = agrees;
      this.disagrees = disagrees;
      this.outcome = outcome;
      this.evidence_ref = evidence_ref;
      this.resolved_at = resolved_at;
      this.history_count = history_count;
      this.voting_days = voting_days;
      this.resolution_post = resolution_post;
      this.created_block = created_block;
      this.resolved_block = resolved_block;
      this.rules_version = rules_version;
      this.result_revision = result_revision;
      this.admin_corrected = admin_corrected;
    }
  }

  export class ballot {
    static encode(message: ballot, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_actor = message.actor;
      if (unique_name_actor !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_actor);
      }

      if (message.option != 0) {
        writer.uint32(24);
        writer.uint32(message.option);
      }

      if (message.first_option != 0) {
        writer.uint32(32);
        writer.uint32(message.first_option);
      }

      if (message.first_at != 0) {
        writer.uint32(40);
        writer.uint64(message.first_at);
      }

      if (message.updated_at != 0) {
        writer.uint32(48);
        writer.uint64(message.updated_at);
      }

      if (message.changes != 0) {
        writer.uint32(56);
        writer.uint32(message.changes);
      }

      if (message.updated_block != 0) {
        writer.uint32(64);
        writer.uint64(message.updated_block);
      }
    }

    static decode(reader: Reader, length: i32): ballot {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new ballot();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.actor = reader.bytes();
            break;

          case 3:
            message.option = reader.uint32();
            break;

          case 4:
            message.first_option = reader.uint32();
            break;

          case 5:
            message.first_at = reader.uint64();
            break;

          case 6:
            message.updated_at = reader.uint64();
            break;

          case 7:
            message.changes = reader.uint32();
            break;

          case 8:
            message.updated_block = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    actor: Uint8Array | null;
    option: u32;
    first_option: u32;
    first_at: u64;
    updated_at: u64;
    changes: u32;
    updated_block: u64;

    constructor(
      post_id: Uint8Array | null = null,
      actor: Uint8Array | null = null,
      option: u32 = 0,
      first_option: u32 = 0,
      first_at: u64 = 0,
      updated_at: u64 = 0,
      changes: u32 = 0,
      updated_block: u64 = 0
    ) {
      this.post_id = post_id;
      this.actor = actor;
      this.option = option;
      this.first_option = first_option;
      this.first_at = first_at;
      this.updated_at = updated_at;
      this.changes = changes;
      this.updated_block = updated_block;
    }
  }

  export class history_entry {
    static encode(message: history_entry, writer: Writer): void {
      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(10);
        writer.fork();
        ballot.encode(unique_name_value, writer);
        writer.ldelim();
      }

      if (message.at != 0) {
        writer.uint32(16);
        writer.uint64(message.at);
      }

      if (message.block != 0) {
        writer.uint32(24);
        writer.uint64(message.block);
      }
    }

    static decode(reader: Reader, length: i32): history_entry {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new history_entry();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = ballot.decode(reader, reader.uint32());
            break;

          case 2:
            message.at = reader.uint64();
            break;

          case 3:
            message.block = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: ballot | null;
    at: u64;
    block: u64;

    constructor(value: ballot | null = null, at: u64 = 0, block: u64 = 0) {
      this.value = value;
      this.at = at;
      this.block = block;
    }
  }

  export class claim_ref {
    static encode(message: claim_ref, writer: Writer): void {
      const unique_name_id = message.id;
      if (unique_name_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_id);
      }
    }

    static decode(reader: Reader, length: i32): claim_ref {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new claim_ref();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.id = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    id: Uint8Array | null;

    constructor(id: Uint8Array | null = null) {
      this.id = id;
    }
  }

  @unmanaged
  export class counter {
    static encode(message: counter, writer: Writer): void {
      if (message.count != 0) {
        writer.uint32(8);
        writer.uint64(message.count);
      }
    }

    static decode(reader: Reader, length: i32): counter {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new counter();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.count = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    count: u64;

    constructor(count: u64 = 0) {
      this.count = count;
    }
  }

  export class call_view {
    static encode(message: call_view, writer: Writer): void {
      const unique_name_claim = message.claim;
      if (unique_name_claim !== null) {
        writer.uint32(10);
        writer.fork();
        claim_record.encode(unique_name_claim, writer);
        writer.ldelim();
      }

      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(18);
        writer.fork();
        ballot.encode(unique_name_value, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): call_view {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new call_view();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.claim = claim_record.decode(reader, reader.uint32());
            break;

          case 2:
            message.value = ballot.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    claim: claim_record | null;
    value: ballot | null;

    constructor(
      claim: claim_record | null = null,
      value: ballot | null = null
    ) {
      this.claim = claim;
      this.value = value;
    }
  }

  export class set_publications_arguments {
    static encode(message: set_publications_arguments, writer: Writer): void {
      const unique_name_address = message.address;
      if (unique_name_address !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_address);
      }
    }

    static decode(reader: Reader, length: i32): set_publications_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new set_publications_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.address = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    address: Uint8Array | null;

    constructor(address: Uint8Array | null = null) {
      this.address = address;
    }
  }

  @unmanaged
  export class set_publications_result {
    static encode(message: set_publications_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): set_publications_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new set_publications_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  @unmanaged
  export class get_status_arguments {
    static encode(message: get_status_arguments, writer: Writer): void {}

    static decode(reader: Reader, length: i32): get_status_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_status_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class get_status_result {
    static encode(message: get_status_result, writer: Writer): void {
      if (message.version != 0) {
        writer.uint32(8);
        writer.uint32(message.version);
      }

      const unique_name_publications = message.publications;
      if (unique_name_publications !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_publications);
      }

      if (message.admin_version != 0) {
        writer.uint32(24);
        writer.uint32(message.admin_version);
      }

      const unique_name_result_admin = message.result_admin;
      if (unique_name_result_admin !== null) {
        writer.uint32(34);
        writer.bytes(unique_name_result_admin);
      }
    }

    static decode(reader: Reader, length: i32): get_status_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_status_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.version = reader.uint32();
            break;

          case 2:
            message.publications = reader.bytes();
            break;

          case 3:
            message.admin_version = reader.uint32();
            break;

          case 4:
            message.result_admin = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    version: u32;
    publications: Uint8Array | null;
    admin_version: u32;
    result_admin: Uint8Array | null;

    constructor(
      version: u32 = 0,
      publications: Uint8Array | null = null,
      admin_version: u32 = 0,
      result_admin: Uint8Array | null = null
    ) {
      this.version = version;
      this.publications = publications;
      this.admin_version = admin_version;
      this.result_admin = result_admin;
    }
  }

  export class set_result_admin_arguments {
    static encode(message: set_result_admin_arguments, writer: Writer): void {
      const unique_name_address = message.address;
      if (unique_name_address !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_address);
      }
    }

    static decode(reader: Reader, length: i32): set_result_admin_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new set_result_admin_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.address = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    address: Uint8Array | null;

    constructor(address: Uint8Array | null = null) {
      this.address = address;
    }
  }

  @unmanaged
  export class set_result_admin_result {
    static encode(message: set_result_admin_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): set_result_admin_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new set_result_admin_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class register_claim_arguments {
    static encode(message: register_claim_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_author = message.author;
      if (unique_name_author !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_author);
      }

      const unique_name_content_hash = message.content_hash;
      if (unique_name_content_hash !== null) {
        writer.uint32(26);
        writer.bytes(unique_name_content_hash);
      }

      const unique_name_snapshot_ref = message.snapshot_ref;
      if (unique_name_snapshot_ref !== null) {
        writer.uint32(34);
        writer.string(unique_name_snapshot_ref);
      }

      if (message.closes_at != 0) {
        writer.uint32(40);
        writer.uint64(message.closes_at);
      }

      if (message.confirms_at != 0) {
        writer.uint32(48);
        writer.uint64(message.confirms_at);
      }

      if (message.expires_at != 0) {
        writer.uint32(56);
        writer.uint64(message.expires_at);
      }

      const unique_name_parent_id = message.parent_id;
      if (unique_name_parent_id !== null) {
        writer.uint32(66);
        writer.bytes(unique_name_parent_id);
      }

      const unique_name_resolver = message.resolver;
      if (unique_name_resolver !== null) {
        writer.uint32(74);
        writer.bytes(unique_name_resolver);
      }

      if (message.voting_days != 0) {
        writer.uint32(80);
        writer.uint32(message.voting_days);
      }

      if (message.rules_version != 0) {
        writer.uint32(88);
        writer.uint32(message.rules_version);
      }
    }

    static decode(reader: Reader, length: i32): register_claim_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new register_claim_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.author = reader.bytes();
            break;

          case 3:
            message.content_hash = reader.bytes();
            break;

          case 4:
            message.snapshot_ref = reader.string();
            break;

          case 5:
            message.closes_at = reader.uint64();
            break;

          case 6:
            message.confirms_at = reader.uint64();
            break;

          case 7:
            message.expires_at = reader.uint64();
            break;

          case 8:
            message.parent_id = reader.bytes();
            break;

          case 9:
            message.resolver = reader.bytes();
            break;

          case 10:
            message.voting_days = reader.uint32();
            break;

          case 11:
            message.rules_version = reader.uint32();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    author: Uint8Array | null;
    content_hash: Uint8Array | null;
    snapshot_ref: string | null;
    closes_at: u64;
    confirms_at: u64;
    expires_at: u64;
    parent_id: Uint8Array | null;
    resolver: Uint8Array | null;
    voting_days: u32;
    rules_version: u32;

    constructor(
      post_id: Uint8Array | null = null,
      author: Uint8Array | null = null,
      content_hash: Uint8Array | null = null,
      snapshot_ref: string | null = null,
      closes_at: u64 = 0,
      confirms_at: u64 = 0,
      expires_at: u64 = 0,
      parent_id: Uint8Array | null = null,
      resolver: Uint8Array | null = null,
      voting_days: u32 = 0,
      rules_version: u32 = 0
    ) {
      this.post_id = post_id;
      this.author = author;
      this.content_hash = content_hash;
      this.snapshot_ref = snapshot_ref;
      this.closes_at = closes_at;
      this.confirms_at = confirms_at;
      this.expires_at = expires_at;
      this.parent_id = parent_id;
      this.resolver = resolver;
      this.voting_days = voting_days;
      this.rules_version = rules_version;
    }
  }

  @unmanaged
  export class register_claim_result {
    static encode(message: register_claim_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): register_claim_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new register_claim_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class record_answer_arguments {
    static encode(message: record_answer_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_actor = message.actor;
      if (unique_name_actor !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_actor);
      }

      if (message.option != 0) {
        writer.uint32(24);
        writer.uint32(message.option);
      }
    }

    static decode(reader: Reader, length: i32): record_answer_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new record_answer_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.actor = reader.bytes();
            break;

          case 3:
            message.option = reader.uint32();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    actor: Uint8Array | null;
    option: u32;

    constructor(
      post_id: Uint8Array | null = null,
      actor: Uint8Array | null = null,
      option: u32 = 0
    ) {
      this.post_id = post_id;
      this.actor = actor;
      this.option = option;
    }
  }

  @unmanaged
  export class record_answer_result {
    static encode(message: record_answer_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): record_answer_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new record_answer_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class record_result_arguments {
    static encode(message: record_result_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_actor = message.actor;
      if (unique_name_actor !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_actor);
      }

      if (message.outcome != 0) {
        writer.uint32(24);
        writer.uint32(message.outcome);
      }

      const unique_name_evidence_ref = message.evidence_ref;
      if (unique_name_evidence_ref !== null) {
        writer.uint32(34);
        writer.string(unique_name_evidence_ref);
      }

      const unique_name_resolution_post = message.resolution_post;
      if (unique_name_resolution_post !== null) {
        writer.uint32(42);
        writer.bytes(unique_name_resolution_post);
      }
    }

    static decode(reader: Reader, length: i32): record_result_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new record_result_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.actor = reader.bytes();
            break;

          case 3:
            message.outcome = reader.uint32();
            break;

          case 4:
            message.evidence_ref = reader.string();
            break;

          case 5:
            message.resolution_post = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    actor: Uint8Array | null;
    outcome: u32;
    evidence_ref: string | null;
    resolution_post: Uint8Array | null;

    constructor(
      post_id: Uint8Array | null = null,
      actor: Uint8Array | null = null,
      outcome: u32 = 0,
      evidence_ref: string | null = null,
      resolution_post: Uint8Array | null = null
    ) {
      this.post_id = post_id;
      this.actor = actor;
      this.outcome = outcome;
      this.evidence_ref = evidence_ref;
      this.resolution_post = resolution_post;
    }
  }

  @unmanaged
  export class record_result_result {
    static encode(message: record_result_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): record_result_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new record_result_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class correct_result_arguments {
    static encode(message: correct_result_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_actor = message.actor;
      if (unique_name_actor !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_actor);
      }

      if (message.outcome != 0) {
        writer.uint32(24);
        writer.uint32(message.outcome);
      }

      const unique_name_evidence_ref = message.evidence_ref;
      if (unique_name_evidence_ref !== null) {
        writer.uint32(34);
        writer.string(unique_name_evidence_ref);
      }

      const unique_name_resolution_post = message.resolution_post;
      if (unique_name_resolution_post !== null) {
        writer.uint32(42);
        writer.bytes(unique_name_resolution_post);
      }

      if (message.expected_revision != 0) {
        writer.uint32(48);
        writer.uint64(message.expected_revision);
      }

      if (message.expected_outcome != 0) {
        writer.uint32(56);
        writer.uint32(message.expected_outcome);
      }
    }

    static decode(reader: Reader, length: i32): correct_result_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new correct_result_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.actor = reader.bytes();
            break;

          case 3:
            message.outcome = reader.uint32();
            break;

          case 4:
            message.evidence_ref = reader.string();
            break;

          case 5:
            message.resolution_post = reader.bytes();
            break;

          case 6:
            message.expected_revision = reader.uint64();
            break;

          case 7:
            message.expected_outcome = reader.uint32();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    actor: Uint8Array | null;
    outcome: u32;
    evidence_ref: string | null;
    resolution_post: Uint8Array | null;
    expected_revision: u64;
    expected_outcome: u32;

    constructor(
      post_id: Uint8Array | null = null,
      actor: Uint8Array | null = null,
      outcome: u32 = 0,
      evidence_ref: string | null = null,
      resolution_post: Uint8Array | null = null,
      expected_revision: u64 = 0,
      expected_outcome: u32 = 0
    ) {
      this.post_id = post_id;
      this.actor = actor;
      this.outcome = outcome;
      this.evidence_ref = evidence_ref;
      this.resolution_post = resolution_post;
      this.expected_revision = expected_revision;
      this.expected_outcome = expected_outcome;
    }
  }

  @unmanaged
  export class correct_result_result {
    static encode(message: correct_result_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): correct_result_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new correct_result_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class result_snapshot {
    static encode(message: result_snapshot, writer: Writer): void {
      if (message.outcome != 0) {
        writer.uint32(8);
        writer.uint32(message.outcome);
      }

      const unique_name_actor = message.actor;
      if (unique_name_actor !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_actor);
      }

      const unique_name_evidence_ref = message.evidence_ref;
      if (unique_name_evidence_ref !== null) {
        writer.uint32(26);
        writer.string(unique_name_evidence_ref);
      }

      if (message.resolved_at != 0) {
        writer.uint32(32);
        writer.uint64(message.resolved_at);
      }

      if (message.block != 0) {
        writer.uint32(40);
        writer.uint64(message.block);
      }

      const unique_name_resolution_post = message.resolution_post;
      if (unique_name_resolution_post !== null) {
        writer.uint32(50);
        writer.bytes(unique_name_resolution_post);
      }

      if (message.revision != 0) {
        writer.uint32(56);
        writer.uint64(message.revision);
      }

      if (message.admin_correction != false) {
        writer.uint32(64);
        writer.bool(message.admin_correction);
      }
    }

    static decode(reader: Reader, length: i32): result_snapshot {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new result_snapshot();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.outcome = reader.uint32();
            break;

          case 2:
            message.actor = reader.bytes();
            break;

          case 3:
            message.evidence_ref = reader.string();
            break;

          case 4:
            message.resolved_at = reader.uint64();
            break;

          case 5:
            message.block = reader.uint64();
            break;

          case 6:
            message.resolution_post = reader.bytes();
            break;

          case 7:
            message.revision = reader.uint64();
            break;

          case 8:
            message.admin_correction = reader.bool();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    outcome: u32;
    actor: Uint8Array | null;
    evidence_ref: string | null;
    resolved_at: u64;
    block: u64;
    resolution_post: Uint8Array | null;
    revision: u64;
    admin_correction: bool;

    constructor(
      outcome: u32 = 0,
      actor: Uint8Array | null = null,
      evidence_ref: string | null = null,
      resolved_at: u64 = 0,
      block: u64 = 0,
      resolution_post: Uint8Array | null = null,
      revision: u64 = 0,
      admin_correction: bool = false
    ) {
      this.outcome = outcome;
      this.actor = actor;
      this.evidence_ref = evidence_ref;
      this.resolved_at = resolved_at;
      this.block = block;
      this.resolution_post = resolution_post;
      this.revision = revision;
      this.admin_correction = admin_correction;
    }
  }

  export class result_change {
    static encode(message: result_change, writer: Writer): void {
      const unique_name_previous = message.previous;
      if (unique_name_previous !== null) {
        writer.uint32(10);
        writer.fork();
        result_snapshot.encode(unique_name_previous, writer);
        writer.ldelim();
      }

      const unique_name_current = message.current;
      if (unique_name_current !== null) {
        writer.uint32(18);
        writer.fork();
        result_snapshot.encode(unique_name_current, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): result_change {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new result_change();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.previous = result_snapshot.decode(reader, reader.uint32());
            break;

          case 2:
            message.current = result_snapshot.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    previous: result_snapshot | null;
    current: result_snapshot | null;

    constructor(
      previous: result_snapshot | null = null,
      current: result_snapshot | null = null
    ) {
      this.previous = previous;
      this.current = current;
    }
  }

  export class get_result_history_arguments {
    static encode(message: get_result_history_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      if (message.cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.cursor);
      }

      if (message.limit != 0) {
        writer.uint32(24);
        writer.uint32(message.limit);
      }
    }

    static decode(reader: Reader, length: i32): get_result_history_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_result_history_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.cursor = reader.uint64();
            break;

          case 3:
            message.limit = reader.uint32();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    cursor: u64;
    limit: u32;

    constructor(
      post_id: Uint8Array | null = null,
      cursor: u64 = 0,
      limit: u32 = 0
    ) {
      this.post_id = post_id;
      this.cursor = cursor;
      this.limit = limit;
    }
  }

  export class get_result_history_result {
    static encode(message: get_result_history_result, writer: Writer): void {
      const unique_name_values = message.values;
      for (let i = 0; i < unique_name_values.length; ++i) {
        writer.uint32(10);
        writer.fork();
        result_change.encode(unique_name_values[i], writer);
        writer.ldelim();
      }

      if (message.next_cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.next_cursor);
      }

      if (message.now != 0) {
        writer.uint32(24);
        writer.uint64(message.now);
      }
    }

    static decode(reader: Reader, length: i32): get_result_history_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_result_history_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.values.push(result_change.decode(reader, reader.uint32()));
            break;

          case 2:
            message.next_cursor = reader.uint64();
            break;

          case 3:
            message.now = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    values: Array<result_change>;
    next_cursor: u64;
    now: u64;

    constructor(
      values: Array<result_change> = [],
      next_cursor: u64 = 0,
      now: u64 = 0
    ) {
      this.values = values;
      this.next_cursor = next_cursor;
      this.now = now;
    }
  }

  export class result_admin_changed_event {
    static encode(message: result_admin_changed_event, writer: Writer): void {
      const unique_name_previous = message.previous;
      if (unique_name_previous !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_previous);
      }

      const unique_name_current = message.current;
      if (unique_name_current !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_current);
      }

      if (message.timestamp != 0) {
        writer.uint32(24);
        writer.uint64(message.timestamp);
      }
    }

    static decode(reader: Reader, length: i32): result_admin_changed_event {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new result_admin_changed_event();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.previous = reader.bytes();
            break;

          case 2:
            message.current = reader.bytes();
            break;

          case 3:
            message.timestamp = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    previous: Uint8Array | null;
    current: Uint8Array | null;
    timestamp: u64;

    constructor(
      previous: Uint8Array | null = null,
      current: Uint8Array | null = null,
      timestamp: u64 = 0
    ) {
      this.previous = previous;
      this.current = current;
      this.timestamp = timestamp;
    }
  }

  export class result_corrected_event {
    static encode(message: result_corrected_event, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_change = message.change;
      if (unique_name_change !== null) {
        writer.uint32(18);
        writer.fork();
        result_change.encode(unique_name_change, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): result_corrected_event {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new result_corrected_event();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.change = result_change.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    change: result_change | null;

    constructor(
      post_id: Uint8Array | null = null,
      change: result_change | null = null
    ) {
      this.post_id = post_id;
      this.change = change;
    }
  }

  export class get_claim_arguments {
    static encode(message: get_claim_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_viewer = message.viewer;
      if (unique_name_viewer !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_viewer);
      }
    }

    static decode(reader: Reader, length: i32): get_claim_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_claim_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.viewer = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    viewer: Uint8Array | null;

    constructor(
      post_id: Uint8Array | null = null,
      viewer: Uint8Array | null = null
    ) {
      this.post_id = post_id;
      this.viewer = viewer;
    }
  }

  export class get_claim_result {
    static encode(message: get_claim_result, writer: Writer): void {
      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(10);
        writer.fork();
        claim_record.encode(unique_name_value, writer);
        writer.ldelim();
      }

      const unique_name_answer = message.answer;
      if (unique_name_answer !== null) {
        writer.uint32(18);
        writer.fork();
        ballot.encode(unique_name_answer, writer);
        writer.ldelim();
      }

      if (message.now != 0) {
        writer.uint32(24);
        writer.uint64(message.now);
      }
    }

    static decode(reader: Reader, length: i32): get_claim_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_claim_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = claim_record.decode(reader, reader.uint32());
            break;

          case 2:
            message.answer = ballot.decode(reader, reader.uint32());
            break;

          case 3:
            message.now = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: claim_record | null;
    answer: ballot | null;
    now: u64;

    constructor(
      value: claim_record | null = null,
      answer: ballot | null = null,
      now: u64 = 0
    ) {
      this.value = value;
      this.answer = answer;
      this.now = now;
    }
  }

  export class list_claims_arguments {
    static encode(message: list_claims_arguments, writer: Writer): void {
      if (message.cursor != 0) {
        writer.uint32(8);
        writer.uint64(message.cursor);
      }

      if (message.limit != 0) {
        writer.uint32(16);
        writer.uint32(message.limit);
      }

      const unique_name_author = message.author;
      if (unique_name_author !== null) {
        writer.uint32(26);
        writer.bytes(unique_name_author);
      }

      const unique_name_parent_id = message.parent_id;
      if (unique_name_parent_id !== null) {
        writer.uint32(34);
        writer.bytes(unique_name_parent_id);
      }

      const unique_name_viewer = message.viewer;
      if (unique_name_viewer !== null) {
        writer.uint32(42);
        writer.bytes(unique_name_viewer);
      }
    }

    static decode(reader: Reader, length: i32): list_claims_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new list_claims_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.cursor = reader.uint64();
            break;

          case 2:
            message.limit = reader.uint32();
            break;

          case 3:
            message.author = reader.bytes();
            break;

          case 4:
            message.parent_id = reader.bytes();
            break;

          case 5:
            message.viewer = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    cursor: u64;
    limit: u32;
    author: Uint8Array | null;
    parent_id: Uint8Array | null;
    viewer: Uint8Array | null;

    constructor(
      cursor: u64 = 0,
      limit: u32 = 0,
      author: Uint8Array | null = null,
      parent_id: Uint8Array | null = null,
      viewer: Uint8Array | null = null
    ) {
      this.cursor = cursor;
      this.limit = limit;
      this.author = author;
      this.parent_id = parent_id;
      this.viewer = viewer;
    }
  }

  export class list_claims_result {
    static encode(message: list_claims_result, writer: Writer): void {
      const unique_name_values = message.values;
      for (let i = 0; i < unique_name_values.length; ++i) {
        writer.uint32(10);
        writer.fork();
        call_view.encode(unique_name_values[i], writer);
        writer.ldelim();
      }

      if (message.next_cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.next_cursor);
      }

      if (message.now != 0) {
        writer.uint32(24);
        writer.uint64(message.now);
      }
    }

    static decode(reader: Reader, length: i32): list_claims_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new list_claims_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.values.push(call_view.decode(reader, reader.uint32()));
            break;

          case 2:
            message.next_cursor = reader.uint64();
            break;

          case 3:
            message.now = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    values: Array<call_view>;
    next_cursor: u64;
    now: u64;

    constructor(
      values: Array<call_view> = [],
      next_cursor: u64 = 0,
      now: u64 = 0
    ) {
      this.values = values;
      this.next_cursor = next_cursor;
      this.now = now;
    }
  }

  export class list_calls_arguments {
    static encode(message: list_calls_arguments, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      if (message.cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.cursor);
      }

      if (message.limit != 0) {
        writer.uint32(24);
        writer.uint32(message.limit);
      }
    }

    static decode(reader: Reader, length: i32): list_calls_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new list_calls_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.cursor = reader.uint64();
            break;

          case 3:
            message.limit = reader.uint32();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    cursor: u64;
    limit: u32;

    constructor(
      account: Uint8Array | null = null,
      cursor: u64 = 0,
      limit: u32 = 0
    ) {
      this.account = account;
      this.cursor = cursor;
      this.limit = limit;
    }
  }

  export class list_calls_result {
    static encode(message: list_calls_result, writer: Writer): void {
      const unique_name_values = message.values;
      for (let i = 0; i < unique_name_values.length; ++i) {
        writer.uint32(10);
        writer.fork();
        call_view.encode(unique_name_values[i], writer);
        writer.ldelim();
      }

      if (message.next_cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.next_cursor);
      }

      if (message.now != 0) {
        writer.uint32(24);
        writer.uint64(message.now);
      }
    }

    static decode(reader: Reader, length: i32): list_calls_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new list_calls_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.values.push(call_view.decode(reader, reader.uint32()));
            break;

          case 2:
            message.next_cursor = reader.uint64();
            break;

          case 3:
            message.now = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    values: Array<call_view>;
    next_cursor: u64;
    now: u64;

    constructor(
      values: Array<call_view> = [],
      next_cursor: u64 = 0,
      now: u64 = 0
    ) {
      this.values = values;
      this.next_cursor = next_cursor;
      this.now = now;
    }
  }

  export class get_history_arguments {
    static encode(message: get_history_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      if (message.cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.cursor);
      }

      if (message.limit != 0) {
        writer.uint32(24);
        writer.uint32(message.limit);
      }
    }

    static decode(reader: Reader, length: i32): get_history_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_history_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.cursor = reader.uint64();
            break;

          case 3:
            message.limit = reader.uint32();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    cursor: u64;
    limit: u32;

    constructor(
      post_id: Uint8Array | null = null,
      cursor: u64 = 0,
      limit: u32 = 0
    ) {
      this.post_id = post_id;
      this.cursor = cursor;
      this.limit = limit;
    }
  }

  export class get_history_result {
    static encode(message: get_history_result, writer: Writer): void {
      const unique_name_values = message.values;
      for (let i = 0; i < unique_name_values.length; ++i) {
        writer.uint32(10);
        writer.fork();
        history_entry.encode(unique_name_values[i], writer);
        writer.ldelim();
      }

      if (message.next_cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.next_cursor);
      }

      if (message.now != 0) {
        writer.uint32(24);
        writer.uint64(message.now);
      }
    }

    static decode(reader: Reader, length: i32): get_history_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_history_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.values.push(history_entry.decode(reader, reader.uint32()));
            break;

          case 2:
            message.next_cursor = reader.uint64();
            break;

          case 3:
            message.now = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    values: Array<history_entry>;
    next_cursor: u64;
    now: u64;

    constructor(
      values: Array<history_entry> = [],
      next_cursor: u64 = 0,
      now: u64 = 0
    ) {
      this.values = values;
      this.next_cursor = next_cursor;
      this.now = now;
    }
  }

  export class list_participants_arguments {
    static encode(message: list_participants_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      if (message.cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.cursor);
      }

      if (message.limit != 0) {
        writer.uint32(24);
        writer.uint32(message.limit);
      }
    }

    static decode(reader: Reader, length: i32): list_participants_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new list_participants_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.cursor = reader.uint64();
            break;

          case 3:
            message.limit = reader.uint32();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    cursor: u64;
    limit: u32;

    constructor(
      post_id: Uint8Array | null = null,
      cursor: u64 = 0,
      limit: u32 = 0
    ) {
      this.post_id = post_id;
      this.cursor = cursor;
      this.limit = limit;
    }
  }

  export class list_participants_result {
    static encode(message: list_participants_result, writer: Writer): void {
      const unique_name_values = message.values;
      for (let i = 0; i < unique_name_values.length; ++i) {
        writer.uint32(10);
        writer.fork();
        ballot.encode(unique_name_values[i], writer);
        writer.ldelim();
      }

      if (message.next_cursor != 0) {
        writer.uint32(16);
        writer.uint64(message.next_cursor);
      }

      if (message.now != 0) {
        writer.uint32(24);
        writer.uint64(message.now);
      }
    }

    static decode(reader: Reader, length: i32): list_participants_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new list_participants_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.values.push(ballot.decode(reader, reader.uint32()));
            break;

          case 2:
            message.next_cursor = reader.uint64();
            break;

          case 3:
            message.now = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    values: Array<ballot>;
    next_cursor: u64;
    now: u64;

    constructor(
      values: Array<ballot> = [],
      next_cursor: u64 = 0,
      now: u64 = 0
    ) {
      this.values = values;
      this.next_cursor = next_cursor;
      this.now = now;
    }
  }

  export class changed_event {
    static encode(message: changed_event, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(18);
        writer.fork();
        claim_record.encode(unique_name_value, writer);
        writer.ldelim();
      }

      const unique_name_answer = message.answer;
      if (unique_name_answer !== null) {
        writer.uint32(26);
        writer.fork();
        ballot.encode(unique_name_answer, writer);
        writer.ldelim();
      }

      if (message.timestamp != 0) {
        writer.uint32(32);
        writer.uint64(message.timestamp);
      }
    }

    static decode(reader: Reader, length: i32): changed_event {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new changed_event();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.value = claim_record.decode(reader, reader.uint32());
            break;

          case 3:
            message.answer = ballot.decode(reader, reader.uint32());
            break;

          case 4:
            message.timestamp = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    value: claim_record | null;
    answer: ballot | null;
    timestamp: u64;

    constructor(
      post_id: Uint8Array | null = null,
      value: claim_record | null = null,
      answer: ballot | null = null,
      timestamp: u64 = 0
    ) {
      this.post_id = post_id;
      this.value = value;
      this.answer = answer;
      this.timestamp = timestamp;
    }
  }
}
