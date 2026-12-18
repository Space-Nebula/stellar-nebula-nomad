# Mainnet Launch Execution Checklist (Day-Of Operator Sheet)

Companion quick-execution checklist to [docs/MAINNET_LAUNCH_PLAN.md](../docs/MAINNET_LAUNCH_PLAN.md). Print or pin in `#war-room-mainnet` during the launch window.

---

## 1. T-24h Freeze & Artifact Lock

- [ ] Checkout release tag: `git checkout v1.0.0-mainnet && git status --short`
- [ ] Run pre-flight gate: `./scripts/mainnet-preflight.sh`
- [ ] Record frozen WASM SHA-256: `sha256sum target/wasm32v1-none/release/stellar_nebula_nomad.optimized.wasm`
- [ ] Verify optimized WASM size <= 65,536 bytes
- [ ] Confirm unanimous Go/No-Go sign-off from Launch Commander, Contract Lead, Security Lead, and SRE Lead
- [ ] Confirm multi-sig hardware signers (3-of-5) online and funded on Stellar Mainnet

## 2. T-2h Infrastructure & Telemetry Readiness

- [ ] Confirm `terraform plan` in `infrastructure/environments/prod` shows zero unintended drift
- [ ] Confirm monitoring stack healthy: `python3 monitoring/validate-monitoring.py`
- [ ] Confirm primary & fallback Mainnet Soroban RPC and Horizon endpoints return current ledger
- [ ] Confirm relayer XLM balance >= 500 XLM and PostgreSQL RDS Multi-AZ healthy
- [ ] Take pre-launch database snapshot (`./scripts/backup/backup-postgres.sh`)

## 3. T-0 Mainnet Contract Deployment

- [ ] Deploy contract (blue/green + verification):
      `./scripts/deploy.sh mainnet <deployer-identity> --with-verify --bluegreen --prod-alias nebula-prod`
- [ ] Record deployed Mainnet Contract ID in `deployment/artifacts/mainnet/` and verify on Stellar.expert
- [ ] Initialize core contract and multi-sig emergency admins (`emergency_controls::initialize_admins`)
- [ ] Initialize feature flags (`feature_flags::initialize`) and register emergency operators (`add_operator`)
- [ ] Apply initial production economic parameters (`set_upgrade_economy`, `set_repair_config`, `set_pricing_config`)
- [ ] Run read-back verification (`./scripts/verify.sh mainnet <contract-id>`)

## 4. T+0 to T+2h — Stage 0 Internal Canary (Allowlist Only)

- [ ] Keep public rollouts at `1` bps (`0.01%`) with internal team addresses on allowlist
- [ ] Execute live mainnet smoke transactions: nebula scan, resource mint, ship upgrade, repair, DEX listing
- [ ] Confirm zero unexpected reverts, expected event streams in `services/streaming`, and live metrics in Grafana
- [ ] Publish official Contract ID & WASM hash on status page and community channels

## 5. Progressive Rollout Gates

- [ ] **T+2h (Stage 1 — 5%)**: Error rate < 0.5%, p99 RPC < 2s -> ramp core flags to `500` bps
- [ ] **T+24h (Stage 2a — 25%)**: 24h soak clean, economic invariants verified -> ramp to `2_500` bps
- [ ] **T+48h (Stage 2b — 50%)**: Relayer & DB headroom > 50%, anti-cheat queue healthy -> ramp to `5_000` bps
- [ ] **T+72h (Stage 3 — 100% GA)**: All SLOs met -> ramp GA flags to `10_000` bps and announce General Availability

## 6. Emergency Quick-Action Commands

- **Kill single feature (< 60s)**: invoke `feature_flags::trigger_kill_switch` (or click **Kill Switch** in `FeatureFlagDashboard`)
- **Kill all gated features (< 60s)**: invoke `feature_flags::set_global_kill_switch(..., true)`
- **Pause entire contract (< 5m)**: invoke `emergency_controls::pause_contract`
- **Rollback contract alias (< 10m)**: `./scripts/rollback.sh mainnet --alias nebula-prod`
- **Restore database**: `./scripts/backup/restore-postgres.sh <backup-file>`
