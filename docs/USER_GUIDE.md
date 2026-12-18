# Stellar Nebula Nomad — User Guide

This guide explains how players and community operators interact with **Stellar Nebula Nomad** on Stellar Soroban — from wallet setup and minting your first explorer ship to scanning nebulae, trading resources, forming Nomad Bonds, staking, and verifying on-chain fairness.

---

## 1. Getting Started

### Prerequisites
- A **Stellar account** with XLM for network transaction fees (on Testnet/Futurenet you can fund accounts for free via Friendbot or `stellar keys fund`).
- Access through one of:
  - The **Web / PWA Client** (`frontend/`), connecting a Stellar wallet (e.g. Freighter).
  - The **TypeScript SDK** (`sdk/`) for programmatic gameplay or dApp integration.
  - The **Stellar CLI** (`stellar contract invoke`) for direct contract interaction.

### Creating and Funding a Testnet Account (CLI)

```bash
# Generate a local identity
stellar keys generate nomad-player --network testnet

# Fund with testnet XLM
stellar keys fund nomad-player --network testnet

# View your public Stellar address (G...)
stellar keys address nomad-player
```

---

## 2. Player Profile & Onboarding

Every explorer can initialize an on-chain profile to track exploration progress, scan counts, earned essence, achievements, and seasonal milestones:

```bash
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account nomad-player \
  --network testnet \
  -- initialize_profile \
  --owner "$PLAYER_ADDRESS"
```

Query your profile at any time with `get_profile` (read-only, no signing required).

---

## 3. Explorer Ships (NFTs)

Explorer ships are Soroban NFTs managed by `src/ship_nft.rs`, `src/ship_upgrade.rs`, `src/ship_repair.rs`, and `src/ship_abilities.rs`.

### Minting a Ship
```bash
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account nomad-player \
  --network testnet \
  -- mint_ship \
  --owner "$PLAYER_ADDRESS" \
  --ship_type explorer \
  --metadata 00000000
```

- Use `batch_mint_ships` to mint up to 3 ships in a single transaction (subject to anti-whale rate controls).
- Query owned ships with `get_ships_by_owner` and inspect individual stats with `get_ship`.

### Upgrading & Repairing Ships
- **Upgrades (`upgrade_ship_level` / `ship_upgrade`):** Improve ship capabilities using harvested resources. Costs scale along a configurable growth curve (`quote_upgrade_cost`, `get_upgrade_economy`) to maintain long-term economic balance.
- **Repairs (`ship_repair`):** Restore ship durability after deep-space expeditions. Standard and emergency repair rates are transparent and queryable on-chain.
- **Metadata (`metadata_resolver`):** Ship visual and JSON metadata is referenced via immutable IPFS CIDs (`set_metadata_uri`, `resolve_metadata`, `resolve_metadata_cached`). See [METADATA_RESOLVER.md](METADATA_RESOLVER.md).
- **Transfers & Marketplace:** Transfer ships with `transfer_ship` or list/trade them via the integrated `nft_marketplace` module (non-transferable soul-bound ships/badges are protected by `soul_binding`).

---

## 4. Exploring Nebulae & Harvesting Resources

### Procedural Nebula Scanning
Nebula exploration uses deterministic, verifiable procedural generation (`nebula_explorer` & `nebula_gen`):

1. **Generate a Layout:** Call `generate_nebula_layout` with a 32-byte non-zero seed and your authenticated address.
2. **Inspect Anomalies:** Layouts contain positioned anomalies (Dust Clouds, Ion Storms, Crystal Formations, Plasma Vents, Dark Matter Pockets) classified as **Sparse**, **Moderate**, or **Abundant**.
3. **Harvest Resources:** Call `harvest_resources` with your `ship_id` and generated `NebulaLayout` to credit resources to your on-chain balance (`resource_balance`).

```bash
# Check your resource balance (e.g. stellar dust)
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --network testnet \
  -- resource_balance \
  --owner "$PLAYER_ADDRESS" \
  --resource dust
```

---

## 5. Resource Economy, DEX Trading & Crafting

- **Harvest & List (`harvest_and_list`):** Harvest resources from a scanned layout and list them directly on the built-in decentralized order book in one atomic call.
- **Market Pricing (`list_at_market`, `dynamic_pricing`, `market_oracle`):** Query dynamic EMA/SMA-smoothed prices and list at current market rates.
- **Buying & Canceling (`buy_offer`, `cancel_listing`):** Fill open player listings or cancel your own active offers to reclaim escrowed units.
- **Crafting & Recycling (`crafting`, `recipes`, `recycling_crafter`):** Combine resources using on-chain recipes (`craft_new_item`) or recycle surplus materials (`recycle_resource`).

---

## 6. Cooperative Play: Nomad Bonding, Guilds & Alliances

### Nomad Bonding (`nomad_bonding`)
Pair up with a fellow explorer to share passive cosmic essence yields (see [NOMAD_BONDING_GUIDE.md](NOMAD_BONDING_GUIDE.md)):
1. Player A creates a bond targeting Player B (`create_bond`).
2. Player B accepts (`accept_bond`), moving the bond from `Pending` to `Active`.
3. Either bonded partner configures a yield delegation share (`delegate_yield`, 1–100%).
4. The beneficiary claims accumulated essence (`claim_yield`).
5. Either party may dissolve the bond at any time (`dissolve_bond`).

### Guilds, Alliances & Tournaments
- **Alliances & Guild Economy:** Join an alliance (`alliance_manager`), stake resources to your guild (`stake_to_guild` / `unstake_from_guild`), and complete cooperative guild quests (`guild_quests`).
- **Tournaments & Seasons:** Compete in bracketed events (`tournament`), earn ELO ratings (`elo_rating`), climb periodic leaderboards (`leaderboards`), and progress through seasonal reward tracks (`seasons`, `seasonal_rewards`, `battle_pass`).

---

## 7. Staking, Yield Farming & DAO Governance

- **Resource & Ship Staking (`yield_farming`):** Stake resources (`stake_resource` / `unstake_resource`), explorer ships (`stake_ship` / `unstake_ship`), or LP positions (`stake_lp` / `unstake_lp`) to earn protocol rewards.
- **Governance Staking (`staking`, `governance`):** Lock tokens via `stake_for_voting` or `stake_with_tier` to gain voting weight, then submit proposals (`create_proposal`) and vote (`cast_vote`) on protocol parameters, treasury allocations, and bug bounty funding.

---

## 8. Verifying Provable Fairness & Metadata Integrity

- **Randomness Audit Trail (`randomness_oracle`):** Multi-source commit-reveal rounds record immutable audit entries (`get_audit_entry`, `verify_round_fairness`) so any player can verify that loot box rolls, treasure vault rewards, and encounter outcomes were derived without bias or manipulation. See [RANDOMNESS_ORACLE.md](RANDOMNESS_ORACLE.md).
- **Metadata Integrity (`metadata_resolver`):** Verify off-chain IPFS JSON/media files against their on-chain SHA-256 `content_hash` (`verify_content_integrity`) and inspect pin durability (`check_pin_status`, `get_pin_count`).

---

## 9. Safety Tips & Support

- **Never share your Stellar secret key (`S...`).** Only your public address (`G...`) is needed to receive assets or rewards.
- **Verify Contract IDs:** Confirm the official deployed contract ID from the verified release artifacts (`deployment/artifacts/`) before signing transactions.
- **Need help?** Check [TROUBLESHOOTING.md](TROUBLESHOOTING.md), browse [GitHub Discussions](https://github.com/Space-Nebula/stellar-nebula-nomad/discussions), or report security concerns privately via [docs/BUG_BOUNTY.md](BUG_BOUNTY.md).
