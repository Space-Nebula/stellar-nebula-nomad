# Stellar Nebula Nomad — Comprehensive Mainnet Launch Plan

> **Issue #722** — End-to-end launch strategy, readiness criteria, T-14d to T+7d execution schedule, monitoring SLIs/SLOs, emergency rollback tiers, stakeholder communications, and launch drill verification for Stellar Public Network (Mainnet).

---

## 1. Executive Summary & Launch Scope

This plan governs the controlled production launch of **Stellar Nebula Nomad** onto the **Stellar Public Network (`Public Global Stellar Network ; September 2015`)**. The launch uses a defense-in-depth progressive rollout backed by multi-sig governance, on-chain feature flags (`src/feature_flags.rs`), emergency pause controls (`src/emergency_controls.rs`), and blue/green contract aliases (`scripts/deploy.sh`, `scripts/rollback.sh`).

### Components in Scope

| Layer | Artifacts / Paths | Deployment Target |
| --- | --- | --- |
| **Smart Contracts (Soroban WASM)** | `src/` (`stellar_nebula_nomad.optimized.wasm`, <= 64 KB) | Stellar Mainnet (`https://soroban-mainnet.stellar.org`) |
| **Frontend & PWA** | `frontend/` | CloudFront CDN + S3 static hosting + WAF |
| **Analytics & WebSocket Backends** | `backend/analytics-api/`, `backend/websocket-server/` | AWS API Gateway + Lambda / ECS production cluster |
| **Off-Chain Services** | `services/relayer/`, `services/streaming/`, `services/notifications/`, `services/webhook/` | Production containers with AWS Secrets Manager |
| **Database & Backups** | `infrastructure/modules/database/`, `scripts/backup/` | Multi-AZ PostgreSQL RDS + encrypted S3 WAL/daily backups |
| **Observability Stack** | `monitoring/` (Prometheus, Alertmanager, Grafana, Promtail/Loki, `contract_exporter.py`) | Dedicated monitoring VPC with PagerDuty/Slack receivers |

---

## 2. Launch Command Structure & Roles

| Role | Primary Responsibility | Authority |
| --- | --- | --- |
| **Launch Commander (LC)** | Owns T-0 timeline, conducts Go/No-Go vote, authorizes phase promotions and halt decisions | Final Go/No-Go & stage-gate sign-off |
| **Smart Contract Lead** | Builds reproducible WASM artifact, executes mainnet deploy/init/verify, inspects on-chain state | Deployer key + 1 of 5 multi-sig signers |
| **Security Lead** | Verifies final audit sign-off, monitors anomaly/anti-cheat/bridge alerts, owns kill-switch authority | Emergency operator + 1 of 5 multi-sig signers |
| **SRE / Infrastructure Lead** | Operates Terraform prod stack, RPC failover, database backups, WAF, Prometheus/Grafana alerts | Production AWS/Terraform & monitoring ops |
| **Frontend & Services Lead** | Manages CDN deployment, feature flag percentages, relayer balance, WebSocket/streaming health | Feature-flag operator (`FeatureFlagDashboard`) |
| **Communications Lead** | Publishes status updates, community announcements, and incident advisories | Status page, Discord, X/Twitter, GitHub releases |
| **Multi-Sig Signers (3-of-5)** | Co-sign admin initialization, high-risk config updates, unpause (`execute_unpause`), and flag restores | Hardware-backed Stellar mainnet multi-sig |

---

## 3. Pre-Launch Readiness Checklist

All items in Sections 3.1–3.6 are **hard blockers** for the T-24h Go/No-Go gate.

### 3.1 Smart Contracts & Code Quality
- [ ] Release tag cut from verified `main` commit; `git status` clean and reproducible build hash recorded.
- [ ] `cargo build --verbose --locked` and `stellar contract build --verbose` pass with zero errors.
- [ ] `cargo fmt --all -- --check` and `cargo clippy --all-targets --all-features --locked -- -D warnings` pass cleanly.
- [ ] `python3 scripts/check_storage_keys.py --strict` reports zero collisions and zero bare generic keys.
- [ ] `cargo test --all --locked` (including `tests/security/*`, `tests/upgrades/*`, `tests/integration/*`, `tests/chaos/*`) passes 100%.
- [ ] Optimized WASM binary size is strictly `<= 65,536` bytes (`scripts/check-wasm-sizes.py` passes).
- [ ] `cargo doc --all --no-deps --locked` passes with `RUSTDOCFLAGS="-D missing_docs"`.

### 3.2 Security & Audit Sign-Off
- [ ] Final pre-mainnet security audit (`docs/FINAL_SECURITY_AUDIT_REPORT.md`) signed off with **0 Critical** and **0 High** open findings.
- [ ] Dependency and secret scans (`cargo audit`, `cargo deny`, `.gitleaks.toml`) report zero unresolved vulnerabilities or leaked secrets.
- [ ] Multi-sig admin set (3-of-5 hardware wallets) funded with XLM reserves and verified on mainnet.
- [ ] `emergency_controls::initialize_admins` and `feature_flags::initialize` payloads peer-reviewed by 2 independent engineers.
- [ ] Bug bounty policy (`docs/BUG_BOUNTY.md`) and security disclosure email live and monitored.

### 3.3 Infrastructure & Backups
- [ ] `infrastructure/environments/prod/` Terraform plan reviewed, applied, and drift-free.
- [ ] Primary and fallback Stellar Mainnet RPC / Horizon endpoints configured and load-tested.
- [ ] TLS 1.3 certificates active on all public domains; AWS WAF rate-limiting and managed rule groups enforced (`infrastructure/waf.tf`).
- [ ] Multi-AZ PostgreSQL RDS active with automated snapshots, point-in-time recovery (PITR), and cross-region S3 backup replication (`infrastructure/backup/s3.tf`).
- [ ] End-to-end backup & restore verification (`scripts/verify-backup.sh` and `scripts/test-disaster-recovery.sh`) completed within the last 7 days with RPO <= 15 min and RTO <= 30 min.

### 3.4 Monitoring, Alerting & On-Call
- [ ] Prometheus scrape targets healthy (`monitoring/validate-monitoring.py` passes).
- [ ] Alertmanager routing verified end-to-end with test alerts delivered to `#nebula-critical`, `#nebula-alerts`, and PagerDuty.
- [ ] All Grafana dashboards (`contract-health`, `economic`, `game-metrics`, `system-health`, `backup-recovery`, `alerts`) displaying live telemetry.
- [ ] 24/7 primary + secondary on-call rotation scheduled for T-0 through T+14d.

### 3.5 Feature Flags & Rollout Safety
- [ ] On-chain feature flags initialized with high-risk modules gated behind low initial rollouts (`ethereum_bridge` <= 500 bps, new shaders/experiments <= 2,500 bps).
- [ ] Emergency operators registered via `feature_flags::add_operator` and verified able to fire `trigger_kill_switch` and `set_global_kill_switch(true)`.
- [ ] Relayer accounts (`services/relayer/`) funded with dedicated XLM fee-bump budgets and alert thresholds set at 20% remaining balance.

### 3.6 Communications & Support
- [ ] Public status page live with automated health checks.
- [ ] Community announcement posts, FAQ, and support escalation macros pre-approved.
- [ ] Incident communication channels (`#war-room-mainnet`, `#nebula-critical`) staffed.

---

## 4. Phased Launch Timeline (T-14d to T+7d)

| Milestone | Window | Objective | Key Activities & Exit Criteria |
| --- | --- | --- | --- |
| **Phase 0: Code Freeze & Final Verification** | **T-14d to T-10d** | Lock release candidate | Cut `release/v1.0.0-mainnet`; freeze non-security merges; complete final security audit remediation; run full testnet soak with synthetic load. |
| **Phase 1: Infrastructure & Key Ceremony** | **T-9d to T-5d** | Stand up production | Apply `infrastructure/environments/prod/`; execute 3-of-5 multi-sig hardware wallet key ceremony; verify secrets in AWS Secrets Manager; run DR backup/restore drill. |
| **Phase 2: Launch Rehearsal (Game Day)** | **T-4d to T-2d** | Prove operational muscle | Execute full end-to-end dry run on testnet: deploy, initialize, smoke-test, ramp flags `1% -> 5%`, fire kill-switch, pause/unpause contract, execute alias rollback, confirm alert paging. |
| **Phase 3: Go / No-Go Gate** | **T-24h** | Formal launch decision | Launch Commander chairs Go/No-Go review across all 6 leads; publish SHA-256 of frozen WASM artifact; lock production change freeze. |
| **Phase 4: Mainnet Deployment Window** | **T-2h to T-0** | Deploy & verify on Mainnet | Run pre-flight script (`scripts/mainnet-preflight.sh`); deploy optimized WASM via `scripts/deploy.sh mainnet`; run `initialize`, `initialize_admins`, `feature_flags::initialize`, and economy config; run `scripts/verify.sh`; verify contract ID on Stellar.expert. |
| **Stage 0: Internal Canary** | **T+0 to T+2h** | Team-only live verification | Keep public flags at `1` bps + internal allowlist; team executes real mainnet transactions (scan, mint, repair, upgrade, trade, governance read); verify zero reverts, accurate fee accounting, and live Prometheus/Grafana metrics. |
| **Stage 1: Limited Beta (5%)** | **T+2h to T+24h** | Controlled public traffic | Ramp core flags to `500` bps (5%) and early-access allowlist; monitor error rates, RPC latency, relayer fee burn, and economic sinks hourly; hold 24h soak. |
| **Stage 2: Expanded Beta (25% -> 50%)** | **T+24h to T+72h** | Scale load & validate economy | Promote to `2_500` bps at T+24h and `5_000` bps at T+48h if all SLOs hold; review anti-cheat/bot detection queues and dynamic pricing stability. |
| **Stage 3: General Availability (100%)** | **T+72h to T+7d** | Full public launch | Promote general flags to `10_000` bps (100%); publish GA announcement; continue heightened on-call watch through T+7d; hold T+7d post-launch review. |

---

## 5. Go / No-Go Decision Criteria & Automatic Halt Triggers

### Go Criteria (All Required at T-24h)
1. **Unanimous sign-off** from Launch Commander, Smart Contract Lead, Security Lead, and SRE Lead.
2. **100% green CI** on the exact release commit (`build`, `lint`, `test`, `size-check`, `docs`, `security`).
3. **Zero Critical/High** open security vulnerabilities or unresolved rehearsal defects.
4. **Stellar Mainnet network health** nominal (no ongoing SDF protocol upgrade outage or Horizon/Soroban RPC degradation).

### Automatic Halt / Rollback Triggers (Immediate Action at Any Stage)
Any single condition below triggers an immediate **Halt** (freeze ramp + engage kill-switch or emergency pause):
- Contract transaction failure/revert rate exceeds **2.0%** over any 5-minute window.
- Any economic invariant violation: resource supply conservation mismatch, negative/decreasing sink counter, or unauthorized minting.
- Bridge lock/mint discrepancy or anomalous withdrawal volume exceeding circuit-breaker thresholds.
- Soroban RPC p99 latency exceeds **5,000 ms** for > 10 minutes or both primary & fallback RPCs fail health checks.
- Relayer XLM balance drops below critical floor or fee-bump rejection rate exceeds **5%**.
- Confirmed **Sev-1** security exploit or suspicious admin/multi-sig activity.

---

## 6. Monitoring, SLIs/SLOs & Alerting Strategy

| Subsystem | SLI Metric | Production SLO | Warning Alert | Critical Page |
| --- | --- | --- | --- | --- |
| **Smart Contract Tx Success** | `nebula_tx_success_ratio` | >= 99.5% | < 99.0% (5m) | < 98.0% (5m) |
| **Soroban RPC Latency (p99)** | `nebula_rpc_request_duration_seconds` | <= 2.0s | > 2.5s (5m) | > 5.0s (5m) |
| **API Gateway / Backend 5xx** | `http_requests_5xx_ratio` | < 0.1% | > 0.5% (5m) | > 1.0% (5m) |
| **WebSocket / Event Stream Lag** | `nebula_ledger_lag_seconds` | <= 10s | > 20s (3m) | > 60s (3m) |
| **Relayer XLM Reserve** | `nebula_relayer_xlm_balance` | >= 500 XLM | < 250 XLM | < 100 XLM |
| **Contract Emergency State** | `nebula_contract_paused` / `nebula_global_kill_switch` | `0` (normal) | Any flag killed | Global pause or kill-switch active |
| **Database Availability & Backup** | `pg_up` / `nebula_backup_age_hours` | 99.95% / <= 24h | Backup > 26h | DB down > 1m or backup > 36h |
| **WAF Blocked Attack Spike** | `waf_blocked_requests_per_min` | Baseline | > 500/min | > 2,000/min |

Alert rules are defined in `monitoring/prometheus/alert-rules.yml` and `monitoring/prometheus/mainnet-alerts.yml`, routed through `monitoring/alertmanager/alertmanager.yml`, and visualized in `monitoring/grafana/dashboards/`.

---

## 7. Tiered Rollback & Incident Response Procedures

Always select the **lowest-blast-radius tier** that immediately contains the issue, then follow `docs/runbooks/incident-response.md` and `docs/runbooks/rollback.md`:

| Tier | Target Time | Mechanism | When to Use | Reversibility |
| --- | --- | --- | --- | --- |
| **Tier 1: Feature-Flag Kill-Switch** | **< 60 sec** | `feature_flags::trigger_kill_switch` or `set_global_kill_switch(true)` | Defect isolated to a gated feature or experiment | Admin calls `restore_flag` / clears global switch |
| **Tier 2: Economic / Config Retune** | **< 5 min** | `set_pricing_config`, `set_repair_config`, `set_upgrade_economy`, `rate_limiter` | Mispriced curve, hot sink, or oracle anomaly | Reversible via admin parameter update |
| **Tier 3: Global Emergency Pause** | **< 5 min** | `emergency_controls::pause_contract` | Active exploit, state corruption, or funds at risk | 1-hour timelocked `schedule_unpause` + `execute_unpause` |
| **Tier 4: Contract Blue/Green Alias Flip** | **< 10 min** | `./scripts/rollback.sh mainnet --alias nebula-prod` | Contract logic regression on newly promoted deployment | Flip alias forward after patched deployment |
| **Tier 5: Full Off-Chain / DB Rollback** | **< 30 min** | Redeploy previous backend/frontend artifact + `scripts/restore.sh` / RDS PITR | Backend corruption, bad schema migration, or regional failure | Forward migration after root-cause fix |

> **Evidence Preservation Rule:** Before executing Tier 3–5 rollbacks, capture on-chain state snapshots (`get_upgrade_economy`, `get_repair_config`, `get_pricing_config`, sink totals, `.deploy-mainnet.log`, and Grafana/Loki log extracts) so post-mortem forensics are never lost.

---

## 8. Stakeholder & Community Communication Plan

### Communication Matrix

| Event | Channels | Cadence | Owner |
| --- | --- | --- | --- |
| **T-7d Launch Date Announcement** | Discord, X/Twitter, GitHub Discussions, Blog | Once | Comms Lead |
| **T-24h Go Decision & Contract SHA-256** | Status Page, Discord `#announcements`, GitHub Release | Once | Comms Lead + LC |
| **T-0 Launch Live (Stage 1 Beta)** | Status Page, Discord, X/Twitter | At Stage 1 & GA | Comms Lead |
| **Sev-1 Incident / Pause** | Status Page, Discord `@everyone`, X/Twitter | Within 15 min, then every 30 min | Comms Lead + Security Lead |
| **Sev-2 Degradation** | Status Page, Discord `#status` | Within 30 min, then every 60 min | Comms Lead |
| **Post-Incident / Post-Launch Report** | GitHub + Blog | Within 48h (Sev-1) / T+7d (Launch) | LC + Engineering |

### Ready-to-Use Templates

#### Template A — Launch Window Starting (T-1h)
> **Stellar Nebula Nomad Mainnet Launch Starting**
> We are beginning the phased Mainnet deployment of Stellar Nebula Nomad at `<HH:MM UTC>`. Verified WASM SHA-256: `<SHA256>`. Follow live stage-gate updates here and on our status page (`<STATUS_URL>`).

#### Template B — Mainnet Live (Stage 1 / GA)
> **Stellar Nebula Nomad is Live on Stellar Mainnet!**
> Official Mainnet Contract ID: `<CONTRACT_ID>` (verify on Stellar.expert: `https://stellar.expert/explorer/public/contract/<CONTRACT_ID>`).
> We are rolling out progressively via feature flags to ensure stability and security. Only interact with official links listed on `<OFFICIAL_DOMAIN>`.

#### Template C — Emergency Pause / Kill-Switch Advisory (Sev-1)
> **Security / Stability Advisory — Feature Temporarily Paused**
> At `<HH:MM UTC>`, we proactively engaged our `<feature kill-switch / emergency contract pause>` while investigating `<concise symptom>`.
> **User Funds Status:** `<Confirmed safe / Under active verification — do not speculate>`.
> Next update by `<HH:MM UTC>` (within 30 minutes).

#### Template D — Resolution & All-Clear
> **Resolved — Normal Operations Restored**
> The issue affecting `<component>` has been resolved and verified on Mainnet as of `<HH:MM UTC>`. Normal operations have resumed at `<rollout %>`. A full post-mortem with preventive actions will be published within 48 hours.

---

## 9. Post-Launch Operational Tasks

### Day 1 (T+0 to T+24h)
- Verify every automated cron/backup job executes cleanly (`scripts/backup.sh`, `scripts/verify-backup.sh`).
- Audit relayer XLM consumption rate and top up fee-bump reserves if projected runway < 14 days.
- Inspect every Sev-2/Sev-3 alert and tune false-positive thresholds without weakening Sev-1 coverage.
- Confirm `contract_exporter.py` metrics match direct Soroban RPC queries.

### Week 1 (T+1d to T+7d)
- Conduct daily 15-minute launch health standups reviewing transaction volume, economic sink/faucet ratios, anti-cheat review queue, and p99 latencies.
- Complete progressive rollout promotion (`5% -> 25% -> 50% -> 100%`) as SLOs hold.
- Publish the T+7d Mainnet Launch Retrospective summarizing metrics, incidents, and follow-up tickets.

### Day 30 (T+30d)
- Rotate operational API keys and verify multi-sig signer liveness check.
- Archive completed launch-only feature flags via `feature_flags::archive_flag` and schedule dead-code cleanup.
- Re-run disaster recovery drill (`scripts/test-disaster-recovery.sh`) against live production backup archives.
- Transition from launch war-room cadence to steady-state weekly operations review.

---

## 10. Launch Drill Verification Checklist

Complete and sign off every drill during **Phase 2 (T-4d to T-2d)** on Testnet before the T-24h Go/No-Go meeting:

| # | Drill Scenario | Verification Criterion | Target Time | Result | Sign-Off |
| --- | --- | --- | --- | --- | --- |
| 1 | **Reproducible Build & Preflight** | `scripts/mainnet-preflight.sh` exits `0`; WASM <= 64 KB; storage keys clean | <= 15 min | [ ] Pass | |
| 2 | **Blue/Green Deploy & Verify** | `scripts/deploy.sh testnet ... --bluegreen --with-verify` promotes alias only after smoke checks pass | <= 10 min | [ ] Pass | |
| 3 | **Feature-Flag Canary & Kill-Switch** | Ramp flag `1% -> 5%`, operator fires `trigger_kill_switch`, client immediately disables feature, admin restores | <= 60 sec shutoff | [ ] Pass | |
| 4 | **Emergency Pause & Timelocked Unpause** | Admin fires `pause_contract`, mutating call reverts with `ContractPaused`, `schedule_unpause` + delay + `execute_unpause` succeeds | <= 5 min pause | [ ] Pass | |
| 5 | **Alias Rollback** | `scripts/rollback.sh` switches alias to previous contract ID and verification checks pass | <= 10 min | [ ] Pass | |
| 6 | **DB Backup & Restore Verification** | `scripts/verify-backup.sh` restores snapshot into isolated instance and passes integrity queries | <= 30 min RTO | [ ] Pass | |
| 7 | **Alerting & Paging End-to-End** | Synthetic critical alert fires in Prometheus, routes via Alertmanager to `#nebula-critical` + on-call responder acknowledges | <= 5 min ack | [ ] Pass | |
| 8 | **RPC Failover** | Blocking primary RPC triggers automatic failover to secondary RPC with < 1% dropped requests | <= 30 sec | [ ] Pass | |

### Final Go / No-Go Sign-Off

| Role | Name | Decision (`GO` / `NO-GO`) | Date (UTC) | Signature / Commit SHA |
| --- | --- | --- | --- | --- |
| Launch Commander | | | | |
| Smart Contract Lead | | | | |
| Security Lead | | | | |
| SRE / Infrastructure Lead | | | | |
| Frontend & Services Lead | | | | |
| Communications Lead | | | | |
