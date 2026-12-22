# Nebula Nomad: Architecture & System Design

## System Architecture Diagram

```
╔════════════════════════════════════════════════════════════════════════════╗
║                         NEBULA NOMAD ECOSYSTEM                             ║
╚════════════════════════════════════════════════════════════════════════════╝

                           ┌─ Player Wallets ─┐
                           │  (Stellar PKC)   │
                           └────────┬──────────┘
                                    │
                  ┌─────────────────┼─────────────────┐
                  │                 │                 │
                  ▼                 ▼                 ▼
        ┌──────────────────┐ ┌───────────────┐ ┌───────────────┐
        │ Web Frontend     │ │  Mobile App   │ │    CLI        │
        │  (React/Vue)     │ │  (Native)     │ │  (Soroban)    │
        └────────┬─────────┘ └────────┬──────┘ └───────┬───────┘
                 │                    │                │
                 └────────────────────┼────────────────┘
                                      │ HTTPS/JSON-RPC
                    ┌─────────────────▼──────────────────┐
                    │   Stellar RPC Endpoint             │
                    │  (rpc-futurenet.stellar.org)       │
                    └────────────────┬───────────────────┘
                                     │
        ╔════════════════════════════▼════════════════════════════╗
        ║          STELLAR SOROBAN LAYER-1 CONTRACTS             ║
        ╠════════════════════════════════════════════════════════╣
        ║                                                        ║
        ║  ┌──────────────────────────────────────────────────┐  ║
        ║  │ NEBULA EXPLORER CONTRACT                         │  ║
        ║  │ ─────────────────────────────────────────────────│  ║
        ║  │ scan_nebula(region_id: u64) → NebulaScan         │  ║
        ║  │                                                  │  ║
        ║  │ Logic:                                           │  ║
        ║  │  • seed = region_id ⊕ ledger_sequence            │  ║
        ║  │  • density = seed % 100                          │  ║
        ║  │  • color = ["violet", "cyan", ...][seed % 4]     │  ║
        ║  │  • resources classification based on density     │  ║
        ║  └──────────────────────────────────────────────────┘  ║
        ║                           ▲                            ║
        ║                           │                            ║
        ║  ┌──────────────────────────────────────────────────┐  ║
        ║  │ RESOURCE MINTER CONTRACT                         │  ║
        ║  │ ─────────────────────────────────────────────────│  ║
        ║  │ mint_resource(player, type, qty) → Resource      │  ║
        ║  │                                                  │  ║
        ║  │ Features:                                        │  ║
        ║  │  • Sequential resource IDs                       │  ║
        ║  │  • Owner tracking (immutable ledger)             │  ║
        ║  │  • Tradeable on DEXs                             │  ║
        ║  │  • Multiple resource types supported             │  ║
        ║  └──────────────────────────────────────────────────┘  ║
        ║                           ▲                            ║
        ║                           │                            ║
        ║  ┌──────────────────────────────────────────────────┐  ║
        ║  │ SHIP REGISTRY CONTRACT (NFT)                     │  ║
        ║  │ ─────────────────────────────────────────────────│  ║
        ║  │ register_ship(owner, name) → Ship                │  ║
        ║  │ upgrade_ship(ship_id, type) → Ship (upgraded)    │  ║
        ║  │                                                  │  ║
        ║  │ Features:                                        │  ║
        ║  │  • Unique NFT per ship                           │  ║
        ║  │  • Owner-based access control                    │  ║
        ║  │  • Level & capability progression                │  ║
        ║  │  • Transfer/trade support                        │  ║
        ║  └──────────────────────────────────────────────────┘  ║
        ║                           ▲                            ║
        ║                           │ Cross-contract calls       ║
        ║  ┌──────────────────────────────────────────────────┐  ║
        ║  │ SHARED STATE (Soroban Persistent Storage)        │  ║
        ║  │ ─────────────────────────────────────────────────│  ║
        ║  │ • Player profiles (ownership, stats)             │  ║
        ║  │ • Ship registry (metadata, upgrades)             │  ║
        ║  │ • Resource ledger (immutable history)            │  ║
        ║  │ • Leaderboards (top explorers)                   │  ║
        ║  └──────────────────────────────────────────────────┘  ║
        ║                                                        ║
        ║  ┌──────────────────────────────────────────────────┐  ║
        ║  │ SOROBAN RUNTIME                                  │  ║
        ║  │ ─────────────────────────────────────────────────│  ║
        ║  │ • WebAssembly (WASM) execution environment       │  ║
        ║  │ • Deterministic contract behavior                │  ║
        ║  │ • Ledger seeding for verifiable randomness       │  ║
        ║  └──────────────────────────────────────────────────┘  ║
        ║                                                        ║
        ╚════════════════════════════════════════════════════════╝
                                  ▲
                                  │ Transactions
                    ┌─────────────┴──────────────┐
                    │                            │
        ┌───────────▼──────────┐    ┌──────────▼─────────┐
        │ Stellar Mainnet      │    │  Stellar Futurenet │
        │ (Production)         │    │  (Testnet)         │
        │                      │    │                    │
        │ • Public ledger      │    │ • Development      │
        │ • Real assets        │    │ • Safe testing     │
        │ • Mainnet consensus  │    │ • Futurenet tokens │
        └──────────────────────┘    └────────────────────┘


╔════════════════════════════════════════════════════════════════════════════╗
║                      GAME STATE FLOW DIAGRAM                               ║
╚════════════════════════════════════════════════════════════════════════════╝

Player Starts
    │
    ▼
1. REGISTRATION PHASE
    ├─ Create Stellar account
    ├─ Receive default ship NFT
    └─ 0 resources collected

    │
    ▼
2. EXPLORATION PHASE
    ├─ Select region to scan
    ├─ scan_nebula(region_id) called
    ├─ Contract generates: density, color, resource_level
    └─ Player observes nebula characteristics

    │
    ▼
3. COLLECTION PHASE
    ├─ Decide to collect resources
    ├─ mint_resource(resource_type, quantity) called
    ├─ New resource NFT created
    └─ Ledger records ownership

    │
    ▼
4. UPGRADE PHASE
    ├─ Collect multiple resources
    ├─ Trade for upgrade materials
    ├─ upgrade_ship(upgrade_type) called
    ├─ Ship stats improved (scan_range, level)
    └─ Return to EXPLORATION with better ship

    │
    ▼
5. TRADING PHASE
    ├─ List resources/ships on DEX
    ├─ Exchange with other players
    ├─ Participate in secondary market
    └─ Value creation from gameplay

    │
    ▼
Loop: Steps 2-5 repeat indefinitely


╔════════════════════════════════════════════════════════════════════════════╗
║                    DATA FLOW: SCANNING A NEBULA                            ║
╚════════════════════════════════════════════════════════════════════════════╝

User Action                Input                Contract Processing
─────────────              ─────                ──────────────────

Player clicks
"Scan Nebula"  ──────► region_id: 42 ──────┐
                                             │
                                             ▼
                                    ┌─────────────────┐
                                    │ Get ledger data │
                                    │ seq: 1739609600 │
                                    └────────┬────────┘
                                             │
                                             ▼
                                    ┌──────────────────┐
                                    │ Mix inputs:      │
                                    │ seed = 42 ⊕      │
                                    │ 1739609600       │
                                    └────────┬─────────┘
                                             │
                                             ▼
                                    ┌──────────────────┐
                                    │ Generate props:  │
                                    │ density = %100   │
                                    │ color = %4       │
                                    └────────┬─────────┘
                                             │
                                             ▼
                                    ┌──────────────────┐
                                    │ Classify:        │
                                    │ if 0-33: sparse  │
                                    │ if 34-66: mod    │
                                    │ if 67-100: abund │
                                    └────────┬─────────┘
                                             │
                                             ▼
                                    ┌──────────────────┐
Return to                           │ Store in ledger  │
Player:                             │ (immutable)      │
"Magenta nebula" ◄───────────────┤                    │
"Abundant resources"                │ Return to caller │
"Scan confirmed"                    └──────────────────┘


╔════════════════════════════════════════════════════════════════════════════╗
║                     CONTRACT INTERACTION MATRIX                            ║
╚════════════════════════════════════════════════════════════════════════════╝

                 │ Nebula   │ Resource │ Ship     │ Ledger
                 │ Explorer │ Minter   │ Registry │ State
─────────────────┼──────────┼──────────┼──────────┼─────────
Nebula Explorer  │    •     │    ◄─    │          │    ◄─
Resource Minter  │          │    •     │          │    ◄─
Ship Registry    │          │          │    •     │    ◄─
─────────────────┼──────────┼──────────┼──────────┼─────────

Legend:
• = Primary module logic
◄─ = Read from state
→ = Write to state


╔════════════════════════════════════════════════════════════════════════════╗
║                    DEPLOYMENT ARCHITECTURE                                 ║
╚════════════════════════════════════════════════════════════════════════════╝

Development Environment
┌─────────────────────────┐
│ Local Machine           │
│ • cargo build           │
│ • cargo test            │
│ • soroban invoke        │
└────────────┬────────────┘
             │
             ▼
Integration Testing
┌─────────────────────────┐
│ Stellar Futurenet       │
│ • GitHub Actions CI/CD  │
│ • Run full test suite   │
│ • Contract optimization │
└────────────┬────────────┘
             │
             ▼
Staging Environment
┌─────────────────────────┐
│ Stellar Testnet         │
│ • Pre-deployment check  │
│ • User acceptance tests │
│ • Load testing          │
└────────────┬────────────┘
             │
             ▼
Production Environment
┌─────────────────────────┐
│ Stellar Mainnet         │
│ • Live deployment       │
│ • Real assets           │
│ • Player data           │
└─────────────────────────┘

```

## Key Architectural Decisions

### 1. Ledger-Seeded Procedural Generation

- **Why**: Deterministic + verifiable (no server manipulation)
- **How**: `seed = region_id ⊕ ledger_sequence`
- **Benefit**: Players can always verify nebula properties

### 2. Modular Contract Design

- **Why**: Separation of concerns, easier to audit
- **How**: Nebula Explorer, Resource Minter, Ship Registry as separate modules
- **Benefit**: Each contract can be upgraded/replaced independently

### 3. Immutable Ledger Records

- **Why**: Guarantees fairness and prevents exploits
- **How**: All discoveries and creations are permanent
- **Benefit**: Players trust the system

### 4. Asset-Native Design

- **Why**: Leverage Stellar's native token & NFT support
- **How**: Resources and Ships are Soroban tokens
- **Benefit**: DEX integration, marketplace compatibility

### 5. No Combat/PvP

- **Why**: Reduces toxicity, enables cooperation
- **How**: Only exploration & resource collection mechanics
- **Benefit**: Inclusive community, lower barrier to entry

---

## Full-Stack & Multi-Domain Architecture (Mainnet Release)

Beyond the three core exploration pillars illustrated above, the production `NebulaNomadContract` facade (`src/lib.rs`) coordinates bounded domain modules sharing Soroban's three storage tiers (`Instance`, `Persistent`, `Temporary`) under strict key namespacing ([STORAGE_KEY_CONVENTIONS.md](STORAGE_KEY_CONVENTIONS.md)):

| Layer / Domain | Modules & Directories | Responsibility |
|----------------|-----------------------|----------------|
| **Exploration & Procedural Generation** | `nebula_explorer`, `nebula_gen`, `constellation_mapper`, `wormhole_traveler`, `portal_registry`, `weather_system`, `anomaly_classifier`, `ai_mission_engine` | Deterministic 16×16 grids, TTL-managed anomaly layouts, navigation, missions, and dynamic nebula conditions |
| **Ships, Customization & Progression** | `ship_nft`, `ship_registry`, `ship_upgrade`, `ship_repair`, `ship_abilities`, `skins`, `theme_customizer`, `soul_binding`, `achievements`, `badges`, `seasons`, `battle_pass`, `tournament`, `elo_rating` | Explorer NFT lifecycle, upgrades, durability sinks, progression, competitive brackets, and cosmetics |
| **Economy, DeFi & Social** | `resource_minter/`, `dex_integration`, `dynamic_pricing`, `staking`, `yield_farming`, `nomad_bonding`, `nft_marketplace/`, `treasure_vault`, `loot_system`, `crafting`, `alliance_manager`, `guild_economy`, `guild_quests`, `economics/` | Resource supply, order book, EMA/SMA pricing, staking, co-op bonding, guilds, and anti-whale controls |
| **Governance, Security & Controls** | `access_control/`, `governance`, `dao`, `emergency_controls`, `reentrancy_guard`, `rate_limiter`, `input_validation`, `audit_logger`, `bug_bounty_payout`, `anti_cheat`, `bot_detection` | RBAC, DAO proposals, emergency pause/timelock, inbound reentrancy mutex, audit logs, and bounty payouts |
| **Oracles, Metadata & Interop** | `metadata_resolver`, `randomness_oracle`, `market_oracle`, `bridge/`, `integrations/`, `cache_layers`, `cache_ttl_manager`, `event_scheduler`, `contract_versioning`, `migration_framework`, `privacy_stats` | IPFS metadata resolution/caching/fallback, multi-source commit-reveal randomness, market feeds, Ethereum bridge, and upgrades |
| **Off-Chain Ecosystem** | `backend/` (Analytics API, WebSockets), `frontend/` (Web/PWA), `mobile/`, `sdk/` (TypeScript SDK), `services/` (Relayer, Streaming, Webhooks, Notifications), `subgraph/`, `infrastructure/` (Terraform), `monitoring/` | Indexing, real-time player notifications, wallet UX, CDN delivery, observability, and cloud operations |

See [MODULE_ARCHITECTURE.md](MODULE_ARCHITECTURE.md) and [docs/adr/README.md](adr/README.md) for detailed design rationales and Architecture Decision Records (ADRs 001–011).

---

## Security Considerations

| Risk | Mitigation |
| --- | --- |
| Storage-key collisions across modules | Module-prefixed keys validated in CI by `scripts/check_storage_keys.py --strict` |
| Inbound reentrancy via custom accounts | Global mutex in `src/reentrancy_guard.rs` on financial state transitions |
| Randomness manipulation / modulo bias | Multi-source commit-reveal oracle + rejection sampling (`src/randomness_oracle.rs`) |
| Metadata unavailability / tampering | Bounded TTL cache, SHA-256 content integrity verification & fallback metadata (`src/metadata_resolver.rs`) |
| Arithmetic overflow / economic exploits | `overflow-checks = true`, `checked_*` arithmetic, anti-whale caps & dynamic pricing bands |
| Unauthorized admin or contract upgrades | RBAC, multisig admin rotation, timelocked unpause & emergency pause (`src/emergency_controls.rs`) |
| Unpatched post-launch vulnerabilities | Public mainnet Bug Bounty Program & on-chain payout engine (`docs/BUG_BOUNTY.md`) |
