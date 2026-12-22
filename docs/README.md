# Stellar Nebula Nomad — Documentation Index

Welcome to the documentation hub for **Stellar Nebula Nomad**, a decentralized space-exploration simulation built on Stellar Soroban.

---

## Core Guides

| Document | Audience | Description |
|----------|----------|-------------|
| [README.md](../README.md) | Everyone | Project overview, quick start, architecture highlights, and roadmap |
| [USER_GUIDE.md](USER_GUIDE.md) | Players & Operators | End-to-end gameplay guide: wallets, Ship NFTs, nebula scanning, resources, DEX trading, Nomad Bonding, staking, guilds, and fairness verification |
| [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) | Developers | Local toolchain setup, project layout, Soroban SDK 28 testing patterns, CI checks, and contribution workflow |
| [API_REFERENCE.md](API_REFERENCE.md) | Integrators & dApp Devs | Curated contract entry points, data structures, error types, and CLI/Rust examples |
| [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) | DevOps & Maintainers | Local Docker, Futurenet, Testnet, and Mainnet deployment procedures, WASM optimization, verification, and rollback |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Architects & Auditors | Full-stack architecture spanning Soroban contract domains, off-chain services, frontend, SDK, and cloud infrastructure |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Developers & Operators | Solutions for build, Soroban CLI, WASM size, storage key collisions, auth mocking, and runtime errors |

---

## API Specifications & Architecture Decision Records

- **OpenAPI Specification:** [docs/api/README.md](api/README.md) · [docs/api/openapi.yaml](api/openapi.yaml)
- **Architecture Decision Records (ADRs 001–011):** [docs/adr/README.md](adr/README.md)
- **Module Organization:** [MODULE_ARCHITECTURE.md](MODULE_ARCHITECTURE.md) · [MODULARIZATION.md](MODULARIZATION.md) · [STRUCTURE.md](STRUCTURE.md)

---

## Core Systems & Feature Guides

### Exploration, Ships & Gameplay
- [NOMAD_BONDING_GUIDE.md](NOMAD_BONDING_GUIDE.md) — Multi-sig cooperative bonds and passive yield delegation
- [CONSTELLATION_MAPPING.md](CONSTELLATION_MAPPING.md) — Constellation mapping mechanics
- [WORMHOLE_TRAVEL.md](WORMHOLE_TRAVEL.md) — Wormhole travel routes and navigation
- [PORTAL_REGISTRY.md](PORTAL_REGISTRY.md) — Portal registration and traversal
- [WEATHER_SYSTEM.md](WEATHER_SYSTEM.md) — Dynamic nebula weather effects
- [ANOMALY_CLASSIFICATION.md](ANOMALY_CLASSIFICATION.md) — Procedural anomaly types and risk/reward scoring
- [AI_MISSION_SYSTEM.md](AI_MISSION_SYSTEM.md) · [AI_MISSIONS.md](AI_MISSIONS.md) — Procedural mission generation
- [ACHIEVEMENTS.md](ACHIEVEMENTS.md) · [SEASONAL_SYSTEM.md](SEASONAL_SYSTEM.md) · [TOURNAMENT_GUIDE.md](TOURNAMENT_GUIDE.md)
- [COMBAT_REPLAY.md](COMBAT_REPLAY.md) · [PLAYER_HOUSING.md](PLAYER_HOUSING.md) · [ENTANGLEMENT_COMMS.md](ENTANGLEMENT_COMMS.md)

### Economy, Governance & Social
- [YIELD_MATH.md](YIELD_MATH.md) — Mathematical derivations for staking, yield, and ELO calculations
- [TREASURE_VAULT.md](TREASURE_VAULT.md) — Treasure vault discovery and loot tier mechanics
- [MARKET_ORACLE.md](MARKET_ORACLE.md) — Multi-source market price oracle and circuit breakers
- [ALLIANCES.md](ALLIANCES.md) · [GUILD_QUESTS.md](GUILD_QUESTS.md) · [REPUTATION_SYSTEM.md](REPUTATION_SYSTEM.md)
- [REFERRAL_PROGRAM.md](REFERRAL_PROGRAM.md) · [REVENUE_ATTRIBUTION.md](REVENUE_ATTRIBUTION.md)
- [GOVERNANCE_PROCESS.md](GOVERNANCE_PROCESS.md) — DAO proposals, voting, and execution lifecycle

### Infrastructure, Oracles & Metadata
- [METADATA_RESOLVER.md](METADATA_RESOLVER.md) — IPFS URI/CID resolution, TTL caching, schema/integrity validation, pinning, and graceful fallbacks
- [RANDOMNESS_ORACLE.md](RANDOMNESS_ORACLE.md) — Multi-source commit-reveal randomness oracle, unbiased range derivation, and audit trail
- [HORIZON_INTEGRATION.md](HORIZON_INTEGRATION.md) · [STELLAR_EXPERT_INTEGRATION.md](STELLAR_EXPERT_INTEGRATION.md)
- [ETHEREUM_BRIDGE.md](ETHEREUM_BRIDGE.md) — Cross-chain Ethereum ↔ Stellar bridge
- [EVENT_SCHEDULER_GUIDE.md](EVENT_SCHEDULER_GUIDE.md) · [BATCH_OPERATIONS.md](BATCH_OPERATIONS.md) · [REALTIME_SYSTEM.md](REALTIME_SYSTEM.md)
- [CACHING_STRATEGY.md](CACHING_STRATEGY.md) · [ASSET_DELIVERY.md](ASSET_DELIVERY.md) · [NOTIFICATIONS.md](NOTIFICATIONS.md)
- [PRIVACY_STATS.md](PRIVACY_STATS.md) · [PRIVACY_INTEGRATION_GUIDE.md](PRIVACY_INTEGRATION_GUIDE.md)

---

## Security, Audits & Bug Bounty

- [SECURITY.md](SECURITY.md) — Security policy, authentication model, arithmetic safety, and known limitations
- [BUG_BOUNTY.md](BUG_BOUNTY.md) — Mainnet Bug Bounty Program scope, severity tiers, SLAs, and payout workflow
- [BUG_BOUNTY_SUBMISSION.md](BUG_BOUNTY_SUBMISSION.md) — Structured vulnerability submission template
- [THREAT_MODEL.md](THREAT_MODEL.md) — STRIDE threat model and risk register
- [AUDIT_PREP.md](AUDIT_PREP.md) — Pre-audit checklist and auditor navigation map
- [ACCESS_CONTROL_PATTERNS.md](ACCESS_CONTROL_PATTERNS.md) · [RBAC_PATTERN_GUIDE.md](RBAC_PATTERN_GUIDE.md)
- [REENTRANCY_PROTECTION.md](REENTRANCY_PROTECTION.md) · [RATE_LIMITING.md](RATE_LIMITING.md) · [INPUT_VALIDATION.md](INPUT_VALIDATION.md)
- [ARITHMETIC_SAFETY_AUDIT.md](ARITHMETIC_SAFETY_AUDIT.md) · [UNSAFE.md](UNSAFE.md) · [ANTI_CHEAT.md](ANTI_CHEAT.md)
- [STORAGE_KEY_CONVENTIONS.md](STORAGE_KEY_CONVENTIONS.md) · [STORAGE_TIER_DECISION_MATRIX.md](STORAGE_TIER_DECISION_MATRIX.md)

---

## Operations, Upgrades, Monitoring & Testing

- **Operational Runbooks:** [docs/runbooks/README.md](runbooks/README.md) (deployment, rollback, troubleshooting, incident response, monitoring, infrastructure)
- **Upgrades & Migrations:** [CONTRACT_UPGRADES.md](CONTRACT_UPGRADES.md) · [UPGRADE_GUIDE.md](UPGRADE_GUIDE.md) · [MIGRATION_GUIDE.md](MIGRATION_GUIDE.md) · [ROLLBACK_PROCEDURES.md](ROLLBACK_PROCEDURES.md)
- **Disaster Recovery & Backups:** [DISASTER_RECOVERY_PLAN.md](DISASTER_RECOVERY_PLAN.md) · [BACKUP_RECOVERY_README.md](BACKUP_RECOVERY_README.md) · [BACKUP_VERIFICATION.md](BACKUP_VERIFICATION.md)
- **Observability:** [MONITORING_ARCHITECTURE.md](MONITORING_ARCHITECTURE.md) · [MONITORING_SETUP.md](MONITORING_SETUP.md) · [HEALTH_MONITORING.md](HEALTH_MONITORING.md) · [LOGGING.md](LOGGING.md)
- **Performance & Size:** [WASM_SIZE_OPTIMIZATION.md](WASM_SIZE_OPTIMIZATION.md) · [CONTRACT_SIZE_MONITORING.md](CONTRACT_SIZE_MONITORING.md) · [GAS_OPTIMIZATION_GUIDE.md](GAS_OPTIMIZATION_GUIDE.md) · [PERFORMANCE_TESTING.md](PERFORMANCE_TESTING.md)
- **Testing & Quality:** [TESTING_OVERVIEW.md](TESTING_OVERVIEW.md) · [SECURITY_TESTING.md](SECURITY_TESTING.md) · [MUTATION_TESTING.md](MUTATION_TESTING.md) · [CONTRACT_UPGRADE_TESTING.md](CONTRACT_UPGRADE_TESTING.md) · [CI_OPTIMIZATION.md](CI_OPTIMIZATION.md)
- **Conventions:** [ERROR_HANDLING.md](ERROR_HANDLING.md) · [ERROR_CODES.md](ERROR_CODES.md) · [NAMING_CONVENTIONS.md](NAMING_CONVENTIONS.md) · [DEV_ENVIRONMENT.md](DEV_ENVIRONMENT.md) · [STAGING_ENVIRONMENT.md](STAGING_ENVIRONMENT.md)

---

## Companion Packages

- **Frontend Web App & PWA:** [frontend/README.md](../frontend/README.md) · [frontend/ARCHITECTURE.md](../frontend/ARCHITECTURE.md)
- **TypeScript SDK:** [sdk/README.md](../sdk/README.md)
- **Infrastructure as Code (Terraform):** [infrastructure/README.md](../infrastructure/README.md)
- **Backup Automation:** [infrastructure/backup/README.md](../infrastructure/backup/README.md)
