# Public API Reference

This document provides a curated reference for the primary public contract modules and entry points exposed by `NebulaNomadContract` in `src/lib.rs`.

- **Machine-Readable OpenAPI Spec:** [docs/api/openapi.yaml](api/openapi.yaml) ([guide](api/README.md))
- **Rustdoc API Docs:** Generate locally with `cargo doc --all --no-deps --open`
- **Error Convention:** All fallible entry points return typed `#[contracterror]` enums implementing `crate::error_standard::StandardContractError` (see [ERROR_HANDLING.md](ERROR_HANDLING.md) and [ERROR_CODES.md](ERROR_CODES.md)).

---

## 1. Core Exploration (`nebula_explorer` & `nebula_gen`)

### Key Types
- `NebulaLayout` — 16×16 procedural cell grid (`GRID_SIZE = 16`, `TOTAL_CELLS = 256`), rarity tier, and layout hash
- `NebulaCell` & `CellType` — Individual cell type and energy density
- `Rarity` — `Common`, `Uncommon`, `Rare`, `Epic`, `Legendary`
- `NebulaGenLayout`, `Anomaly`, `AnomalyType`, `ResourceClass`, `NebulaGenError`

### Key Entry Points
- `generate_nebula_layout(env: Env, seed: BytesN<32>, caller: Address) -> NebulaLayout` — Generates a ledger-mixed 16×16 nebula layout and emits a scan event.
- `nebula_gen::init(env, admin, anomaly_count, min_size, max_size)` — Initializes procedural anomaly generator configuration.
- `nebula_gen::generate_validated_nebula_layout(env, caller, ship_id, region_id, seed) -> Result<NebulaGenLayout, NebulaGenError>` — Validates `ship_id >= 1`, `1 <= region_id <= MAX_REGION_ID`, and non-zero `seed`, then stores an active TTL-managed layout.
- `nebula_gen::query_anomaly(env, ship_id, anomaly_index)` / `has_anomaly(env, ship_id, anomaly_index)` — Inspect anomalies in an active layout.
- `nebula_gen::get_layout(env, ship_id)` / `clean_expired_layout(env, ship_id)` / `clean_expired_layouts(env, ship_ids)` — Query or prune expired layouts.

---

## 2. Explorer Ship NFTs (`ship_nft`, `ship_registry`, `ship_upgrade`, `ship_repair`)

### Key Types
- `ShipNft`, `ShipError`, `Ship`
- `ShipState`, `UpgradeEconomy`, `UpgradeBlueprint`, `ShipUpgradeError`

### Key Entry Points (`NebulaNomadContract`)
- `mint_ship(env: Env, owner: Address, ship_type: Symbol, metadata: Bytes) -> Result<ShipNft, ShipError>` — Mints a new ship NFT (enforces `owner.require_auth()` and anti-whale checks).
- `batch_mint_ships(env: Env, owner: Address, ship_types: Vec<Symbol>, metadata: Bytes) -> Result<Vec<ShipNft>, ShipError>` — Mints up to 3 ships in one call.
- `transfer_ship(env: Env, ship_id: u64, from: Address, to: Address) -> Result<ShipNft, ShipError>` — Transfers ship ownership between accounts.
- `transfer_ownership(env: Env, ship_id: u64, new_owner: Address) -> Result<ShipNft, ShipError>` — Transfers ownership of `ship_id` to `new_owner`.
- `get_ship(env: Env, ship_id: u64) -> Result<ShipNft, ShipError>` — Reads ship metadata and stats.
- `get_ships_by_owner(env: Env, owner: Address) -> Vec<u64>` — Lists ship IDs owned by `owner`.
- `upgrade_ship_level(env: Env, player: Address, ship_id: u64, ...)` — Upgrades ship stats along the configured economy curve (`quote_upgrade_cost`, `get_upgrade_economy`, `set_upgrade_economy`).

---

## 3. Resource Economy & DEX (`resource_minter`, `dex_integration`, `dynamic_pricing`)

### Key Types
- `ResourceType`, `AssetId`, `ResourceRecord`, `HarvestResult`, `HarvestError`, `MinterError`
- `DexOffer`, `DexFill`, `OfferPage`, `DynamicPrice`, `PricingConfig`

### Key Entry Points (`NebulaNomadContract`)
- `harvest_resources(env: Env, ship_id: u64, layout: NebulaLayout) -> Result<HarvestResult, HarvestError>` — Harvests resources from a scanned layout and credits player balances.
- `resource_balance(env: Env, owner: Address, resource: Symbol) -> i128` — Queries an account's resource balance.
- `auto_list_on_dex(env: Env, player: Address, resource: Symbol, min_price: i128) -> Result<DexOffer, HarvestError>` — Lists a player's resource balance on the DEX.
- `harvest_and_list(env: Env, player: Address, ship_id: u64, layout: NebulaLayout, resource: Symbol, min_price: i128) -> Result<(HarvestResult, DexOffer), HarvestError>` — Atomically harvests and creates a DEX offer.
- `list_at_market(env: Env, player: Address, ...)` — Lists resources using the current dynamic pricing rate (`dynamic_pricing::listing_price`).
- `buy_offer(env: Env, buyer: Address, offer_id: u64, ...)` — Fills an open DEX listing.
- `cancel_listing(env: Env, seller: Address, offer_id: u64)` — Cancels an active offer and refunds escrowed units to the seller.

---

## 4. Cooperative Bonding (`nomad_bonding`)

Multi-sig cooperative bonds with passive cosmic essence yield sharing (see [NOMAD_BONDING_GUIDE.md](NOMAD_BONDING_GUIDE.md)).

### Key Types
- `BondStatus` (`Pending`, `Active`, `Dissolved`), `BondError`

### Key Functions
- `create_bond(env, initiator, partner)` — Initiates a pending bond (rejects self-bonds with `BondError::SelfBond`).
- `accept_bond(env, partner, bond_id)` — Designated partner accepts the bond (`Pending` → `Active`).
- `delegate_yield(env, delegator, bond_id, percentage)` — Configures yield share (`1..=100%`) for the bonded partner.
- `claim_yield(env, beneficiary, bond_id)` — Claims delegated cosmic essence yield (protected by `reentrancy_guard`).
- `dissolve_bond(env, party, bond_id)` — Terminates an active or pending bond.

---

## 5. Staking, Yield Farming & Governance (`staking`, `yield_farming`, `governance`)

### Key Entry Points (`NebulaNomadContract`)
- `stake_resource(env, owner, asset_id, ...)` / `unstake_resource(env, owner, stake_id)` — Stake/unstake fungible game resources.
- `stake_ship(env, owner, ship_id)` / `unstake_ship(env, owner, ship_id)` — Stake/unstake explorer ship NFTs.
- `stake_lp(env, provider, pool_id, ...)` / `unstake_lp(env, provider, pool_id, ...)` — Stake/unstake liquidity pool positions.
- `stake_to_guild(env, member, asset_id, ...)` / `unstake_from_guild(env, member)` — Guild treasury staking.
- `stake_for_voting(env, staker, amount)` / `stake_with_tier(env, staker, amount, ...)` / `unstake_voting(env, staker)` — Governance voting power staking.
- `create_proposal(env, proposer, ...)` / `cast_vote(env, voter, proposal_id, ...)` — DAO proposal lifecycle.

---

## 6. Access Control & Emergency Controls (`access_control`, `emergency_controls`)

### Key Types
- `AccessControlError`, `EmergencyError`, `UNPAUSE_DELAY`

### Key Functions
- `init_rbac` / `grant_role` / `revoke_role` / `check_permission` — Role-based access control across privileged operations (see [RBAC_PATTERN_GUIDE.md](RBAC_PATTERN_GUIDE.md)).
- `initialize_admins(env, admins)` / `get_admins(env)` — Manage multisig emergency administrators.
- `pause_contract(env, admin) -> Result<(), EmergencyError>` — Immediately pauses state-modifying operations.
- `schedule_unpause(env, admin) -> Result<u64, EmergencyError>` — Schedules timelocked unpause.
- `execute_unpause(env, admin) -> Result<(), EmergencyError>` — Finalizes unpause after `UNPAUSE_DELAY`.
- `is_paused(env) -> bool` — Returns current emergency pause status.

---

## 7. Metadata Resolver (`metadata_resolver`)

Full specification in [METADATA_RESOLVER.md](METADATA_RESOLVER.md).

### Key Types
- `TokenMetadata`, `MetadataDescriptor`, `CachedMetadata`, `ResolvedMetadataOutcome`, `ParsedMetadataUri`, `UriScheme`, `MediaFormat`, `PinStatus`, `CacheStats`, `MetadataError`

### Key Entry Points (`NebulaNomadContract` & `metadata_resolver`)
- `set_metadata_uri(env, caller, token_id, cid) -> Result<(), MetadataError>` — Permanently binds an IPFS CID (or normalized IPFS URI) to a token and emits auto-pin events.
- `resolve_metadata(env, token_id) -> Result<TokenMetadata, MetadataError>` — Resolves token CID and gateway prefix.
- `batch_resolve_metadata(env, token_ids) -> Result<Vec<TokenMetadata>, MetadataError>` — Gas-budgeted batch resolution (up to `MAX_METADATA_BATCH = 10`).
- `resolve_metadata_cached(env, token_id) -> Result<CachedMetadata, MetadataError>` — Resolves with bounded TTL caching and automatic eviction.
- `resolve_metadata_with_fallback(env, token_id) -> Result<ResolvedMetadataOutcome, MetadataError>` — Graceful fallback resolution when token metadata is absent.
- `register_metadata_descriptor(env, caller, descriptor)` / `get_metadata_descriptor(env, token_id)` — Schema-validated metadata with SHA-256 content integrity and media format descriptors.
- `parse_metadata_uri(env, uri)` / `verify_content_integrity(env, payload, expected_hash)` — URI normalization and SHA-256 payload verification.
- `set_gateway(env, admin, gateway)` / `get_current_gateway(env)` / `configure_cache(env, admin, ttl_secs, max_entries)` / `invalidate_metadata_cache(env, admin, token_id)` / `set_fallback_metadata(env, admin, cid, media_format)`.

---

## 8. Randomness Oracle (`randomness_oracle`)

Full specification in [RANDOMNESS_ORACLE.md](RANDOMNESS_ORACLE.md).

### Key Types
- `RngOracleConfig`, `EntropyRound`, `RoundStatus`, `OracleCommitment`, `RandomnessAuditEntry`, `OracleError`

### Key Entry Points (`NebulaNomadContract` & `randomness_oracle`)
- `request_random_seed(env) -> BytesN<32>` — Generates a ledger- and entropy-pool-mixed SHA-256 seed.
- `verify_and_fallback(env, seed) -> Result<BytesN<32>, OracleError>` — Validates non-zero seed with multi-layer fallback.
- `get_entropy_pool(env) -> Vec<BytesN<32>>` — Inspects rolling entropy pool.
- `init_randomness_oracle(env, admin, contributors, quorum, commit_window_secs, reveal_window_secs)` — Configures multi-oracle commit-reveal rounds.
- `start_entropy_round(env, requester, purpose)` / `commit_entropy(env, contributor, round_id, commitment)` / `reveal_entropy(env, contributor, round_id, secret, salt)` / `finalize_entropy_round(env, round_id)` — Verifiable multi-source commit-reveal entropy protocol.
- `derive_unbiased_u64` / `derive_range` / `roll_bps` / `select_weighted_index` — Rejection-sampled, modulo-bias-free gameplay randomness helpers.
- `consume_randomness_nonce(env, seed, domain, nonce)` — Domain-separated replay protection.
- `get_audit_entry(env, audit_id)` / `get_audit_count(env)` / `verify_round_fairness(env, round_id)` — Persistent audit trail and fairness verification.

---

## 9. Bug Bounty Payout Engine (`bug_bounty_payout`)

See [BUG_BOUNTY.md](BUG_BOUNTY.md) for full governance and operational rules.

- `init_bounty_engine(env, admin, approvers, approval_threshold, high_value_threshold, timelock_seconds)`
- `fund_bounty_pool(env, admin, amount)`
- `submit_bug_report(env, reporter, description, severity)` / `submit_bug_report_with_fingerprint(env, reporter, description, severity, fingerprint)`
- `approve_and_pay_bounty(env, approver, report_id, amount)` / `approve_and_pay_bounty_burst(env, approver, report_ids, amounts)`
- `set_emergency_pause(env, admin, paused)` / `set_community_voted_mode(env, admin, enabled)`
- `get_report(env, report_id)` / `get_bounty_balance(env, reporter)` / `get_bounty_pool(env)` / `severity_reward(env, severity)` / `public_disclosure_ready(env, report_id)`

---

## 10. Usage Example (Soroban SDK 28 Test Client)

```rust
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{symbol_short, Address, Bytes, BytesN, Env};
use stellar_nebula_nomad::{NebulaNomadContract, NebulaNomadContractClient};

let env = Env::default();
env.mock_all_auths();

let contract_id = env.register(NebulaNomadContract, ());
let client = NebulaNomadContractClient::new(&env, &contract_id);
let player = Address::generate(&env);

let ship = client.mint_ship(&player, &symbol_short!("explorer"), &Bytes::from_slice(&env, &[0u8; 4]));
let seed = BytesN::from_array(&env, &[42u8; 32]);
let layout = client.generate_nebula_layout(&seed, &player);
let (harvest, offer) = client.harvest_and_list(&player, &ship.id, &layout, &symbol_short!("dust"), &100i128);
```
