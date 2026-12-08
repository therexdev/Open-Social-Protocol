import type { MusicConfig, MusicRecord, MusicKey, MusicAccess, MusicComment, BeginMusicArgs, MusicCover } from "../music.js";
import type { PhotoArchiveRecord, CollectionRecord, AlbumItemRecord } from "../photoLibrary.js";
/**
 * Typed arguments, results and event payloads for every contract method
 * (packages/proto/osp/*.proto). Input values follow the SDK object model
 * (see encoding.ts): addresses as Base58 strings (raw bytes accepted), other bytes as
 * Uint8Array, 64-bit integers as decimal strings (numbers/bigints accepted), enums as numbers.
 * Decoded results always carry every scalar field (defaults filled in).
 */

export type Address = string | Uint8Array;
export type Bytes = Uint8Array;
export type U64 = string | number | bigint;

export interface ValueResult<T> {
  /** Absent when the record does not exist. */
  value?: T;
}
export interface ValuesResult<T> {
  values: T[];
}

// ---------------------------------------------------------------------------
// identity
// ---------------------------------------------------------------------------

export interface RegisterArgs {
  account: Address;
  /** X25519 public key (32 bytes). */
  encryption_key: Bytes;
  key_version: number;
  profile_hash?: Bytes;
  profile_uri?: string;
}
export interface UpdateProfileArgs {
  account: Address;
  profile_hash?: Bytes;
  profile_uri?: string;
  device?: Address;
}
export interface RotateEncryptionKeyArgs {
  account: Address;
  encryption_key: Bytes;
  key_version: number;
}
export interface AuthorizeDeviceArgs {
  account: Address;
  device: Address;
  /** Capability bitmask (CAPABILITY). */
  capabilities: number;
  /** Block timestamp (ms) after which the device is void. */
  expires_at: U64;
  label?: string;
}
export interface RevokeDeviceArgs {
  account: Address;
  device: Address;
}
export interface RecoveryPolicyInput {
  guardians: Address[];
  threshold: number;
  delay_ms: U64;
}
export interface SetRecoveryPolicyArgs {
  account: Address;
  policy: RecoveryPolicyInput;
}
export interface AccountArgs {
  account: Address;
}
export interface ProposeRecoveryArgs {
  account: Address;
  guardian: Address;
  new_owner: Address;
}
export interface GetDeviceArgs {
  account: Address;
  device: Address;
}
export interface ResolveActorArgs {
  account: Address;
  device?: Address;
  capability: number;
}

export interface IdentityRecord {
  account: string;
  owner: string;
  encryption_key: Uint8Array;
  key_version: number;
  profile_hash: Uint8Array;
  profile_uri: string;
  protocol_version: number;
  device_epoch: number;
  registered_at: string;
  updated_at: string;
}
export interface DeviceRecord {
  account: string;
  device: string;
  capabilities: number;
  expires_at: string;
  device_epoch: number;
  revoked: boolean;
  label: string;
  authorized_at: string;
}
export interface RecoveryPolicy {
  guardians: string[];
  threshold: number;
  delay_ms: string;
}
export interface PendingPolicy {
  policy?: RecoveryPolicy;
  effective_at: string;
}
export interface PendingRecovery {
  new_owner: string;
  approvals: string[];
  effective_at: string;
  proposed_at: string;
}
export interface RecoveryState {
  policy?: RecoveryPolicy;
  pending_policy?: PendingPolicy;
  pending_recovery?: PendingRecovery;
}
export interface ResolveActorResult {
  ok: boolean;
  signer: string;
  reason: string;
}

export interface IdentityWriteMethods {
  register: RegisterArgs;
  update_profile: UpdateProfileArgs;
  rotate_encryption_key: RotateEncryptionKeyArgs;
  authorize_device: AuthorizeDeviceArgs;
  revoke_device: RevokeDeviceArgs;
  set_recovery_policy: SetRecoveryPolicyArgs;
  apply_recovery_policy: AccountArgs;
  cancel_recovery_policy: AccountArgs;
  propose_recovery: ProposeRecoveryArgs;
  cancel_recovery: AccountArgs;
  execute_recovery: AccountArgs;
}
export interface IdentityReadMethods {
  get_identity: [AccountArgs, ValueResult<IdentityRecord>];
  get_device: [GetDeviceArgs, ValueResult<DeviceRecord>];
  get_recovery: [AccountArgs, ValueResult<RecoveryState>];
  resolve_actor: [ResolveActorArgs, ResolveActorResult];
}

// ---------------------------------------------------------------------------
// relationships
// ---------------------------------------------------------------------------

export interface SetContractAddressArgs {
  address: Address;
}
export interface RequestFriendArgs {
  requester: Address;
  recipient: Address;
  device?: Address;
}
export interface AcceptFriendArgs {
  approver: Address;
  requester: Address;
  device?: Address;
  key_package_ref?: Bytes;
}
export interface RemoveFriendArgs {
  actor: Address;
  peer: Address;
  device?: Address;
}
export interface BlockArgs {
  actor: Address;
  target: Address;
}
export interface FollowArgs {
  follower: Address;
  target: Address;
  device?: Address;
}
export interface RotateAudienceArgs {
  actor: Address;
  device?: Address;
}
export interface PairArgs {
  a: Address;
  b: Address;
}
export interface ActorTargetArgs {
  actor: Address;
  target: Address;
}
export interface FollowerTargetArgs {
  follower: Address;
  target: Address;
}

export interface RelationshipRecord {
  a: string;
  b: string;
  status: number;
  requester: string;
  nonce: string;
  updated_at: string;
}
export interface AudienceState {
  epoch: number;
  updated_at: string;
}
export interface FollowRecord {
  active: boolean;
  updated_at: string;
}
export interface BoolResult {
  value: boolean;
}
export interface AddressResult {
  value: string;
}

export interface RelationshipsWriteMethods {
  set_token_contract: { address?: Address; token_free?: boolean };
  set_identity_contract: SetContractAddressArgs;
  request_friend: RequestFriendArgs;
  accept_friend: AcceptFriendArgs;
  remove_friend: RemoveFriendArgs;
  block: BlockArgs;
  unblock: BlockArgs;
  follow: FollowArgs;
  unfollow: FollowArgs;
  rotate_audience: RotateAudienceArgs;
}
export interface RelationshipsReadMethods {
  get_token_contract: [Record<string, never>, AddressResult & { token_free?: boolean }];
  get_relationship: [PairArgs, ValueResult<RelationshipRecord>];
  get_audience: [AccountArgs, ValueResult<AudienceState>];
  is_blocked: [ActorTargetArgs, BoolResult];
  get_follow: [FollowerTargetArgs, ValueResult<FollowRecord>];
  get_identity_contract: [Record<string, never>, AddressResult];
}

// ---------------------------------------------------------------------------
// publications
// ---------------------------------------------------------------------------

export interface MediaRefInput {
  content_hash: Bytes;
  mime?: string;
  size?: U64;
  locations?: string[];
  key_ref?: Bytes;
}
export interface MediaRef {
  content_hash: Uint8Array;
  mime: string;
  size: string;
  locations: string[];
  key_ref: Uint8Array;
}
export interface PollDefinition { question: string; options: string[]; closes_at: string; forecast?: { confirms_at: string; expires_at: string; parent_id?: Bytes; resolver?: Address; voting_days: number; rules_version?: number }; }
export interface PollRecord { definition: PollDefinition; counts: number[]; participants: number; engagement_participants: number; engagement_milli: string; }
export interface PollView { value?: PollRecord; ballot?: { option: number }; now: string; }
export interface PublishArgs {
  media_parent?: Bytes;
  media_items?: Bytes[];
  media_follow_parent?: boolean;
  media_kind?: number;
  forecast_resolution?: { post_id: Bytes; outcome: number; evidence_ref: string; admin_correction?: boolean; expected_revision?: string; expected_outcome?: number };
  quote_post_id?: Bytes;
  quote_version?: Bytes;
  reply_parent_version?: Bytes;
  reply_friends_epoch?: number;
  collection_id?: Bytes;
  gallery_only?: boolean;
  poll?: PollDefinition;
  author: Address;
  post_id: Bytes;
  /** Empty for the first version; previous content_hash for edits. */
  previous_version?: Bytes;
  /** Author's next_sequence for a first version; ignored for edits. */
  sequence?: U64;
  audience?: number;
  audience_id?: Bytes;
  epoch?: number;
  envelope: Bytes;
  content_hash: Bytes;
  media?: MediaRefInput[];
  reply_to?: Bytes;
  idempotency_key?: Bytes;
  device?: Address;
}
export interface SetLifecycleArgs {
  author: Address;
  post_id: Bytes;
  version: Bytes;
  state: number;
  reason?: string;
  replacement_id?: Bytes;
  device?: Address;
}
export interface ReactArgs {
  actor: Address;
  post_id: Bytes;
  reaction: number;
  remove?: boolean;
  device?: Address;
}
export interface DistributeKeysArgs {
  author: Address;
  audience_id?: Bytes;
  epoch: number;
  /** Encoded osp.envelope.key_package_set. */
  packages: Bytes;
  device?: Address;
}
export interface RecordCrossPostArgs {
  author: Address;
  idempotency_key: Bytes;
  adapter: string;
  state: number;
  external_ref?: string;
  post_id?: Bytes;
  manifest_hash?: Bytes;
  device?: Address;
}
export interface PostIdArgs {
  post_id: Bytes;
}
export interface AuthorArgs {
  author: Address;
}
export interface PostByIdempotencyKeyArgs {
  author: Address;
  idempotency_key: Bytes;
}

export interface PostRecord {
  media_parent?: Uint8Array;
  media_items?: Uint8Array[];
  media_follow_parent?: boolean;
  media_kind?: number;
  quote_post_id?: Uint8Array;
  quote_version?: Uint8Array;
  collection_id?: Uint8Array;
  gallery_only?: boolean;
  author: string;
  sequence: string;
  version_count: number;
  latest_version: Uint8Array;
  state: number;
  reply_to: Uint8Array;
  audience: number;
  created_at: string;
  updated_at: string;
}
export interface AuthorState {
  next_sequence: string;
  last_publish_at: string;
  post_count: string;
}
export interface PostRef {
  post_id: Uint8Array;
}
export interface Limits {
  max_envelope_bytes: number;
  max_media_refs: number;
  max_key_package_bytes: number;
  max_idempotency_key_bytes: number;
  max_location_chars: number;
  protocol_version: number;
}
export interface PublicationsDependencies {
  identity: string;
  relationships: string;
}

export interface PublicationsWriteMethods {
  set_claims_contract: { address: Address };
  set_music_config: { recipient: Address; rate_per_mb: U64; max_bytes: number; enabled: boolean; flat_fee?: U64 };
  begin_music: BeginMusicArgs;
  set_music_cover: { owner: Address; id: Bytes; cover?: MusicCover; expected_revision: number };
  append_music_batch: { owner: Address; id: Bytes; index: number; chunks: Bytes[]; device?: Address };
  request_music_access: { buyer: Address; id: Bytes; max_price: U64 };
  grant_music_access: { owner: Address; id: Bytes; buyer: Address; key: MusicKey };
  refund_music_access: { buyer: Address; id: Bytes };
  comment_music: { author: Address; id: Bytes; comment_id: Bytes; body: Bytes; nonce?: Bytes; reply_to?: Bytes };
  delete_music_comment: { author: Address; id: Bytes; comment_id: Bytes };
  append_music: { owner: Address; id: Bytes; index: number; data: Bytes; device?: Address };
  begin_photo: { external_uri?: string; owner: Address; id: Bytes; digest: Bytes; size: number; chunk_hashes: Bytes[]; device?: Address };
  append_photo: { owner: Address; id: Bytes; index: number; data: Bytes; device?: Address };
  save_collection: { owner: Address; id: Bytes; previous_revision: number; kind: number; audience: number; members: Address[]; envelope: Bytes; closed?: boolean; device?: Address };
  set_album_item: { owner: Address; collection_id: Bytes; id: Bytes; epoch: number; previous_revision: number; envelope?: Bytes; removed?: boolean; device?: Address };
  answer_poll: { actor: Address; post_id: Bytes; option: number; device?: Address };
  set_token_contract: { address?: Address; token_free?: boolean };
  set_identity_contract: SetContractAddressArgs;
  set_relationships_contract: SetContractAddressArgs;
  publish: PublishArgs;
  set_lifecycle: SetLifecycleArgs;
  react: ReactArgs;
  distribute_keys: DistributeKeysArgs;
  record_cross_post: RecordCrossPostArgs;
}
export interface PublicationsReadMethods {
  get_claims_contract: [Record<string, never>, { version: number; address: string; admin_version?: number }];
  get_music_access: [{ id: Bytes; buyer: Address }, { value?: MusicAccess; eligible: boolean; now: string }];
  list_music_requests: [{ owner: Address; after?: Bytes }, { items: MusicAccess[]; next: Bytes }];
  list_music_comments: [{ id: Bytes; after?: Bytes }, { items: MusicComment[]; next: Bytes }];
  get_music_config: [Record<string, never>, ValueResult<MusicConfig>];
  get_music_vote_target: [{ id: Bytes; viewer?: Address }, ValueResult<PostRecord>];
  get_music_art_version: [Record<string, never>, { version: number }];
  get_music: [{ id: Bytes }, ValueResult<MusicRecord>];
  get_music_chunk: [{ id: Bytes; index: number }, { data: Bytes }];
  get_music_chunks: [{ id: Bytes; index: number; count: number }, { chunks: Bytes[] }];
  list_music: [{ owner?: Address; group_id?: Bytes; after?: Bytes }, { ids: Bytes[] }];
  get_library_version: [Record<string, never>, { version: number; external_media_version?: number; content_reference_version?: number; hosted_manifest_version?: number; quote_reference_version?: number; post_visibility_version?: number; media_collection_version?: number; max_collection_items?: number }];
  get_photo: [{ id: Bytes }, ValueResult<PhotoArchiveRecord>];
  get_collection: [{ id: Bytes }, ValueResult<CollectionRecord>];
  get_album_item: [{ collection_id: Bytes; id: Bytes }, ValueResult<AlbumItemRecord>];
  get_poll: [{ post_id: Bytes; viewer?: Address }, PollView];
  get_token_contract: [Record<string, never>, AddressResult & { token_free?: boolean }];
  get_post: [PostIdArgs, ValueResult<PostRecord>];
  get_author_state: [AuthorArgs, ValueResult<AuthorState>];
  get_post_by_idempotency_key: [PostByIdempotencyKeyArgs, ValueResult<PostRef>];
  get_limits: [Record<string, never>, ValueResult<Limits>];
  get_dependencies: [Record<string, never>, PublicationsDependencies];
}

// ---------------------------------------------------------------------------
// communities
// ---------------------------------------------------------------------------

export interface CreateCommunityArgs {
  creator: Address;
  id: Bytes;
  name: string;
  policy_hash?: Bytes;
  policy_uri?: string;
  transfer_delay_ms?: U64;
  device?: Address;
}
export interface SetRoleArgs {
  community_id: Bytes;
  actor: Address;
  subject: Address;
  role: number;
  scope?: Bytes;
  expires_at?: U64;
  device?: Address;
}
export interface SetPolicyArgs {
  community_id: Bytes;
  actor: Address;
  policy_hash?: Bytes;
  policy_uri?: string;
  device?: Address;
}
export interface ProposeOwnerTransferArgs {
  community_id: Bytes;
  owner: Address;
  new_owner: Address;
}
export interface CancelOwnerTransferArgs {
  community_id: Bytes;
  owner: Address;
}
export interface CommunityIdArgs {
  community_id: Bytes;
}
export interface SetLabelArgs {
  community_id: Bytes;
  actor: Address;
  post_id: Bytes;
  label: string;
  reason?: string;
  device?: Address;
}
export interface GetCommunityArgs {
  id: Bytes;
}
export interface GetRoleArgs {
  community_id: Bytes;
  subject: Address;
}

export interface CommunityRecord {
  id: Uint8Array;
  owner: string;
  name: string;
  policy_hash: Uint8Array;
  policy_uri: string;
  transfer_delay_ms: string;
  pending_owner: string;
  transfer_effective_at: string;
  created_at: string;
  updated_at: string;
}
export interface RoleRecord {
  role: number;
  scope: Uint8Array;
  expires_at: string;
  granted_by: string;
  granted_at: string;
}

export interface CommunitiesWriteMethods {
  set_identity_contract: SetContractAddressArgs;
  create_community: CreateCommunityArgs;
  set_role: SetRoleArgs;
  set_policy: SetPolicyArgs;
  propose_owner_transfer: ProposeOwnerTransferArgs;
  cancel_owner_transfer: CancelOwnerTransferArgs;
  execute_owner_transfer: CommunityIdArgs;
  set_label: SetLabelArgs;
}
export interface CommunitiesReadMethods {
  get_community: [GetCommunityArgs, ValueResult<CommunityRecord>];
  get_role: [GetRoleArgs, ValueResult<RoleRecord>];
  get_identity_contract: [Record<string, never>, AddressResult];
}

// ---------------------------------------------------------------------------
// sponsorship
// ---------------------------------------------------------------------------

export interface AllowedCallInput {
  contract_id: Address;
  /** Empty = every entry point. */
  entry_points?: number[];
}
export interface AllowedCall {
  contract_id: string;
  entry_points: number[];
}
export interface SetSponsorArgs {
  sponsor: Address;
  endpoint: string;
  policy_uri?: string;
  policy_version?: number;
  allowed?: AllowedCallInput[];
  max_rc_per_op?: U64;
  max_ops_per_user_per_day?: number;
  max_bytes_per_op?: number;
  active?: boolean;
}
export interface SponsorArgs {
  sponsor: Address;
}
export interface SetUserGrantArgs {
  sponsor: Address;
  user: Address;
  daily_ops: number;
  expires_at: U64;
}
export interface SponsorUserArgs {
  sponsor: Address;
  user: Address;
}
export interface ListSponsorsArgs {
  start?: Address;
  limit?: number;
}

export interface SponsorRecord {
  sponsor: string;
  endpoint: string;
  policy_uri: string;
  policy_version: number;
  allowed: AllowedCall[];
  max_rc_per_op: string;
  max_ops_per_user_per_day: number;
  max_bytes_per_op: number;
  active: boolean;
  registered_at: string;
  updated_at: string;
}
export interface UserGrant {
  sponsor: string;
  user: string;
  daily_ops: number;
  expires_at: string;
  revoked: boolean;
  updated_at: string;
}

export interface SponsorshipWriteMethods {
  set_sponsor: SetSponsorArgs;
  deactivate_sponsor: SponsorArgs;
  set_user_grant: SetUserGrantArgs;
  revoke_user_grant: SponsorUserArgs;
}
export interface SponsorshipReadMethods {
  get_sponsor: [SponsorArgs, ValueResult<SponsorRecord>];
  list_sponsors: [ListSponsorsArgs, ValuesResult<SponsorRecord>];
  get_user_grant: [SponsorUserArgs, ValueResult<UserGrant>];
}

// ---------------------------------------------------------------------------
// registry
// ---------------------------------------------------------------------------

export interface RegistryInitArgs {
  admin: Address;
  upgrade_delay_ms: U64;
  protocol_version: number;
}
export interface ProposeContractArgs {
  name: string;
  address: Address;
  version: number;
  abi_hash?: Bytes;
  notes?: string;
}
export interface ContractNameArgs {
  name: string;
}
export interface DeprecateContractArgs {
  name: string;
  notes?: string;
}
export interface ProposeAdminArgs {
  new_admin: Address;
}

export interface ContractEntry {
  name: string;
  address: string;
  version: number;
  abi_hash: Uint8Array;
  status: number;
  effective_at: string;
  notes: string;
  updated_at: string;
}
export interface RegistryConfig {
  admin: string;
  upgrade_delay_ms: string;
  protocol_version: number;
  pending_admin: string;
  admin_transfer_effective_at: string;
}

export interface RegistryWriteMethods {
  init: RegistryInitArgs;
  propose_contract: ProposeContractArgs;
  apply_contract: ContractNameArgs;
  cancel_contract: ContractNameArgs;
  deprecate_contract: DeprecateContractArgs;
  propose_admin: ProposeAdminArgs;
  cancel_admin: Record<string, never>;
  execute_admin: Record<string, never>;
}
export interface RegistryReadMethods {
  get_contract: [ContractNameArgs, ValueResult<ContractEntry>];
  get_proposed_contract: [ContractNameArgs, ValueResult<ContractEntry>];
  list_contracts: [Record<string, never>, ValuesResult<ContractEntry>];
  get_config: [Record<string, never>, ValueResult<RegistryConfig>];
}

// ---------------------------------------------------------------------------
// Method tables
// ---------------------------------------------------------------------------

export interface ConversationRecord { block?: string; a: string; b: string; requester: string; status: number; generation: string; sequence: string; updated_at: string; }
export interface DirectMessageRecord { sender: string; recipient: string; message_id: Uint8Array; content_hash: Uint8Array; generation: string; sequence: string; timestamp: string; }
export interface ConversationArgs { actor: Address; peer: Address; device?: Address; generation: U64; }
export interface TokenAccount {
  balance: string; free_credits: string; token_credits: string; updated_at: string;
  resource_version?: number; block?: string; free_ticks?: string; token_ticks?: string;
  transferable?: string; locked?: string; recharge_blocks?: string; ticks_per_unit?: string;
}
export interface TokenConfig { identity: string; relationships: string; publications: string; messaging: string; reward_amount: string; daily_reward_cap: string; recipient_daily_cap: string; supply: string; resource_version?: number; activation_block?: string; activation_time?: string; economy_version?: number; }
export interface PrivateDevice { device_id: Bytes; delivery_key: Bytes; label: string; updated_at: string; }
export interface PrivateReservation { block: string; account: string; sponsor: string; reservation_id: Bytes; units: number; }
export interface PrivateGrant { sponsor: string; actor: string; grant_id: Bytes; units: number; }
export interface PrivatePacket { block: string; actor: string; peer: string; packet_id: Bytes; content_hash: Bytes; sequence: string; timestamp: string; }
export interface MessagingWriteMethods {
  set_private_device: { account: Address; device_id: Bytes; delivery_key?: Bytes; label?: string };
  reserve_private_usage: { account: Address; sponsor: Address; reservation_id: Bytes; units: number };
  allocate_private_usage: { sponsor: Address; actor: Address; grant_id: Bytes; units: number };
  open_private_channel: { actor: Address; peer: Address };
  close_private_channel: { actor: Address; peer: Address };
  post_private_packet: { actor: Address; peer?: Address; packet_id: Bytes; envelope: Bytes };
  set_dependencies: { identity: Address; relationships: Address; token?: Address; token_free?: boolean };
  request_conversation: ConversationArgs;
  accept_conversation: ConversationArgs;
  close_conversation: ConversationArgs;
  send_message: { sender: Address; recipient: Address; device?: Address; message_id: Bytes; generation: U64; envelope: Bytes };
}
export interface MessagingReadMethods {
  get_private_devices: [AccountArgs, ValuesResult<PrivateDevice>];
  get_private_reservation: [{ reservation_id: Bytes }, ValueResult<PrivateReservation>];
  get_private_grant: [{ grant_id: Bytes }, ValueResult<PrivateGrant>];
  get_private_units: [{ account: Address; pool?: boolean }, { units: string }];
  get_private_channel: [{ a: Address; b: Address }, ValueResult<ConversationRecord>];
  get_private_packet: [{ actor: Address; packet_id: Bytes }, ValueResult<PrivatePacket>];
  get_private_status: [Record<string, never>, { version: number; sequence: string; content_reference_version?: number }];
  get_dependencies: [Record<string, never>, { identity: string; relationships: string; token: string; token_free?: boolean }];
  get_conversation: [{ a: Address; b: Address }, ValueResult<ConversationRecord>];
  get_message: [{ sender: Address; message_id: Bytes }, ValueResult<DirectMessageRecord>];
}
export interface EconomyConfig {
  version: number; activation_block: string; period_blocks: string; period_budget: string;
  curve_constant: string; score_scale: string; max_vote_weight: string; max_period_weight: string;
  promotion_price: string; promotion_interval: string; max_opportunities: number; promotion_slots: number;
  reserved: string; bootstrap_minted: string;
}
export interface RewardEpoch {
  id: string; start_block: string; end_block: string; budget: string; total_score: string;
  total_weight: string; post_count: string; settled_count: string; paid: string;
}
export interface PostReward {
  post_id: Uint8Array; version: Uint8Array; author: string; epoch: string; up: string; down: string;
  score: string; settled: boolean; reward: string;
}
export interface Ballot { direction: number; weight: string; block: string; }
export interface Promotion {
  post_id: Uint8Array; version: Uint8Array; author: string; nonce: string; slot: number;
  start_block: string; end_block: string; interval: string; opportunities: number; burned: string; cancelled: boolean;
}
export interface PostEconomy { reward?: PostReward; vote?: Ballot; epoch?: RewardEpoch; promotion?: Promotion; block: string; }
/** JSON-safe indexer representation; state-changing clients recheck through RPC. */
export interface IndexedPostEconomy {
  reward?: Omit<PostReward, "post_id" | "version"> & { post_id: string; version: string };
  vote?: Ballot; epoch?: RewardEpoch;
  promotion?: Omit<Promotion, "post_id" | "version"> & { post_id: string; version: string };
  block: string;
}
export interface AppreciationConfig { identity: string; publications: string; native_token: string; supply: string; version: number; }
export interface MembershipConfig { identity: string; native_token: string; treasury: string; ai_treasury: string; quote_signer: string; version: number; }
export interface MembershipQuote { chain_id: Uint8Array; contract_id: string; account: string; payer: string; version: number; tier: number; months: number; usd_cents: number; monthly_credits: number; amount: string; ai_amount: string; nonce: Uint8Array; issued_at: string; expires_at: string; }
export interface MembershipPurchase { id: Uint8Array; quote: MembershipQuote; periods: string[]; transaction_id: Uint8Array; block_height: string; }
export interface TokenWriteMethods {
  init_memberships: { value: MembershipConfig };
  set_membership_quote_signer: { quote_signer: Address };
  purchase_membership: { quote: MembershipQuote; signature: Bytes };
  init_appreciation: { identity: Address; publications: Address; native_token: Address };
  deposit_appreciation: { account: Address; payer: Address; value: U64; nonce: Bytes };
  redeem_appreciation: { account: Address; to: Address; value: U64; nonce: Bytes };
  tip_reaction: { account: Address; post_id: Bytes; reaction: number; value: U64; nonce: Bytes };

  reserve_music_payment: { id: Bytes; buyer: Address; seller: Address; amount: U64 };
  settle_music_payment: { id: Bytes; refund: boolean };
  activate_economy: { test_period_blocks?: U64 };
  grant_test_tokens: { account: Address; value: U64 };
  vote: { actor: Address; post_id: Bytes; version: Bytes; direction: number; weight: U64; device?: Address };
  settle_reward: { actor: Address; post_id: Bytes; device?: Address };
  promote: { actor: Address; post_id: Bytes; version: Bytes; nonce: U64; slot: number; opportunities: number; burn_amount: U64 };
  cancel_promotion: { actor: Address; post_id: Bytes; nonce: U64 };
  activate_recharge: Record<string, never>;
  init: { identity: Address; relationships: Address; publications: Address; messaging: Address };
  set_reward_policy: { reward_amount: U64; daily_reward_cap: U64; recipient_daily_cap: U64 };
  support: { actor: Address; post_id: Bytes; device?: Address };
  transfer: { from: Address; to: Address; value: U64 };
  burn: { from: Address; value: U64 };
  consume: { account: Address; units: U64 };
}
export interface TokenReadMethods {
  get_membership_config: [Record<string, never>, ValueResult<MembershipConfig>];
  get_membership: [{ account: Address }, { values: MembershipPurchase[]; timestamp: U64 }];
  get_membership_purchase: [{ id: Bytes }, ValueResult<MembershipPurchase>];
  get_appreciation_config: [Record<string, never>, ValueResult<AppreciationConfig>];
  get_appreciation_balance: [{ account: Address }, { value: string }];
  get_appreciation_earnings: [{ post_id: Bytes }, { value: string }];

  get_music_payment: [{ id: Bytes }, ValueResult<{ buyer: string; seller: string; amount: string; status: number }>];
  get_economy: [Record<string, never>, { value?: EconomyConfig; block: string; current_epoch: string; self_paid_settlement?: boolean }];
  get_post_economy: [{ post_id: Bytes; viewer?: Address }, PostEconomy];
  get_promotions: [Record<string, never>, { values: Promotion[]; block: string }];
  get_config: [Record<string, never>, ValueResult<TokenConfig>];
  get_account: [{ account: Address }, ValueResult<TokenAccount> & { capacity: string }];
  balance_of: [{ owner: Address }, { value: string }];
  total_supply: [Record<string, never>, { value: string }];
  name: [Record<string, never>, { value: string }];
  symbol: [Record<string, never>, { value: string }];
  decimals: [Record<string, never>, { value: number }];
}
export interface ContractWriteMethods {
  messaging: MessagingWriteMethods;
  token: TokenWriteMethods;
  identity: IdentityWriteMethods;
  relationships: RelationshipsWriteMethods;
  publications: PublicationsWriteMethods;
  communities: CommunitiesWriteMethods;
  sponsorship: SponsorshipWriteMethods;
  registry: RegistryWriteMethods;
}
export interface ContractReadMethods {
  messaging: MessagingReadMethods;
  token: TokenReadMethods;
  identity: IdentityReadMethods;
  relationships: RelationshipsReadMethods;
  publications: PublicationsReadMethods;
  communities: CommunitiesReadMethods;
  sponsorship: SponsorshipReadMethods;
  registry: RegistryReadMethods;
}

// ---------------------------------------------------------------------------
// Event payloads (osp.<contract>.<event>)
// ---------------------------------------------------------------------------

export interface RegisteredEvent {
  account: string;
  encryption_key: Uint8Array;
  key_version: number;
  profile_hash: Uint8Array;
  profile_uri: string;
  protocol_version: number;
  timestamp: string;
}
export interface ProfileUpdatedEvent {
  account: string;
  profile_hash: Uint8Array;
  profile_uri: string;
  timestamp: string;
}
export interface KeyRotatedEvent {
  account: string;
  previous_version: number;
  encryption_key: Uint8Array;
  key_version: number;
  timestamp: string;
}
export interface DeviceAuthorizedEvent {
  account: string;
  device: string;
  capabilities: number;
  expires_at: string;
  label: string;
  device_epoch: number;
  timestamp: string;
}
export interface DeviceRevokedEvent {
  account: string;
  device: string;
  timestamp: string;
}
export interface RecoveryPolicyProposedEvent {
  account: string;
  policy?: RecoveryPolicy;
  effective_at: string;
}
export interface RecoveryPolicySetEvent {
  account: string;
  policy?: RecoveryPolicy;
  timestamp: string;
}
export interface AccountTimestampEvent {
  account: string;
  timestamp: string;
}
export interface RecoveryProposedEvent {
  account: string;
  guardian: string;
  new_owner: string;
  approvals: number;
  threshold: number;
  effective_at: string;
  timestamp: string;
}
export interface RecoveredEvent {
  account: string;
  previous_owner: string;
  new_owner: string;
  device_epoch: number;
  timestamp: string;
}

export interface FriendRequestedEvent {
  requester: string;
  recipient: string;
  nonce: string;
  timestamp: string;
}
export interface FriendAcceptedEvent {
  approver: string;
  requester: string;
  nonce: string;
  key_package_ref: Uint8Array;
  timestamp: string;
}
export interface FriendRemovedEvent {
  actor: string;
  peer: string;
  nonce: string;
  new_epoch: number;
  timestamp: string;
}
export interface BlockedEvent {
  actor: string;
  target: string;
  new_epoch: number;
  timestamp: string;
}
export interface UnblockedEvent {
  actor: string;
  target: string;
  timestamp: string;
}
export interface FollowEvent {
  follower: string;
  target: string;
  timestamp: string;
}
export interface AudienceRotatedEvent {
  account: string;
  new_epoch: number;
  reason: string;
  timestamp: string;
}

export interface PublishedEvent {
  author: string;
  post_id: Uint8Array;
  content_hash: Uint8Array;
  previous_version: Uint8Array;
  version_number: number;
  sequence: string;
  audience: number;
  audience_id: Uint8Array;
  epoch: number;
  envelope: Uint8Array;
  media: MediaRef[];
  reply_to: Uint8Array;
  idempotency_key: Uint8Array;
  protocol_version: number;
  timestamp: string;
}
export interface LifecycleEvent {
  author: string;
  post_id: Uint8Array;
  version: Uint8Array;
  state: number;
  reason: string;
  replacement_id: Uint8Array;
  timestamp: string;
}
export interface ReactionEvent {
  exclusive?: boolean;
  actor: string;
  post_id: Uint8Array;
  post_author: string;
  reaction: number;
  removed: boolean;
  timestamp: string;
}
export interface KeysDistributedEvent {
  author: string;
  audience_id: Uint8Array;
  epoch: number;
  packages: Uint8Array;
  timestamp: string;
}
export interface CrossPostOutcomeEvent {
  author: string;
  idempotency_key: Uint8Array;
  adapter: string;
  state: number;
  external_ref: string;
  post_id: Uint8Array;
  manifest_hash: Uint8Array;
  timestamp: string;
}

export interface CommunityCreatedEvent {
  id: Uint8Array;
  owner: string;
  name: string;
  policy_hash: Uint8Array;
  policy_uri: string;
  transfer_delay_ms: string;
  timestamp: string;
}
export interface RoleSetEvent {
  community_id: Uint8Array;
  actor: string;
  subject: string;
  role: number;
  scope: Uint8Array;
  expires_at: string;
  timestamp: string;
}
export interface PolicySetEvent {
  community_id: Uint8Array;
  actor: string;
  policy_hash: Uint8Array;
  policy_uri: string;
  timestamp: string;
}
export interface OwnerTransferProposedEvent {
  community_id: Uint8Array;
  owner: string;
  new_owner: string;
  effective_at: string;
}
export interface OwnerTransferCancelledEvent {
  community_id: Uint8Array;
  timestamp: string;
}
export interface OwnerTransferredEvent {
  community_id: Uint8Array;
  previous_owner: string;
  new_owner: string;
  timestamp: string;
}
export interface LabelSetEvent {
  community_id: Uint8Array;
  actor: string;
  post_id: Uint8Array;
  label: string;
  reason: string;
  timestamp: string;
}

export interface SponsorSetEvent {
  sponsor: string;
  endpoint: string;
  policy_version: number;
  active: boolean;
  timestamp: string;
}
export interface SponsorDeactivatedEvent {
  sponsor: string;
  timestamp: string;
}
export interface UserGrantSetEvent {
  sponsor: string;
  user: string;
  daily_ops: number;
  expires_at: string;
  timestamp: string;
}
export interface UserGrantRevokedEvent {
  sponsor: string;
  user: string;
  timestamp: string;
}

export interface ContractProposedEvent {
  name: string;
  address: string;
  version: number;
  abi_hash: Uint8Array;
  effective_at: string;
}
export interface ContractActivatedEvent {
  name: string;
  address: string;
  version: number;
  timestamp: string;
}
export interface ContractCancelledEvent {
  name: string;
  timestamp: string;
}
export interface AdminProposedEvent {
  new_admin: string;
  effective_at: string;
}
export interface AdminChangedEvent {
  previous_admin: string;
  new_admin: string;
  timestamp: string;
}

/** Event payload types keyed by full event name. */
export interface EventPayloads {
  "osp.token.appreciation_deposited": { account: string; payer: string; value: string; nonce: Bytes };
  "osp.token.appreciation_redeemed": { account: string; to: string; value: string; nonce: Bytes };
  "osp.token.appreciation_tipped": { account: string; recipient: string; post_id: Bytes; reaction: number; value: string; total: string; nonce: Bytes; comment: boolean };

  "osp.publications.poll_created": { post_id: Uint8Array; poll: PollRecord };
  "osp.publications.poll_answered": { post_id: Uint8Array; actor: string; ballot: { option: number }; poll: PollRecord; timestamp: string };
  "osp.messaging.private_packet": { value: PrivatePacket; envelope: Bytes };
  "osp.messaging.private_channel": { value: ConversationRecord };
  "osp.token.economy_activated": { value: EconomyConfig };
  "osp.token.test_tokens_granted": { account: string; value: string; cumulative: string; timestamp: string };
  "osp.token.voted": { actor: string; value: PostReward; vote: Ballot; epoch: RewardEpoch; timestamp: string };
  "osp.token.reward_settled": { actor: string; value: PostReward; epoch: RewardEpoch; timestamp: string };
  "osp.token.promotion_changed": { value: Promotion; timestamp: string };
  "osp.messaging.conversation_changed": { value: ConversationRecord; timestamp: string };
  "osp.messaging.message_sent": { value: DirectMessageRecord; envelope: Bytes; timestamp: string };
  "osp.token.recharge_activated": { resource_version: number; activation_block: string; activation_time: string; recharge_blocks: string; free_units: string };
  "osp.token.account_updated": { account: string; value: TokenAccount; timestamp: string };
  "osp.token.supported": { actor: string; recipient: string; post_id: Bytes; reward: string; timestamp: string };
  "osp.token.transfer": { from: string; to: string; value: string; timestamp: string };
  "osp.token.burn": { from: string; value: string; timestamp: string };
  "osp.token.policy_changed": { reward_amount: string; daily_reward_cap: string; recipient_daily_cap: string; timestamp: string };
  "osp.identity.registered": RegisteredEvent;
  "osp.identity.profile_updated": ProfileUpdatedEvent;
  "osp.identity.key_rotated": KeyRotatedEvent;
  "osp.identity.device_authorized": DeviceAuthorizedEvent;
  "osp.identity.device_revoked": DeviceRevokedEvent;
  "osp.identity.recovery_policy_proposed": RecoveryPolicyProposedEvent;
  "osp.identity.recovery_policy_set": RecoveryPolicySetEvent;
  "osp.identity.recovery_policy_cancelled": AccountTimestampEvent;
  "osp.identity.recovery_proposed": RecoveryProposedEvent;
  "osp.identity.recovery_cancelled": AccountTimestampEvent;
  "osp.identity.recovered": RecoveredEvent;
  "osp.relationships.friend_requested": FriendRequestedEvent;
  "osp.relationships.friend_accepted": FriendAcceptedEvent;
  "osp.relationships.friend_removed": FriendRemovedEvent;
  "osp.relationships.blocked": BlockedEvent;
  "osp.relationships.unblocked": UnblockedEvent;
  "osp.relationships.followed": FollowEvent;
  "osp.relationships.unfollowed": FollowEvent;
  "osp.relationships.audience_rotated": AudienceRotatedEvent;
  "osp.publications.published": PublishedEvent;
  "osp.publications.lifecycle": LifecycleEvent;
  "osp.publications.reaction": ReactionEvent;
  "osp.publications.keys_distributed": KeysDistributedEvent;
  "osp.publications.cross_post_outcome": CrossPostOutcomeEvent;
  "osp.communities.community_created": CommunityCreatedEvent;
  "osp.communities.role_set": RoleSetEvent;
  "osp.communities.policy_set": PolicySetEvent;
  "osp.communities.owner_transfer_proposed": OwnerTransferProposedEvent;
  "osp.communities.owner_transfer_cancelled": OwnerTransferCancelledEvent;
  "osp.communities.owner_transferred": OwnerTransferredEvent;
  "osp.communities.label_set": LabelSetEvent;
  "osp.sponsorship.sponsor_set": SponsorSetEvent;
  "osp.sponsorship.sponsor_deactivated": SponsorDeactivatedEvent;
  "osp.sponsorship.user_grant_set": UserGrantSetEvent;
  "osp.sponsorship.user_grant_revoked": UserGrantRevokedEvent;
  "osp.registry.contract_proposed": ContractProposedEvent;
  "osp.registry.contract_activated": ContractActivatedEvent;
  "osp.registry.contract_cancelled": ContractCancelledEvent;
  "osp.registry.contract_deprecated": ContractActivatedEvent;
  "osp.registry.admin_proposed": AdminProposedEvent;
  "osp.registry.admin_changed": AdminChangedEvent;
}
export type EventName = keyof EventPayloads;
