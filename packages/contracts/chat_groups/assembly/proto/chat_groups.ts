import { Writer, Reader } from "as-proto";

export namespace chat_groups {
  export class access_rule {
    static encode(message: access_rule, writer: Writer): void {
      if (message.everyone != false) {
        writer.uint32(8);
        writer.bool(message.everyone);
      }

      const unique_name_people = message.people;
      if (unique_name_people.length !== 0) {
        for (let i = 0; i < unique_name_people.length; ++i) {
          writer.uint32(18);
          writer.bytes(unique_name_people[i]);
        }
      }

      const unique_name_tags = message.tags;
      if (unique_name_tags.length !== 0) {
        for (let i = 0; i < unique_name_tags.length; ++i) {
          writer.uint32(26);
          writer.bytes(unique_name_tags[i]);
        }
      }
    }

    static decode(reader: Reader, length: i32): access_rule {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new access_rule();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.everyone = reader.bool();
            break;

          case 2:
            message.people.push(reader.bytes());
            break;

          case 3:
            message.tags.push(reader.bytes());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    everyone: bool;
    people: Array<Uint8Array>;
    tags: Array<Uint8Array>;

    constructor(
      everyone: bool = false,
      people: Array<Uint8Array> = [],
      tags: Array<Uint8Array> = []
    ) {
      this.everyone = everyone;
      this.people = people;
      this.tags = tags;
    }
  }

  export class member {
    static encode(message: member, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      const unique_name_tags = message.tags;
      if (unique_name_tags.length !== 0) {
        for (let i = 0; i < unique_name_tags.length; ++i) {
          writer.uint32(18);
          writer.bytes(unique_name_tags[i]);
        }
      }
    }

    static decode(reader: Reader, length: i32): member {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new member();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.tags.push(reader.bytes());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    tags: Array<Uint8Array>;

    constructor(
      account: Uint8Array | null = null,
      tags: Array<Uint8Array> = []
    ) {
      this.account = account;
      this.tags = tags;
    }
  }

  export class member_tag {
    static encode(message: member_tag, writer: Writer): void {
      const unique_name_id = message.id;
      if (unique_name_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_id);
      }

      const unique_name_metadata_hash = message.metadata_hash;
      if (unique_name_metadata_hash !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_metadata_hash);
      }
    }

    static decode(reader: Reader, length: i32): member_tag {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new member_tag();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.id = reader.bytes();
            break;

          case 2:
            message.metadata_hash = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    id: Uint8Array | null;
    metadata_hash: Uint8Array | null;

    constructor(
      id: Uint8Array | null = null,
      metadata_hash: Uint8Array | null = null
    ) {
      this.id = id;
      this.metadata_hash = metadata_hash;
    }
  }

  export class channel {
    static encode(message: channel, writer: Writer): void {
      const unique_name_id = message.id;
      if (unique_name_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_id);
      }

      const unique_name_metadata_hash = message.metadata_hash;
      if (unique_name_metadata_hash !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_metadata_hash);
      }

      const unique_name_view = message.view;
      if (unique_name_view !== null) {
        writer.uint32(26);
        writer.fork();
        access_rule.encode(unique_name_view, writer);
        writer.ldelim();
      }

      const unique_name_send = message.send;
      if (unique_name_send !== null) {
        writer.uint32(34);
        writer.fork();
        access_rule.encode(unique_name_send, writer);
        writer.ldelim();
      }

      const unique_name_upload = message.upload;
      if (unique_name_upload !== null) {
        writer.uint32(42);
        writer.fork();
        access_rule.encode(unique_name_upload, writer);
        writer.ldelim();
      }

      const unique_name_react = message.react;
      if (unique_name_react !== null) {
        writer.uint32(50);
        writer.fork();
        access_rule.encode(unique_name_react, writer);
        writer.ldelim();
      }

      const unique_name_moderate = message.moderate;
      if (unique_name_moderate !== null) {
        writer.uint32(58);
        writer.fork();
        access_rule.encode(unique_name_moderate, writer);
        writer.ldelim();
      }

      const unique_name_manage = message.manage;
      if (unique_name_manage !== null) {
        writer.uint32(66);
        writer.fork();
        access_rule.encode(unique_name_manage, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): channel {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new channel();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.id = reader.bytes();
            break;

          case 2:
            message.metadata_hash = reader.bytes();
            break;

          case 3:
            message.view = access_rule.decode(reader, reader.uint32());
            break;

          case 4:
            message.send = access_rule.decode(reader, reader.uint32());
            break;

          case 5:
            message.upload = access_rule.decode(reader, reader.uint32());
            break;

          case 6:
            message.react = access_rule.decode(reader, reader.uint32());
            break;

          case 7:
            message.moderate = access_rule.decode(reader, reader.uint32());
            break;

          case 8:
            message.manage = access_rule.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    id: Uint8Array | null;
    metadata_hash: Uint8Array | null;
    view: access_rule | null;
    send: access_rule | null;
    upload: access_rule | null;
    react: access_rule | null;
    moderate: access_rule | null;
    manage: access_rule | null;

    constructor(
      id: Uint8Array | null = null,
      metadata_hash: Uint8Array | null = null,
      view: access_rule | null = null,
      send: access_rule | null = null,
      upload: access_rule | null = null,
      react: access_rule | null = null,
      moderate: access_rule | null = null,
      manage: access_rule | null = null
    ) {
      this.id = id;
      this.metadata_hash = metadata_hash;
      this.view = view;
      this.send = send;
      this.upload = upload;
      this.react = react;
      this.moderate = moderate;
      this.manage = manage;
    }
  }

  export class group_state {
    static encode(message: group_state, writer: Writer): void {
      const unique_name_owner = message.owner;
      if (unique_name_owner !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_owner);
      }

      const unique_name_metadata_hash = message.metadata_hash;
      if (unique_name_metadata_hash !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_metadata_hash);
      }

      const unique_name_members = message.members;
      for (let i = 0; i < unique_name_members.length; ++i) {
        writer.uint32(26);
        writer.fork();
        member.encode(unique_name_members[i], writer);
        writer.ldelim();
      }

      const unique_name_tags = message.tags;
      for (let i = 0; i < unique_name_tags.length; ++i) {
        writer.uint32(34);
        writer.fork();
        member_tag.encode(unique_name_tags[i], writer);
        writer.ldelim();
      }

      const unique_name_channels = message.channels;
      for (let i = 0; i < unique_name_channels.length; ++i) {
        writer.uint32(42);
        writer.fork();
        channel.encode(unique_name_channels[i], writer);
        writer.ldelim();
      }

      const unique_name_create_channels = message.create_channels;
      if (unique_name_create_channels !== null) {
        writer.uint32(50);
        writer.fork();
        access_rule.encode(unique_name_create_channels, writer);
        writer.ldelim();
      }

      if (message.closed != false) {
        writer.uint32(56);
        writer.bool(message.closed);
      }

      const unique_name_admission_authority = message.admission_authority;
      if (unique_name_admission_authority !== null) {
        writer.uint32(66);
        writer.bytes(unique_name_admission_authority);
      }
    }

    static decode(reader: Reader, length: i32): group_state {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new group_state();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.owner = reader.bytes();
            break;

          case 2:
            message.metadata_hash = reader.bytes();
            break;

          case 3:
            message.members.push(member.decode(reader, reader.uint32()));
            break;

          case 4:
            message.tags.push(member_tag.decode(reader, reader.uint32()));
            break;

          case 5:
            message.channels.push(channel.decode(reader, reader.uint32()));
            break;

          case 6:
            message.create_channels = access_rule.decode(
              reader,
              reader.uint32()
            );
            break;

          case 7:
            message.closed = reader.bool();
            break;

          case 8:
            message.admission_authority = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    owner: Uint8Array | null;
    metadata_hash: Uint8Array | null;
    members: Array<member>;
    tags: Array<member_tag>;
    channels: Array<channel>;
    create_channels: access_rule | null;
    closed: bool;
    admission_authority: Uint8Array | null;

    constructor(
      owner: Uint8Array | null = null,
      metadata_hash: Uint8Array | null = null,
      members: Array<member> = [],
      tags: Array<member_tag> = [],
      channels: Array<channel> = [],
      create_channels: access_rule | null = null,
      closed: bool = false,
      admission_authority: Uint8Array | null = null
    ) {
      this.owner = owner;
      this.metadata_hash = metadata_hash;
      this.members = members;
      this.tags = tags;
      this.channels = channels;
      this.create_channels = create_channels;
      this.closed = closed;
      this.admission_authority = admission_authority;
    }
  }

  export class command {
    static encode(message: command, writer: Writer): void {
      const unique_name_chain_id = message.chain_id;
      if (unique_name_chain_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_chain_id);
      }

      const unique_name_contract_id = message.contract_id;
      if (unique_name_contract_id !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_contract_id);
      }

      const unique_name_actor = message.actor;
      if (unique_name_actor !== null) {
        writer.uint32(26);
        writer.bytes(unique_name_actor);
      }

      const unique_name_group_id = message.group_id;
      if (unique_name_group_id !== null) {
        writer.uint32(34);
        writer.bytes(unique_name_group_id);
      }

      if (message.previous_revision != 0) {
        writer.uint32(40);
        writer.uint32(message.previous_revision);
      }

      if (message.expires_at != 0) {
        writer.uint32(48);
        writer.uint64(message.expires_at);
      }

      const unique_name_state = message.state;
      if (unique_name_state !== null) {
        writer.uint32(58);
        writer.fork();
        group_state.encode(unique_name_state, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): command {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new command();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.chain_id = reader.bytes();
            break;

          case 2:
            message.contract_id = reader.bytes();
            break;

          case 3:
            message.actor = reader.bytes();
            break;

          case 4:
            message.group_id = reader.bytes();
            break;

          case 5:
            message.previous_revision = reader.uint32();
            break;

          case 6:
            message.expires_at = reader.uint64();
            break;

          case 7:
            message.state = group_state.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    chain_id: Uint8Array | null;
    contract_id: Uint8Array | null;
    actor: Uint8Array | null;
    group_id: Uint8Array | null;
    previous_revision: u32;
    expires_at: u64;
    state: group_state | null;

    constructor(
      chain_id: Uint8Array | null = null,
      contract_id: Uint8Array | null = null,
      actor: Uint8Array | null = null,
      group_id: Uint8Array | null = null,
      previous_revision: u32 = 0,
      expires_at: u64 = 0,
      state: group_state | null = null
    ) {
      this.chain_id = chain_id;
      this.contract_id = contract_id;
      this.actor = actor;
      this.group_id = group_id;
      this.previous_revision = previous_revision;
      this.expires_at = expires_at;
      this.state = state;
    }
  }

  export class group_record {
    static encode(message: group_record, writer: Writer): void {
      if (message.revision != 0) {
        writer.uint32(8);
        writer.uint32(message.revision);
      }

      const unique_name_state = message.state;
      if (unique_name_state !== null) {
        writer.uint32(18);
        writer.fork();
        group_state.encode(unique_name_state, writer);
        writer.ldelim();
      }

      const unique_name_command_hash = message.command_hash;
      if (unique_name_command_hash !== null) {
        writer.uint32(26);
        writer.bytes(unique_name_command_hash);
      }

      if (message.block != 0) {
        writer.uint32(32);
        writer.uint64(message.block);
      }
    }

    static decode(reader: Reader, length: i32): group_record {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new group_record();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.revision = reader.uint32();
            break;

          case 2:
            message.state = group_state.decode(reader, reader.uint32());
            break;

          case 3:
            message.command_hash = reader.bytes();
            break;

          case 4:
            message.block = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    revision: u32;
    state: group_state | null;
    command_hash: Uint8Array | null;
    block: u64;

    constructor(
      revision: u32 = 0,
      state: group_state | null = null,
      command_hash: Uint8Array | null = null,
      block: u64 = 0
    ) {
      this.revision = revision;
      this.state = state;
      this.command_hash = command_hash;
      this.block = block;
    }
  }

  export class set_identity_contract_arguments {
    static encode(
      message: set_identity_contract_arguments,
      writer: Writer
    ): void {
      const unique_name_address = message.address;
      if (unique_name_address !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_address);
      }
    }

    static decode(
      reader: Reader,
      length: i32
    ): set_identity_contract_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new set_identity_contract_arguments();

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
  export class set_identity_contract_result {
    static encode(
      message: set_identity_contract_result,
      writer: Writer
    ): void {}

    static decode(reader: Reader, length: i32): set_identity_contract_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new set_identity_contract_result();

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

      const unique_name_identity = message.identity;
      if (unique_name_identity !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_identity);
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
            message.identity = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    version: u32;
    identity: Uint8Array | null;

    constructor(version: u32 = 0, identity: Uint8Array | null = null) {
      this.version = version;
      this.identity = identity;
    }
  }

  export class apply_arguments {
    static encode(message: apply_arguments, writer: Writer): void {
      const unique_name_statement = message.statement;
      if (unique_name_statement !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_statement);
      }

      const unique_name_signature = message.signature;
      if (unique_name_signature !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_signature);
      }

      const unique_name_admission_signature = message.admission_signature;
      if (unique_name_admission_signature !== null) {
        writer.uint32(26);
        writer.bytes(unique_name_admission_signature);
      }
    }

    static decode(reader: Reader, length: i32): apply_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new apply_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.statement = reader.bytes();
            break;

          case 2:
            message.signature = reader.bytes();
            break;

          case 3:
            message.admission_signature = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    statement: Uint8Array | null;
    signature: Uint8Array | null;
    admission_signature: Uint8Array | null;

    constructor(
      statement: Uint8Array | null = null,
      signature: Uint8Array | null = null,
      admission_signature: Uint8Array | null = null
    ) {
      this.statement = statement;
      this.signature = signature;
      this.admission_signature = admission_signature;
    }
  }

  export class apply_result {
    static encode(message: apply_result, writer: Writer): void {
      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(10);
        writer.fork();
        group_record.encode(unique_name_value, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): apply_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new apply_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = group_record.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: group_record | null;

    constructor(value: group_record | null = null) {
      this.value = value;
    }
  }

  export class get_group_arguments {
    static encode(message: get_group_arguments, writer: Writer): void {
      const unique_name_id = message.id;
      if (unique_name_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_id);
      }
    }

    static decode(reader: Reader, length: i32): get_group_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_group_arguments();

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

  export class get_group_result {
    static encode(message: get_group_result, writer: Writer): void {
      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(10);
        writer.fork();
        group_record.encode(unique_name_value, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): get_group_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_group_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = group_record.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: group_record | null;

    constructor(value: group_record | null = null) {
      this.value = value;
    }
  }

  export class changed_event {
    static encode(message: changed_event, writer: Writer): void {
      const unique_name_id = message.id;
      if (unique_name_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_id);
      }

      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(18);
        writer.fork();
        group_record.encode(unique_name_value, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): changed_event {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new changed_event();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.id = reader.bytes();
            break;

          case 2:
            message.value = group_record.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    id: Uint8Array | null;
    value: group_record | null;

    constructor(
      id: Uint8Array | null = null,
      value: group_record | null = null
    ) {
      this.id = id;
      this.value = value;
    }
  }
}
