# Bug Bounty Vulnerability Submission Form

> **WARNING — DO NOT SUBMIT LIVE VULNERABILITIES AS PUBLIC GITHUB ISSUES.**  
> Copy this template and submit it privately through the [GitHub Private Security Advisory](https://github.com/Space-Nebula/stellar-nebula-nomad/security/advisories/new) portal.  
> Review the full program rules, scope, and reward tiers in [docs/BUG_BOUNTY.md](BUG_BOUNTY.md) before submitting.

---

## 1. Summary

- **Report Title:** `<Concise description of the vulnerability>`
- **Proposed Severity:** `[ ] Critical  [ ] High  [ ] Medium  [ ] Low  [ ] Informational`
- **Affected Category:** `[ ] Smart Contracts (Soroban)  [ ] Backend/Services  [ ] Frontend/Mobile  [ ] TypeScript SDK  [ ] Infrastructure/CI`
- **Affected Component / File Path(s):** `<e.g., src/staking.rs::unstake, backend/analytics-api/...>`
- **Commit Hash / Network Tested:** `<commit SHA and local/futurenet/testnet>`
- **Optional On-Chain Report ID / SHA-256 Fingerprint:** `<If registered via submit_bug_report_with_fingerprint>`

---

## 2. Vulnerability Description

Provide a clear technical explanation of the root cause, including exact functions, storage keys, authorization assumptions, or state transitions involved.

```text
<Technical root cause description>
```

---

## 3. Impact Assessment

Explain the realistic worst-case impact if exploited:
- **Who is affected?** (All players, liquidity/staking pools, DAO treasury, specific users, operators)
- **Attack prerequisites:** (Unauthenticated user, bonded partner, compromised oracle, specific ledger state)
- **Economic / operational impact:** (Estimated funds at risk, permanence of state corruption, repeatability)

---

## 4. Steps to Reproduce & Proof of Concept (PoC)

Provide deterministic, self-contained reproduction steps. For Soroban smart contract findings, a runnable Rust `#[test]` or `stellar contract invoke` sequence is strongly preferred.

### Reproduction Steps
1. `<Step 1>`
2. `<Step 2>`
3. `<Step 3>`

### Proof of Concept Code / Commands
```rust
// Paste minimal failing test or reproduction snippet here
```

### Observed Behavior vs. Expected Behavior
- **Observed:** `<What actually happened>`
- **Expected:** `<What should have happened according to spec>`

---

## 5. Suggested Remediation

Describe or paste a minimal diff showing how to fix the vulnerability without introducing regressions.

```rust
// Optional suggested fix
```

---

## 6. Researcher & Payout Details

- **Researcher Name / Handle:** `<GitHub handle or alias>`
- **Contact Email (optional):** `<For coordinated disclosure updates>`
- **Stellar Payout Address (`G...`):** `<Public key only — NEVER share a secret key>`
- **Preferred Settlement Asset:** `[ ] USDC (Stellar — trustline established)  [ ] XLM`
- **Hall of Fame Attribution:** `[ ] Yes, credit my handle after disclosure  [ ] No, keep me anonymous`

---

## 7. Pre-Submission Checklist

- [ ] I verified the affected asset is listed as **In Scope** in [docs/BUG_BOUNTY.md](BUG_BOUNTY.md).
- [ ] I verified this is not listed under **Known Limitations** in [docs/SECURITY.md](SECURITY.md) or [docs/AUDIT_PREP.md](AUDIT_PREP.md).
- [ ] I tested exclusively against local environments, Futurenet, or Testnet — not Mainnet.
- [ ] I have not publicly disclosed this vulnerability and agree to the 90-day coordinated disclosure embargo.
- [ ] I included a minimal reproduction or PoC demonstrating the vulnerability.
