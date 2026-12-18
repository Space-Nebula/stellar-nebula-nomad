# Stellar Nebula Nomad Bug Bounty Program

**Program Status:** Active (Mainnet Launch Program)  
**On-Chain Engine:** `src/bug_bounty_payout.rs`  
**Security Policy:** [docs/SECURITY.md](SECURITY.md)  
**Submission Form:** [docs/BUG_BOUNTY_SUBMISSION.md](BUG_BOUNTY_SUBMISSION.md)  
**Private Disclosure Channel:** [GitHub Private Security Advisory](https://github.com/Space-Nebula/stellar-nebula-nomad/security/advisories/new)

---

## 1. Program Overview

The Stellar Nebula Nomad Bug Bounty Program incentivizes independent security researchers to identify and responsibly disclose vulnerabilities across our Stellar Soroban smart contracts, backend services, frontend applications, TypeScript SDK, and deployment infrastructure prior to and following mainnet launch.

Our program combines transparent off-chain triage with on-chain payout accounting and governance controls implemented in `src/bug_bounty_payout.rs` (`init_bounty_engine`, `fund_bounty_pool`, `submit_bug_report_with_fingerprint`, `approve_and_pay_bounty`, `set_emergency_pause`).

---

## 2. Scope Definition

### 2.1 In-Scope Assets

| Category | Repository Paths / Targets | Primary Security Concerns |
|----------|----------------------------|---------------------------|
| **Smart Contracts (Soroban WASM)** | `src/lib.rs`, `src/*.rs`, `src/access_control/`, `src/bridge/`, `src/economics/`, `src/nft_marketplace/`, `src/resource_minter/`, `src/bug_bounty_payout.rs`, `src/randomness_oracle.rs`, `src/metadata_resolver.rs`, `src/reentrancy_guard.rs`, `src/emergency_controls.rs` | Fund theft or freezing, unauthorized minting/burning, privilege escalation, RBAC bypass, arithmetic overflow/underflow, storage key collisions, reentrancy, randomness manipulation, bridge replay/forgery, governance hijack |
| **Backend & Services** | `backend/analytics-api/`, `backend/websocket-server/`, `services/relayer/`, `services/streaming/`, `services/webhook/`, `services/notifications/` | Authentication/authorization bypass, injection vulnerabilities, relayer key exposure or replay, SSRF, remote code execution, data corruption |
| **Frontend & Mobile Clients** | `frontend/`, `mobile/` | Transaction signing spoofing, blind-signing exploits, XSS leading to key/session theft, CSRF on state-changing flows, malicious metadata rendering |
| **TypeScript SDK** | `sdk/` | Transaction construction bugs, serialization/XDR tampering, unsafe defaults leading to asset loss |
| **Infrastructure & CI/CD** | `infrastructure/`, `monitoring/`, `scripts/deploy.sh`, `scripts/rollback.sh`, `.github/workflows/` | Secret exposure, supply-chain compromise, unauthorized contract deployment/upgrade paths, WAF/IAM misconfigurations exposing production state |

### 2.2 Out-of-Scope Assets & Exclusions

The following are **not eligible** for monetary rewards:

- **Known & accepted risks** already documented in [docs/SECURITY.md](SECURITY.md) ("Known Limitations") and [docs/AUDIT_PREP.md](AUDIT_PREP.md) ("Known Issues and Accepted Risks"), including public readability of on-chain balances and validator visibility of legacy `scan_nebula` ledger seeds.
- **Test, example, and benchmark code**: `tests/`, `examples/`, `benches/`, `fuzz/`, and `docs/` unless they introduce an exploitable CI/CD supply-chain vulnerability.
- **Third-party dependencies & networks**: Bugs in upstream Stellar/Soroban protocol, Rust toolchain, npm/Cargo packages without a demonstrated exploit against Nebula Nomad deployments.
- **Denial-of-service & spam**: Volumetric DDoS against public RPCs, staging environments, or GitHub infrastructure; automated scanner output without a working proof-of-concept (PoC).
- **Social engineering & physical attacks**: Phishing, credential stuffing, or targeting contributors/maintainers personally.
- **Low-impact web hygiene**: Missing security headers without exploitability, self-XSS, clickjacking on non-sensitive views, or version disclosure.
- **Duplicate or already-patched issues**: Reports matching an existing submission fingerprint (`BountyError::DuplicateReport`) or already fixed on `main`.

---

## 3. Severity Classification & Reward Tiers

Rewards are calibrated to exploit impact and likelihood. Base on-chain protocol units are enforced by `src/bug_bounty_payout.rs` (`CRITICAL_REWARD`, `HIGH_REWARD`, `MEDIUM_REWARD`, `LOW_REWARD`), with mainnet USDC/XLM settlement ranges funded via the DAO security treasury.

| Severity | CVSS v3.1 Guide | On-Chain Engine Base (`bug_bounty_payout.rs`) | Mainnet Payout Range (USDC / XLM eq.) | Qualifying Impact Examples |
|----------|-----------------|-----------------------------------------------|---------------------------------------|----------------------------|
| **Critical** | 9.0 – 10.0 | `5,000` (`CRITICAL_REWARD`) | \$5,000 – \$50,000 | Direct theft or permanent freezing of user/treasury funds; unauthorized token or NFT minting; arbitrary contract upgrade or admin takeover; bridge proof forgery; critical relayer private-key compromise |
| **High** | 7.0 – 8.9 | `2,000` (`HIGH_REWARD`) | \$2,000 – \$10,000 | Theft of unclaimed yield or staking rewards; governance vote manipulation; oracle/randomness manipulation with economic gain; temporary freezing of user funds; bypassing rate limits or emergency pause; backend auth bypass exposing sensitive operations |
| **Medium** | 4.0 – 6.9 | `500` (`MEDIUM_REWARD`) | \$500 – \$2,000 | Smart contract griefing or state corruption without direct fund loss; metadata cache poisoning or DoS; improper validation allowing malformed on-chain state; stored XSS in frontend; SDK encoding errors causing failed transactions |
| **Low** | 0.1 – 3.9 | `100` (`LOW_REWARD`) | \$100 – \$500 | Minor logic bugs with negligible economic impact; gas-inefficiency DoS vectors on non-critical paths; event emission inaccuracies affecting indexers; informational hardening with demonstrated edge-case failure |
| **Informational** | 0.0 | Hall of Fame | Recognition only | Best-practice improvements, documentation clarifications, or non-exploitable code quality suggestions |

### Reward Multipliers & Adjustments

- **Proof-of-Concept Quality:** Reports accompanied by a runnable Soroban Rust test (`cargo test`) or reproducible script receive priority triage and top-of-band consideration.
- **Remediation Patch:** Including a minimal, verified fix may qualify for an additional bonus at the security council's discretion.
- **DAO Escalation for Catastrophic Findings:** For Critical vulnerabilities protecting substantial mainnet TVL, the Security Council may submit a governance proposal to award up to the \$50,000 cap from the DAO Security Reserve.

---

## 4. Submission Process & Rules

### 4.1 How to Submit

1. **NEVER open a public GitHub issue or pull request** for an undisclosed security vulnerability.
2. Prepare your report using the structured form in [docs/BUG_BOUNTY_SUBMISSION.md](BUG_BOUNTY_SUBMISSION.md).
3. Submit privately via **[GitHub Private Security Advisories](https://github.com/Space-Nebula/stellar-nebula-nomad/security/advisories/new)**.
4. *(Optional — On-Chain Timestamping)* To establish verifiable first-to-report priority on-chain without leaking details, compute `SHA-256(canonical_report_summary)` and register the `BytesN<32>` fingerprint via `submit_bug_report_with_fingerprint` in `src/bug_bounty_payout.rs`. Identical fingerprints are deterministically rejected with `BountyError::DuplicateReport`.

### 4.2 Required Information

Every submission must contain:
- **Title & Severity Estimate** (`critical`, `high`, `medium`, or `low`)
- **Affected Component** (exact file path, contract function, or endpoint)
- **Impact Statement** (who is affected, worst-case economic or operational damage)
- **Step-by-Step Reproduction / PoC** (deterministic Soroban test case, CLI command sequence, or script)
- **Suggested Remediation** (recommended fix or mitigation)
- **Payout Details** (Stellar `G...` public address for USDC/XLM settlement, plus Hall-of-Fame attribution preference)

### 4.3 Rules of Engagement & Safe Harbor

Researchers acting in good faith are authorized to test against **local environments, Futurenet, or Testnet only**:
- **Do not** exploit vulnerabilities on Stellar Mainnet beyond minimal non-destructive verification.
- **Do not** access, modify, or exfiltrate other users' data or funds.
- **Do not** publicly disclose any vulnerability prior to coordinated release or expiration of the **90-day disclosure embargo** (`DISCLOSURE_EMBARGO_SECONDS = 7,776,000` seconds).
- Space Nebula commits not to pursue legal action against researchers who follow this policy in good faith.

---

## 5. Triage, Review & SLA Process

Every report moves through a tracked lifecycle aligned with `ReviewStatus` in `src/bug_bounty_payout.rs`:

```
Submitted ──► Triage & Reproduction ──┬──► Duplicate (closed, first reporter credited)
                                      ├──► Rejected (out-of-scope / not reproducible)
                                      └──► Accepted ──► Fix & Verification ──► Paid ──► Coordinated Disclosure
```

### Service Level Agreements (SLAs)

| Stage | Critical | High | Medium | Low |
|-------|----------|------|--------|-----|
| **Initial Acknowledgement** | ≤ 24 hours | ≤ 24 hours | ≤ 48 hours | ≤ 48 hours |
| **Triage & Severity Confirmation** | ≤ 24 hours | ≤ 2 business days | ≤ 3 business days | ≤ 5 business days |
| **Status Updates** | Daily | Every 3 days | Weekly | Weekly |
| **Target Patch & Deployment** | ≤ 7 days | ≤ 14 days | ≤ 30 days | ≤ 45 days |
| **Payout Authorization** | ≤ 5 business days post-fix | ≤ 5 business days post-fix | ≤ 5 business days post-fix | ≤ 7 business days post-fix |

### Appeals & Escalation

If a researcher disagrees with a severity classification or rejection decision:
1. Reply directly inside the Private Security Advisory with additional technical evidence or impact analysis.
2. A secondary reviewer from the Security Council will perform an independent review within 5 business days.
3. For unresolved disputes on accepted findings, maintainers may enable community-voted arbitration (`set_community_voted_mode` in `src/bug_bounty_payout.rs`) after redacting exploit details post-patch.

---

## 6. Payout & Payment Mechanism

### 6.1 Funding & Escrow Architecture

- **Treasury Allocation:** The bounty pool is funded through DAO-approved treasury allocations (`fund_bounty_pool`) held in a dedicated Stellar multisig escrow account.
- **Supported Assets:** Payouts are settled on Stellar in **USDC** (primary) or **XLM** (at 24-hour VWAP at payout execution time), or protocol reward balances tracked on-chain.

### 6.2 On-Chain Approval & Timelock Controls (`src/bug_bounty_payout.rs`)

1. **Initialization:** `init_bounty_engine` configures the admin, authorized reviewer/approver addresses, `approval_threshold` (M-of-N multisig quorum), `high_value_threshold`, and `timelock_seconds`.
2. **Multi-Approver Consensus:** Each Security Council reviewer calls `approve_and_pay_bounty(env, approver, report_id, amount)` (or `approve_and_pay_bounty_burst` for up to 10 batched payouts). Duplicate approvals from the same reviewer fail with `BountyError::DuplicateApproval`.
3. **High-Value Timelock:** Payouts meeting or exceeding `high_value_threshold` automatically engage a timelock (`BountyError::TimelockActive`) for `timelock_seconds`, giving governance and monitoring systems a verification window before release.
4. **Settlement & Event Audit:** Once threshold and timelock conditions pass, the contract debits the bounty pool, credits the reporter's balance, transitions `ReviewStatus::Paid`, and emits `("bounty", "paid")` with `(report_id, reporter, amount)`.
5. **Emergency Circuit Breaker:** If abnormal payout activity is detected, the admin multisig can invoke `set_emergency_pause(env, admin, true)` to halt all payouts (`BountyError::EmergencyPaused`) immediately.

### 6.3 Payout Verification Requirements

- Researchers provide a verified Stellar `G...` address (with USDC trustline established if receiving USDC).
- Payouts are subject to applicable sanctions screening; researchers must not be located in restricted jurisdictions.

---

## 7. Program Launch Checklist

Complete every item before publicly announcing mainnet bug bounty availability:

- [ ] **Smart Contract Deployment:** Deploy and verify `bug_bounty_payout` engine on Stellar Mainnet (`init_bounty_engine` with >= 3-of-5 Security Council approvers and >= 48-hour timelock for high-value payouts).
- [ ] **Treasury Funding:** Execute DAO governance proposal to fund the bounty multisig escrow and call `fund_bounty_pool` to cover at least 2× Critical reward capacity.
- [ ] **Testnet Dry Run:** Execute end-to-end testnet rehearsal: `submit_bug_report_with_fingerprint` → duplicate check → multi-approver `approve_and_pay_bounty` → timelock wait → payout event verification → `set_emergency_pause` drill.
- [ ] **Private Advisory Configuration:** Confirm GitHub Private Vulnerability Reporting is enabled on `Space-Nebula/stellar-nebula-nomad` and alert notifications route to the Security Council on-call rotation.
- [ ] **Triage Rotation & Runbook:** Assign primary and backup security triagers with coverage for 24-hour Critical SLA and link to [docs/runbooks/incident-response.md](runbooks/incident-response.md).
- [ ] **External Platform Listing (Optional):** Mirror scope and reward tiers on external bounty platforms (e.g. Immunefi / HackerOne) with synchronized deduplication rules.
- [ ] **Public Launch Communications:** Publish launch announcement and verify links in [README.md](../README.md), [docs/SECURITY.md](SECURITY.md), and [docs/BUG_BOUNTY_SUBMISSION.md](BUG_BOUNTY_SUBMISSION.md).

---

## 8. Community Disclosure, Hall of Fame & Promotion Guidelines

### 8.1 Responsible Disclosure & Post-Mortems

- Every submitted report carries an automatic **90-day disclosure embargo** (`public_disclosure_ready(env, report_id)` checks `timestamp >= disclosure_at`).
- Maintainers may mutually agree to earlier public disclosure once a patch is deployed to mainnet and users have had sufficient time to upgrade/migrate.
- For Critical and High findings, the team publishes a sanitized post-mortem and GitHub Security Advisory (with CVE identifier where applicable) crediting the researcher.

### 8.2 Security Hall of Fame

Researchers with accepted vulnerabilities who opt in are permanently recognized in the **Stellar Nebula Nomad Security Hall of Fame** (published in repository release notes and community security advisories) with their chosen handle, finding severity, and disclosure date.

### 8.3 Community Promotion Guidelines

When launching or updating the program:
1. Announce the program scope, reward tiers, and private advisory URL across Stellar ecosystem channels (GitHub Discussions, Stellar Developer Discord, Stellar Community Forum, and project release announcements).
2. Share quarterly transparency reports summarizing reports received, median triage time, total payouts distributed, and hardened subsystems (without exposing unpatched details).
3. Invite Stellar/Soroban auditors and community developers to review new major releases during pre-mainnet testnet windows with temporary boosted reward tiers when approved by DAO governance.
