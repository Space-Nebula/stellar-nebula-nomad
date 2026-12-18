# Stellar Nebula Nomad — Deployment Guide

This guide covers building, verifying, optimizing, deploying, and operating **Stellar Nebula Nomad** across Local, Futurenet, Testnet, and Mainnet environments.

> For release-specific operational procedures (economy rebalance config, blue/green alias flips, and live incident triage), see [docs/runbooks/deployment.md](runbooks/deployment.md) and [docs/runbooks/rollback.md](runbooks/rollback.md).

---

## 1. Prerequisites

| Tool | Requirement | Purpose |
|------|-------------|---------|
| Rust toolchain | 1.75+ (`rustup`) | Compile native tests & Soroban WASM |
| WASM target | `wasm32v1-none` | Soroban WebAssembly target |
| Stellar CLI | Latest (`cargo install --locked stellar-cli`) | Build, optimize, deploy, and invoke contracts |
| Python 3 | 3.10+ | Storage-key collision validator & WASM size checks |
| Docker & Docker Compose | Latest | Local Stellar Quickstart, Prometheus, and Grafana |
| Terraform (optional) | 1.6+ | Provision cloud infrastructure (`infrastructure/`) |

```bash
rustup target add wasm32v1-none
stellar --version
python3 --version
```

---

## 2. Pre-Deployment Verification Gates

Every deployment candidate **must** pass all CI verification gates before shipping:

```bash
# 1. Verify formatting
cargo fmt --all -- --check

# 2. Run Clippy with pedantic warnings denied
cargo clippy --all-targets --all-features --locked -- -D warnings

# 3. Verify zero storage-key collisions across all modules
python3 scripts/check_storage_keys.py --strict

# 4. Run full unit and integration test suite
cargo test --all --locked

# 5. Verify Rustdoc builds cleanly without missing docs
RUSTDOCFLAGS="-D missing_docs" cargo doc --all --no-deps --document-private-items=false --locked

# 6. Build and optimize release WASM binary
CARGO_INCREMENTAL=0 stellar contract build --verbose
./scripts/optimize-wasm.sh

# 7. Enforce the <= 64 KB (65,536 bytes) Soroban WASM size budget
python3 scripts/check-wasm-sizes.py
```

### Security Audit Gates (Required for Mainnet)
```bash
cargo audit
cargo deny check licenses bans sources
gitleaks detect --no-banner -v .
```

---

## 3. Local Development Stack (Docker)

Spin up Stellar Quickstart (Horizon + Soroban RPC), contract hot-reload, Prometheus, and Grafana locally:

```bash
cp .env.example .env
docker compose -f docker-compose.dev.yml up --build
```

- **Horizon API:** `http://localhost:8000`
- **Grafana Dashboards:** `http://localhost:3000` (see [docs/DEV_ENVIRONMENT.md](DEV_ENVIRONMENT.md) and [docs/MONITORING_SETUP.md](MONITORING_SETUP.md))

---

## 4. Network Configuration

Configure Stellar CLI network profiles once per machine:

```bash
# Futurenet
stellar network add \
  --rpc-url https://rpc-futurenet.stellar.org \
  --network-passphrase "Test SDF Future Network ; October 2024" \
  futurenet

# Testnet
stellar network add \
  --rpc-url https://soroban-testnet.stellar.org \
  --network-passphrase "Test SDF Network ; September 2015" \
  testnet

# Mainnet (Public Stellar Network)
stellar network add \
  --rpc-url https://mainnet.sorobanrpc.com \
  --network-passphrase "Public Global Stellar Network ; September 2015" \
  mainnet
```

Verify networks with `stellar network ls`.

---

## 5. Deploying Smart Contracts

Use `scripts/deploy.sh` to build, optimize, hash, deploy, archive artifacts under `deployment/artifacts/<network>/`, log to `.deploy-<network>.log`, and optionally verify and update deployment aliases.

### Futurenet / Testnet Deployment
```bash
# Fund deployer identity on testnet
stellar keys generate deployer --network testnet
stellar keys fund deployer --network testnet

# Build, optimize, deploy, and run post-deploy verification
./scripts/deploy.sh testnet deployer --with-verify --alias nebula-testnet-v1
```

### Blue/Green Staging & Mainnet Deployment
```bash
# Deploy new green contract; promote production alias ONLY if scripts/verify.sh passes
./scripts/deploy.sh mainnet mainnet-deployer \
  --with-verify \
  --bluegreen \
  --prod-alias nebula-mainnet-prod
```

Artifacts produced by `scripts/deploy.sh`:
- `deployment/artifacts/<network>/latest-id.txt` — Deployed Contract ID
- `deployment/artifacts/<network>/latest-hash.txt` — SHA-256 hash of optimized WASM
- `deployment/artifacts/<network>/stellar_nebula_nomad-<prefix>.wasm` — Archived binary for rollback/audit
- `deployment/aliases/<alias>.txt` — Active alias pointer
- `.deploy-<network>.log` — Append-only timestamped deployment audit log

---

## 6. Post-Deployment Initialization Checklist

Execute these initialization steps in order immediately after deploying a fresh contract instance (using the governance/admin multisig account on mainnet):

1. **Access Control & Emergency Controls**
   - Initialize RBAC roles (`init_rbac`) and emergency admin multisig (`initialize_admins`).
   - Verify `is_paused` returns `false`.
2. **Contract Versioning**
   - Initialize version metadata (`initialize_version`) and verify with `get_version`.
3. **Economic & Gameplay Configuration**
   - Configure upgrade curve (`set_upgrade_economy`), repair sink (`set_repair_config`), dynamic pricing (`init_pricing_config` / `set_pricing_config`), and market oracle sources (`initialize_oracle`).
4. **Metadata Resolver & IPFS Pinning**
   - Set production IPFS gateway (`set_gateway`) and fallback metadata (`set_fallback_metadata`).
   - Configure cache TTL and capacity (`configure_cache`).
   - Pin genesis metadata JSON/media assets with `./scripts/pin_metadata.sh batch <dir>` and verify hashes with `./scripts/pin_metadata.sh verify <cid> <sha256>`.
5. **Randomness Oracle**
   - Register independent oracle contributors and quorum (`init_randomness_oracle`), then run a smoke-test commit-reveal round.
6. **Bug Bounty Engine**
   - Initialize `init_bounty_engine` with Security Council approvers, approval threshold, and high-value timelock, then fund via `fund_bounty_pool` (see [docs/BUG_BOUNTY.md](BUG_BOUNTY.md)).

---

## 7. Off-Chain Services, Frontend & Infrastructure

| Layer | Location | Deployment / Runbook |
|-------|----------|----------------------|
| **Cloud Infrastructure (Terraform)** | `infrastructure/` | Run `terraform plan` then `terraform apply` per environment (`infrastructure/environments/`). See [docs/runbooks/INFRASTRUCTURE.md](runbooks/INFRASTRUCTURE.md). |
| **Backend Services** | `backend/analytics-api/`, `backend/websocket-server/`, `services/` | Configure `CONTRACT_ID`, `SOROBAN_RPC_URL`, and `HORIZON_URL` from `.env.example`, then deploy containers. |
| **Frontend / PWA** | `frontend/` | Build static assets with `npm ci && npm run build` and publish to S3/CloudFront CDN (`docs/ASSET_DELIVERY.md`). |
| **Monitoring & Alerting** | `monitoring/`, `setup-monitoring.sh` | Launch Prometheus, Grafana, Alertmanager, and Loki (`docs/runbooks/MONITORING.md`). |
| **Backups & Disaster Recovery** | `scripts/backup.sh`, `scripts/verify-backup.sh`, `scripts/restore.sh` | Schedule daily Horizon/state backups and validate quarterly with `scripts/test-disaster-recovery.sh` (`docs/DISASTER_RECOVERY_PLAN.md`). |

---

## 8. Rollback & Incident Recovery

If post-deploy verification fails or anomalies appear in production:

1. **Config-Level Mitigation (Fastest):** Retune economic/rate-limit parameters on-chain or activate `pause_contract`.
2. **Contract Alias Rollback:** Run `./scripts/rollback.sh <network> <identity>` to revert traffic to the last verified deployment artifact.
3. **Full Incident Response:** Follow [docs/runbooks/incident-response.md](runbooks/incident-response.md) and [docs/ROLLBACK_PROCEDURES.md](ROLLBACK_PROCEDURES.md).
