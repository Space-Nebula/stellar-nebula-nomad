# Mainnet Deployment Infrastructure & Operations Runbook

> **Issue #721** — Production infrastructure architecture, Terraform provisioning workflow, CDN/TLS/WAF hardening, database backup & recovery, RPC failover, and monitoring operations for Stellar Nebula Nomad on Stellar Mainnet.

---

## 1. Production Architecture Topology

```
                        [ Players / Wallets ]
                                  │
                     TLS 1.3 + CloudFront WAF
                                  ▼
         ┌───────────────────────────────────────────────┐
         │ CloudFront CDN (HTTP/2+3, Security Headers)   │
         │ Origin: Encrypted S3 Frontend Assets (OAC)    │
         └───────────────────────┬───────────────────────┘
                                 │
          ┌──────────────────────┴───────────────────────┐
          ▼                                              ▼
 [ AWS API Gateway + WAFv2 ]                   [ WebSocket / Streaming ]
   (Rate limit + Managed Rules)                (backend/websocket-server,
          │                                     services/streaming)
          ▼                                              │
 [ Backend Services & Relayer ] ◄────────────────────────┘
   (analytics-api, relayer, notifications, webhook)
          │                                 │
          ▼                                 ▼
 [ Multi-AZ PostgreSQL RDS + Redis ]   [ Primary + Fallback Stellar Mainnet ]
   (Encrypted, 30d backups, PITR)        (Soroban RPC & Horizon Mainnet)
          │
          ▼
 [ Cross-Region S3 Backups + Prometheus / Alertmanager / Grafana ]
```

### Infrastructure File Map

| Component | Path | Purpose |
| --- | --- | --- |
| **Prod Terraform Root** | `infrastructure/environments/prod/main.tf` | Wires Multi-AZ RDS, Redis, Secrets Manager, CloudFront CDN, and Monitoring EC2 |
| **Prod Variables Template** | `infrastructure/environments/prod/terraform.tfvars.example` | Safe parameter template (no real credentials) |
| **Database Module** | `infrastructure/modules/database/main.tf` | Multi-AZ PostgreSQL 16 (`gp3`, encrypted, deletion protection, 30d retention) + Redis 7 |
| **CDN & TLS Module** | `infrastructure/modules/cdn/main.tf` | S3 OAC + AES256 encryption + CloudFront + HSTS/CSP/X-Frame headers + ACM TLS 1.2+/1.3 |
| **WAF Hardening** | `infrastructure/waf.tf` | IP rate limiting + AWS Managed Rules (IP Reputation, Common, Known Bad Inputs, SQLi) |
| **Backup Archive** | `infrastructure/backup/s3.tf`, `infrastructure/backup/retention.yaml` | Versioned, KMS-encrypted S3 backup bucket & retention lifecycle |
| **Pre-Flight Gate** | `scripts/mainnet-preflight.sh` | Automated build, lint, storage-key, test, <= 64 KB WASM, monitoring & RPC gate |
| **Hardened Deployer** | `scripts/deploy.sh` | Enforces `CONFIRM_MAINNET=YES`, deploys optimized WASM, checks <= 64 KB, blue/green alias |
| **Mainnet Env Template** | `deployment/mainnet.env.example` | Canonical Stellar Public Network endpoints and operational thresholds |
| **Mainnet Alerts & Dashboard** | `monitoring/prometheus/mainnet-alerts.yml`, `monitoring/grafana/dashboards/mainnet-operations.json` | Mainnet SLO alerts (< 2% error rate, heartbeat, backup RPO) and live launch dashboard |

---

## 2. Provisioning Production Infrastructure (Terraform)

### Initial Setup & Plan

```bash
cd infrastructure/environments/prod
cp terraform.tfvars.example terraform.tfvars
# Populate VPC/subnet/ACM values in terraform.tfvars (never commit it).
# Export secrets via environment variables or AWS Secrets Manager:
export TF_VAR_db_password="$(aws secretsmanager get-secret-value --secret-id nebula/prod/db-password --query SecretString --output text)"

terraform init -backend-config=../../backend-prod.hcl
terraform validate
terraform plan -var-file=terraform.tfvars -out=prod.tfplan
```

### Apply & Drift Verification

1. Peer-review `prod.tfplan` — verify zero unexpected replacements on `aws_db_instance.analytics` or `aws_s3_bucket.assets`.
2. Apply during an approved change window:
   ```bash
   terraform apply prod.tfplan
   ```
3. Verify outputs (`cdn_url`, `postgres_endpoint`, `redis_endpoint`) and store in `deployment/mainnet.env` (secrets in AWS Secrets Manager only).

---

## 3. Smart Contract Deployment & Verification

### Step 1: Run Mandatory Pre-Flight Gate

```bash
./scripts/mainnet-preflight.sh
```

This script blocks deployment if any check fails:
- Dirty git working tree
- `cargo fmt --all -- --check` or `cargo clippy --all-targets --all-features --locked -- -D warnings`
- `python3 scripts/check_storage_keys.py --strict`
- `cargo test --all --locked`
- Optimized WASM > 65,536 bytes
- `python3 monitoring/validate-monitoring.py`
- Unhealthy Mainnet Soroban RPC or mismatched Horizon network passphrase

### Step 2: Deploy Optimized WASM (Blue/Green)

```bash
CONFIRM_MAINNET=YES ./scripts/deploy.sh mainnet mainnet-deployer \
  --bluegreen \
  --prod-alias nebula-prod
```

- `scripts/deploy.sh` refuses `mainnet` unless `CONFIRM_MAINNET=YES` is exported.
- Always deploys `stellar_nebula_nomad.optimized.wasm` after verifying size `<= 65,536` bytes.
- Records timestamp, contract ID, SHA-256 hash, and identity in `.deploy-mainnet.log` and `deployment/artifacts/mainnet/`.

### Step 3: Post-Deploy Verification & Rollback

```bash
./scripts/verify.sh mainnet "$(cat deployment/artifacts/mainnet/latest-id.txt)" mainnet-deployer
# Instant alias rollback if needed:
./scripts/rollback.sh mainnet --alias nebula-prod
```

---

## 4. Security Hardening Verification

| Control | Implementation | Verification Command / Check |
| --- | --- | --- |
| **TLS 1.2+/1.3 & HSTS** | CloudFront `TLSv1.2_2021` + `Strict-Transport-Security` (2y preload) | `curl -sI https://app.nebula-nomad.io \| grep -iE 'strict-transport\|x-frame\|x-content-type'` |
| **WAF & DDoS Protection** | `infrastructure/waf.tf` rate-limit + 4 AWS Managed Rule Groups | Verify CloudWatch WAF metrics (`RateLimitRule`, `CommonRules`, `SQLiRules`) |
| **Database Isolation** | Private subnets only, `publicly_accessible = false`, VPC CIDR SG, `storage_encrypted = true` | `aws rds describe-db-instances --db-instance-identifier nebula-nomad-analytics-prod` |
| **Secrets Management** | AWS Secrets Manager (`infrastructure/modules/secrets/`) | Confirm zero hardcoded keys via `.gitleaks.toml` scan |
| **Contract Auth & Pausing** | 3-of-5 hardware multi-sig + operator kill-switches (`feature_flags`, `emergency_controls`) | Verify `get_admin` / `emergency_controls` admin list on-chain |

---

## 5. Automated Backups, Replication & Disaster Recovery

- **RDS Automated Snapshots**: 30-day retention (`backup_window = 03:00-04:00 UTC`), Multi-AZ synchronous standby, and `deletion_protection = true`.
- **PostgreSQL Logical Backups**: Scheduled via `.github/workflows/backup.yml` and `scripts/backup/backup-postgres.sh` into KMS-encrypted, versioned S3 (`infrastructure/backup/s3.tf`).
- **Automated Verification**: Run `./scripts/verify-backup.sh` weekly and `./scripts/test-disaster-recovery.sh` monthly (monitored by `MonthlyDrillDue` and `MainnetBackupRpoBreach`).
- **Recovery Targets**: RPO <= 15 minutes (RDS PITR) / 24 hours (logical archive), RTO <= 30 minutes.

---

## 6. Monitoring & Alert Operations

### Validate & Start Monitoring Stack

```bash
python3 monitoring/validate-monitoring.py
docker compose -f monitoring/docker-compose.yml up -d
```

### Active Rule Files (`monitoring/prometheus/prometheus.yml`)
1. `alert-rules.yml` — Core contract, Horizon, gas, cache, and host alerts.
2. `mainnet-alerts.yml` — Strict Mainnet launch SLO alerts (`MainnetContractSloBurnRate > 2%`, `MainnetContractStaleHeartbeat > 3m`, `MainnetSorobanTxFailureBurst`, `MainnetHorizonLatencyDegraded`, `MainnetExporterTargetDown`, `MainnetBackupRpoBreach`, `MainnetDiskHeadroomCritical`).
3. `../backup-monitoring.yml` — Backup execution, duration, storage, recovery, and DR drill cadence alerts.

### Primary / Fallback RPC Failover
All services (`services/relayer`, `backend/websocket-server`, `monitoring/exporters/contract_exporter.py`) should configure both `SOROBAN_RPC_URL` and `SOROBAN_RPC_FALLBACK_URL` (plus `HORIZON_URL` / `HORIZON_FALLBACK_URL`) from `deployment/mainnet.env.example`. When `MainnetHorizonLatencyDegraded` or `MainnetContractStaleHeartbeat` fires, verify upstream Stellar status (`https://status.stellar.org`) and flip traffic to the secondary RPC provider if primary latency exceeds 2.5s p99 for > 5 minutes.
