# Final Pre-Mainnet Security Audit Report

> **Issue #720** — Comprehensive internal security audit of Stellar Nebula Nomad smart contracts (`src/`), off-chain backend & services (`backend/`, `services/`), frontend client (`frontend/`), and production infrastructure (`infrastructure/`, `monitoring/`, `scripts/`) prior to Stellar Public Network (Mainnet) launch.

---

## 1. Executive Summary

A full-stack pre-mainnet security review was executed across the Soroban Rust contract crate, Node/TypeScript backend APIs and services, React frontend library, and AWS Terraform / Prometheus monitoring infrastructure.

### Findings Summary

| Severity | Total Found | Remediated in This Audit | Open Pre-Mainnet Action Items |
| --- | :---: | :---: | :---: |
| **Critical** | 2 | 1 (`AUD-01`) | 1 (`AUD-02` — storage key collision migration) |
| **High** | 3 | 2 (`AUD-03`, `AUD-04`) | 1 (`AUD-05` — unwired `bridge/validator.rs`) |
| **Medium** | 2 | 2 (`AUD-06`, `AUD-07`) | 0 |
| **Low / Informational** | 2 | 1 (`AUD-08`) | 1 (`AUD-09` — duplicate backup alert names) |

**Launch Readiness Verdict:** **CONDITIONAL GO** — All Critical/High issues in live off-chain services (`AUD-01`, `AUD-03`, `AUD-04`, `AUD-06`, `AUD-08`) and crate compilation (`AUD-07`) have been remediated directly. Before Mainnet T-0 deployment, `AUD-02` (renaming bare `Admin`/`Config` storage keys in 6 contract modules so `scripts/check_storage_keys.py --strict` passes) MUST be completed and verified in CI, and `src/bridge/validator.rs` (`AUD-05`) MUST NOT be wired into `src/bridge/mod.rs` until its initialization/threshold fixes land.

---

## 2. Audit Scope

| Domain | Inspected Files & Subsystems |
| --- | --- |
| **Smart Contracts (`src/`)** | `src/lib.rs`, `src/emergency_controls.rs`, `src/reentrancy_guard.rs`, `src/config.rs`, `src/config_updater.rs`, `src/feature_flags.rs`, `src/bridge/mod.rs`, `src/bridge/stellar_ethereum.rs`, `src/bridge/validator.rs`, `src/bot_detection.rs`, `src/referral_system.rs`, `src/theme_customizer.rs`, `src/error_standard.rs`, crate-wide `unsafe` & storage-key namespace scan (`src/**/*.rs`) |
| **Backend APIs (`backend/`)** | `backend/analytics-api/src/auth.ts`, `backend/analytics-api/src/routes.ts`, `backend/analytics-api/tests/analytics-api.test.ts`, `backend/websocket-server/src/websocket-server.ts` |
| **Off-Chain Services (`services/`)** | `services/webhook/src/webhook-manager.ts`, `services/relayer/src/validation.ts` |
| **Frontend (`frontend/`)** | Recursive scan of `frontend/src/**/*.{ts,tsx}` for DOM XSS sinks (`dangerouslySetInnerHTML`, `innerHTML`, `eval`, `Function`), `frontend/src/utils/featureFlags.ts`, `frontend/src/contexts/FeatureFlagContext.tsx`, `frontend/src/components/FeatureFlagDashboard.tsx` |
| **Infrastructure & Ops** | `infrastructure/environments/prod/main.tf`, `infrastructure/modules/database/main.tf`, `infrastructure/modules/cdn/main.tf`, `infrastructure/waf.tf`, `scripts/deploy.sh`, `scripts/mainnet-preflight.sh`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `monitoring/prometheus/*.yml`, `monitoring/validate-monitoring.py` |

---

## 3. Threat Model & Trust Boundaries

1. **On-Chain Soroban State & Custody (`StellarNebulaNomad`)**
   - *Assets at risk:* Locked bridge custody tokens (`bridge/stellar_ethereum.rs`), player resource balances (`resource_minter`), escrow/DEX offers (`trading`, `escrow_trader`, `dex_integration`), staking vaults (`staking`, `treasure_vault`), and administrative privileges (`access_control`, `emergency_controls`, `feature_flags`, `config_updater`).
   - *Threat actors:* Malicious player accounts, custom Soroban account contracts attempting inbound `__check_auth` reentrancy, compromised single operator key, oracle/relayer compromise.
2. **Off-Chain Administrative & Integration Surfaces (`backend/`, `services/`)**
   - *Assets at risk:* Analytics admin telemetry, AWS instance metadata credentials (IMDS via SSRF), relayer XLM fee-bump wallet, WebSocket server availability.
   - *Threat actors:* Unauthenticated internet attackers, malicious webhook registrants, abusive WebSocket flooders.
3. **Edge, CDN & Database Infrastructure (`infrastructure/`)**
   - *Assets at risk:* Frontend bundle integrity, TLS transport security, PostgreSQL analytics data, S3 backup archives.
   - *Threat actors:* DDoS/botnets, credential stuffers, supply-chain tampering.

---

## 4. Detailed Security Findings & Remediations

### `AUD-01` [CRITICAL] — Analytics API Hardcoded Backdoor Token & Production Secret Fallback
- **Status:** **Remediated**
- **Location:** `backend/analytics-api/src/auth.ts`
- **Description:** `requireAdminRole` unconditionally accepted a hardcoded `'Bearer admin-test-token'` bypass in all environments, defaulted `ADMIN_SECRET_KEY` to `'stellar-admin-secret-2026'` even when `NODE_ENV=production`, and compared secrets with non-constant-time `===`. Any unauthenticated internet caller could bypass admin authentication on every `/api/analytics/*` endpoint.
- **Remediation Implemented:**
  - Removed `'Bearer admin-test-token'` completely.
  - Enforced fail-closed behavior (`503 Service Unavailable`) in `NODE_ENV === 'production'` when `ADMIN_SECRET_KEY` is unset.
  - Replaced string equality with `crypto.timingSafeEqual` (length-checked UTF-8 buffers).
  - Added regression test in `backend/analytics-api/tests/analytics-api.test.ts` confirming `'Bearer admin-test-token'` returns `403`.

---

### `AUD-02` [CRITICAL] — Bare Generic Storage Key Collisions Across Contract Modules
- **Status:** **Open Pre-Mainnet Blocker (Requires Coordinated Storage Migration PR)**
- **Locations:** `src/anti_cheat.rs` (`Admin`, `Config`), `src/bot_detection.rs` (`Admin`), `src/daily_rewards.rs` (`Admin`), `src/referral_system.rs` (`Admin`), `src/ship_repair.rs` (`Admin`, `Config`), `src/ship_upgrade.rs` (`Admin`, `Config`)
- **Description:** All Soroban modules compiled into the crate share a single contract storage namespace where `#[contracttype]` unit enum variants serialize strictly by variant name (`Vec[Symbol("Admin")]`, `Vec[Symbol("Config")]`), ignoring the enclosing Rust module and enum name (see `docs/STORAGE_KEY_CONVENTIONS.md`). Six modules merged after Issue #609 declare bare `Admin` and/or `Config` variants, meaning initializing one module silently overwrites the admin address or config struct of another module in the same contract instance and fails `python3 scripts/check_storage_keys.py --strict`.
- **Required Pre-Mainnet Action:** Prefix every colliding variant with its module prefix (`AntiCheatAdmin`/`AntiCheatConfig`, `BotAdmin`, `DailyRewardAdmin`, `ReferralAdmin`, `ShipRepairAdmin`/`ShipRepairConfig`, `ShipUpgradeAdmin`/`ShipUpgradeConfig`) and update any integration tests referencing those enum variants so `scripts/check_storage_keys.py --strict` passes with exit code `0`.

---

### `AUD-03` [HIGH] — Server-Side Request Forgery (SSRF) & Redirect Bypass in Webhook Service
- **Status:** **Remediated**
- **Location:** `services/webhook/src/webhook-manager.ts`
- **Description:** `registerWebhook` and `updateWebhook` accepted arbitrary URLs without protocol, hostname, or IP validation, and `deliverWebhook` invoked `axios.post` with default redirect following enabled. An attacker registering `http://169.254.169.254/latest/meta-data/` or a public URL redirecting to internal VPC services could exfiltrate AWS IAM credentials or probe internal databases/Redis.
- **Remediation Implemented:**
  - Added `validateWebhookUrl(rawUrl)` called on both `registerWebhook` and `updateWebhook` (when `url` is updated).
  - Enforced `https:` in production (blocking non-HTTP(S) schemes and embedded URL credentials) and blocked `localhost`, `::1`, `0.0.0.0`, `127.0.0.0/8`, `169.254.0.0/16` (cloud metadata), RFC1918 ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), IPv6 link-local/ULA (`fe80:`, `fc00::/7`), and `.local`/`.internal` suffixes.
  - Set `maxRedirects: 0` on outbound `axios.post` calls to prevent 30x redirect-based SSRF bypasses.

---

### `AUD-04` [HIGH] — HTTP Response Header Injection in Analytics CSV Export
- **Status:** **Remediated**
- **Location:** `backend/analytics-api/src/routes.ts`
- **Description:** `/export-csv` interpolated `req.query.section` directly into `Content-Disposition: attachment; filename=analytics_${section}.csv` without allowlisting or sanitization, enabling header/parameter injection and filename spoofing.
- **Remediation Implemented:**
  - Restricted `section` to an explicit `ALLOWED_CSV_SECTIONS` set (`overview`, `economic`, `user`, `game`, `social`, `system`) with quoted filename formatting and safe fallback to `overview`.
  - Added regression test in `backend/analytics-api/tests/analytics-api.test.ts`.

---

### `AUD-05` [HIGH] — Unwired Bridge Validator Module Accepts Zero Threshold & Stores Empty Validator Set
- **Status:** **Documented Blocker Before Activating `src/bridge/validator.rs`**
- **Location:** `src/bridge/validator.rs` (currently not exported in `src/bridge/mod.rs`)
- **Description:** Code inspection of `src/bridge/validator.rs` identified three severe defects if the module were wired into production:
  1. `initialize_validators` does not reject `required_confirmations == 0`.
  2. `initialize_validators` instantiates an empty `validator_infos = Vec::new(env)` and never populates it with the supplied `validators` list, leaving the active validator set empty.
  3. `remove_validator` only blocks removal when `active_count <= 1` rather than `active_count <= required_confirmations`, allowing admin removal to permanently deadlock confirmation quorum.
- **Required Action:** Keep `validator.rs` excluded from `src/bridge/mod.rs` for Mainnet v1 (which relies on the audited single/multi-sig admin custody model in `src/bridge/stellar_ethereum.rs`), and fix all three invariants with full contract unit tests before enabling threshold validator signing.

---

### `AUD-06` [MEDIUM] — Unbounded WebSocket Frame Payload Size (Memory Exhaustion DoS)
- **Status:** **Remediated**
- **Location:** `backend/websocket-server/src/websocket-server.ts`
- **Description:** `GameWebSocketServer` constructed `WebSocketServer` without a `maxPayload` cap (defaulting to 100 MiB per message in `ws`), allowing an unauthenticated client to trigger severe memory pressure with oversized JSON frames.
- **Remediation Implemented:** Configured `maxPayload: 64 * 1024` (64 KiB) on `WebSocketServer`, which safely accommodates all legitimate subscription/control messages while bounding per-frame allocation.

---

### `AUD-07` [MEDIUM] — Duplicate Module Declaration & `SECURITY.md` Unsafe-Code Attribute Drift
- **Status:** **Remediated**
- **Locations:** `src/lib.rs`, `docs/SECURITY.md`
- **Description:**
  1. A prior merge in `src/lib.rs` left both `mod referral_system;` and `pub mod referral_system;`, causing a duplicate module compilation failure (`E0428`).
  2. `docs/SECURITY.md` claimed `#![forbid(unsafe_code)]` was present in `src/lib.rs`, whereas `src/lib.rs` did not declare that attribute (although a recursive scan of `src/**/*.rs` confirmed **zero** `unsafe` blocks exist in the crate).
- **Remediation Implemented:**
  - Removed the duplicate `mod referral_system;` declaration in `src/lib.rs`.
  - Updated `docs/SECURITY.md` to accurately reflect the audited zero-`unsafe` verification and reference this final audit report.

---

### `AUD-08` [LOW] — Prototype Property Traversal in Webhook Event Filter Evaluation
- **Status:** **Remediated**
- **Location:** `services/webhook/src/webhook-manager.ts`
- **Description:** `getNestedValue` traversed dot-delimited filter paths without rejecting `__proto__`, `constructor`, or `prototype` or checking own properties.
- **Remediation Implemented:** Blocked forbidden prototype segments (`FORBIDDEN_PATH_SEGMENTS`) and enforced `Object.prototype.hasOwnProperty.call` at each path hop.

---

### `AUD-09` [LOW] — Duplicate Backup Alert Names Across Prometheus Rule Files
- **Status:** **Open Operational Hygiene Item**
- **Locations:** `monitoring/prometheus/alert-rules.yml`, `monitoring/backup-monitoring.yml`
- **Description:** `BackupFailed` and `NoRecentBackup` are defined in both `alert-rules.yml` and `backup-monitoring.yml`, which triggers a failure in `monitoring/validate-monitoring.py` (which enforces that backup alerts live exclusively in `backup-monitoring.yml`).
- **Recommended Action:** Remove the duplicate `BackupFailed` and `NoRecentBackup` blocks from `monitoring/prometheus/alert-rules.yml` before running `scripts/mainnet-preflight.sh` in production.

---

## 5. Smart Contract Security Verification Matrix

| Security Control | Inspected Modules | Verdict | Notes |
| --- | --- | :---: | --- |
| **Access Control & `require_auth`** | `emergency_controls.rs`, `feature_flags.rs`, `config_updater.rs`, `bridge/stellar_ethereum.rs`, `access_control/` | **PASS** | Mutating admin/user paths verify caller auth and role membership; `feature_flags` separates emergency shutoff (operator/admin) from restore (admin-only). |
| **Reentrancy Protection** | `reentrancy_guard.rs` | **PASS** | Contract-wide instance storage mutex (`GuardReentrancyLock`) with automatic rollback on panic and explicit release on error; attack suite in `tests/security/reentrancy_attack_tests.rs`. |
| **Arithmetic & Overflow Safety** | `Cargo.toml`, `safe_math.rs`, `feature_flags.rs`, `bridge/stellar_ethereum.rs` | **PASS** | Release profile enforces `overflow-checks = true` and `panic = "abort"`; basis-point math uses checked/saturating arithmetic with non-zero divisor `10_000`. |
| **Zero `unsafe` Rust Code** | Recursive scan of `src/**/*.rs` | **PASS** | Zero occurrences of `unsafe` across all Rust contract source files. |
| **Storage Key Namespace Isolation** | `scripts/check_storage_keys.py`, `src/**/*.rs` | **ACTION REQUIRED (`AUD-02`)** | `feature_flags.rs` (`Ff*`) and `bridge/stellar_ethereum.rs` are clean; 6 legacy modules still carry bare `Admin`/`Config` keys. |
| **WASM Size & DoS Bounds** | `.wasm-sizes.json`, `src/feature_flags.rs`, `src/bridge/stellar_ethereum.rs` | **PASS** | Current optimized WASM is `58,420` bytes (under `65,536`-byte Soroban limit); bounded loops (`MAX_VARIANTS = 8`, `MAX_FLAGS = 128`, `MAX_OPERATORS = 16`, `MAX_PENDING_REQUESTS = 100`). |
| **Frontend DOM XSS Hygiene** | Recursive scan of `frontend/src/**/*.{ts,tsx}` | **PASS** | Zero `dangerouslySetInnerHTML`, `eval`, or `new Function` sinks; only `container.innerHTML = ''` cleanup in `NebulaRenderer.tsx`. |
| **Infrastructure Hardening** | `infrastructure/environments/prod/`, `waf.tf`, `modules/cdn/`, `modules/database/` | **PASS** | Multi-AZ encrypted RDS with deletion protection & 30d retention, S3 AES256 + OAC, CloudFront security headers & TLS 1.2+/1.3, WAF rate limiting + 4 AWS Managed Rule Groups. |

---

## 6. Residual Risk Register

| Risk ID | Risk Description | Likelihood | Impact | Mitigation & Monitoring |
| --- | --- | :---: | :---: | --- |
| **RES-01** | **Ledger-seeded RNG predictability** in `scan_nebula` | Medium | Low | By design (`docs/adr/003-rng-algorithm-selection.md`); no direct financial arbitrage; high-value mechanics use `randomness_oracle.rs`. |
| **RES-02** | **Single-relayer bridge trust** during initial mainnet phase | Low | High | Mitigated by hardware multi-sig admin on `bridge/stellar_ethereum.rs`, `MAX_BRIDGE_AMOUNT` caps, 5% initial feature-flag rollout (`ethereum_bridge`), and instant kill-switch (`trigger_kill_switch`). |
| **RES-03** | **DNS rebinding against webhook URLs** despite static IP/host validation | Low | Medium | `validateWebhookUrl` blocks literal private/IMDS hosts and `maxRedirects: 0` blocks redirects; additionally deploy `services/webhook` in an egress-filtered subnet blocking RFC1918/IMDS at the VPC Security Group / NAT layer. |
| **RES-04** | **Soroban RPC / Horizon single-provider outage** | Medium | Medium | Dual primary + fallback RPC/Horizon URLs (`deployment/mainnet.env.example`) monitored by `MainnetHorizonLatencyDegraded` and `MainnetContractStaleHeartbeat`. |

---

## 7. Final Pre-Mainnet Security Sign-Off Checklist

- [x] Remediate Analytics API auth backdoor & enforce constant-time comparison (`AUD-01`)
- [x] Remediate Analytics CSV `Content-Disposition` header injection (`AUD-04`)
- [x] Remediate Webhook SSRF, redirect bypass, and prototype traversal (`AUD-03`, `AUD-08`)
- [x] Enforce WebSocket `maxPayload` DoS bound (`AUD-06`)
- [x] Fix duplicate `mod referral_system;` in `src/lib.rs` and update `docs/SECURITY.md` (`AUD-07`)
- [x] Harden production Terraform (Multi-AZ RDS, backups, WAF managed rules, CDN security headers) and `scripts/deploy.sh` (`CONFIRM_MAINNET=YES` + 64 KB check)
- [ ] Complete storage-key prefix migration for the 6 modules in `AUD-02` and confirm `python3 scripts/check_storage_keys.py --strict` passes in CI
- [ ] Remove duplicate `BackupFailed`/`NoRecentBackup` blocks from `monitoring/prometheus/alert-rules.yml` (`AUD-09`) and confirm `python3 monitoring/validate-monitoring.py` passes
- [ ] Verify 3-of-5 hardware multi-sig initialization on Mainnet and run `./scripts/mainnet-preflight.sh` before T-0
