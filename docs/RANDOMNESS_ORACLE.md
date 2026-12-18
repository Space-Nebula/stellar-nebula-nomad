# Randomness Oracle System

**Module:** `src/randomness_oracle.rs`  
**Contract Facade:** `src/lib.rs` (`NebulaNomadContract`)  
**Integration Tests:** `tests/infra/test_randomness_oracle.rs`  
**Related ADR:** [docs/adr/003-rng-algorithm-selection.md](adr/003-rng-algorithm-selection.md)

---

## 1. Overview

The Randomness Oracle supplies manipulation-resistant, auditable randomness for gameplay systems (`loot_system`, `treasure_vault`, `nebula_gen`, encounters, and reward rolls) on Stellar Soroban.

It provides two complementary tiers:
1. **Multi-Source Commit-Reveal Oracle Rounds** (high-assurance gameplay outcomes) — Independent registered oracle contributors commit salted SHA-256 hashes before revealing secrets, which are mixed with ledger state and the rolling entropy pool once quorum is reached.
2. **Hybrid Ledger & Entropy Pool Seed (`request_random_seed`)** (low-latency procedural generation) — Combines ledger sequence, timestamp, network ID, and the 10-entry rolling entropy pool with multi-layer zero-seed fallback (`verify_and_fallback`).

---

## 2. Commit-Reveal Protocol Lifecycle

```
init_randomness_oracle(admin, contributors, quorum, commit_window, reveal_window)
        │
        ▼
start_entropy_round(requester, purpose) ──► RoundStatus::Committing
        │
        ▼ (timestamp <= commit_deadline)
commit_entropy(contributor, round_id, SHA-256("rng_commit_v1" || round_id || addr || secret || salt))
        │
        ▼ (timestamp > commit_deadline OR all contributors committed; timestamp <= reveal_deadline)
reveal_entropy(contributor, round_id, secret, salt) ──► RoundStatus::Revealing
        │
        ├── reveal_count >= quorum ──► finalize_entropy_round(round_id)
        │       • Mixes sorted reveals + round_id + purpose + ledger + EntropyPool via SHA-256
        │       • Updates EntropyPool & PreviousHash
        │       • Persists immutable RandomnessAuditEntry & emits ("rng", "final")
        │       • RoundStatus::Finalized
        │
        └── timestamp > reveal_deadline && reveal_count < quorum
                • Marks RoundStatus::Expired, emits ("rng", "expired")
                • Returns OracleError::QuorumNotMet
```

### Anti-Manipulation Properties
- **Commitment Binding:** Every reveal is verified against `compute_commitment(env, round_id, contributor, secret, salt)` (domain-separated SHA-256). Any tampered secret or salt fails with `OracleError::CommitmentMismatch`.
- **Last-Revealer Mitigation:** Final seeds mix all contributor secrets in deterministic contributor-list order together with ledger sequence, timestamp, network ID, and the rolling entropy pool.
- **Window & Quorum Enforcement:** Late commits and late/early reveals fail with `OracleError::WindowClosed`; under-quorum rounds expire cleanly without producing biased output.
- **Replay Protection:** `consume_randomness_nonce(env, seed, domain, nonce)` persists a SHA-256 nonce marker under `OracleKey::RngUsedNonce` and rejects reuse with `OracleError::ReplayDetected`.

---

## 3. Verifiable Fairness & Unbiased Range Derivation

Naive `hash % upper_bound` introduces modulo bias whenever $2^{64}$ is not divisible by `upper_bound`. `derive_unbiased_u64` eliminates modulo bias using SHA-256 counter-mode rejection sampling:

$$\text{threshold} = 2^{64} \bmod n = (\text{u64::MAX} - n + 1) \bmod n$$

Any 64-bit sample $v \ge \text{threshold}$ lies in a domain of exact size $2^{64} - (2^{64} \bmod n)$, an exact multiple of $n$, guaranteeing mathematically uniform outputs across $[0, n)$.

### Game Mechanics Helpers
- `derive_unbiased_u64(env, seed, salt, upper_bound)` — Uniform draw in `[0, upper_bound)`.
- `derive_range(env, seed, salt, min, max_inclusive)` — Uniform integer in `[min, max_inclusive]`.
- `roll_bps(env, seed, salt, chance_bps)` — Exact basis-point probability roll (`0..=10_000`).
- `select_weighted_index(env, seed, salt, weights)` — Unbiased weighted selection for loot tables, rarity tiers, and anomaly tables.

---

## 4. Audit Trail & Public Verification

Every finalized round persists a `RandomnessAuditEntry` (`audit_id`, `round_id`, `purpose`, `seed`, `contributor_count`, `ledger_sequence`, `timestamp`) retrievable via:
- `get_audit_entry(env, audit_id)` / `get_randomness_audit_entry`
- `get_audit_count(env)` / `get_randomness_audit_count`
- `verify_round_fairness(env, round_id)` — Re-verifies quorum, non-zero seed, and every contributor commitment-reveal binding on-chain.

---

## 5. Error Reference (`OracleError`)

| Code | Variant | Kind | Description |
|------|---------|------|-------------|
| 1 | `SeedInvalid` | Validation | Seed or secret is all zeros |
| 2 | `FallbackDepleted` | ResourceLimit | Fallback unavailable or rejection sampling exhausted |
| 3 | `NotInitialized` | NotFound | Multi-source oracle not initialized |
| 4 | `AlreadyInitialized` | Conflict | Oracle already initialized |
| 5 | `Unauthorized` | Authorization | Caller is not admin or registered contributor |
| 6 | `InvalidConfig` | Validation | Invalid quorum, contributor set, or window bounds |
| 7 | `TooManyContributors` | ResourceLimit | Exceeds `MAX_ORACLE_CONTRIBUTORS` (16) |
| 8 | `ContributorNotFound` | NotFound | Contributor not in oracle set |
| 9 | `RoundNotFound` | NotFound | Unknown `round_id` |
| 10 | `InvalidRoundState` | Conflict | Round not in expected lifecycle state |
| 11 | `WindowClosed` | Validation | Outside commit or reveal timestamp window |
| 12 | `DuplicateSubmission` | Conflict | Duplicate contributor, commitment, or reveal |
| 13 | `CommitmentMismatch` | Validation | Reveal does not match committed SHA-256 hash |
| 14 | `QuorumNotMet` | Validation | Insufficient reveals to finalize round |
| 15 | `InvalidRange` | Validation | Invalid range bounds, BPS > 10,000, or zero weights |
| 16 | `ReplayDetected` | Conflict | `(seed, domain, nonce)` already consumed |

---

## 6. Integration Example

```rust
// 1. Obtain a replay-protected seed for a loot box or treasure vault draw
let draw_seed = client.consume_randomness_nonce(&round_seed, &symbol_short!("loot"), &box_id);

// 2. Roll an unbiased rarity tier using basis-point weights
let mut weights = Vec::new(&env);
weights.push_back(6_000u32); // Common (60%)
weights.push_back(3_000u32); // Rare (30%)
weights.push_back(1_000u32); // Legendary (10%)
let tier_index = client.select_weighted_random(&draw_seed, &1u64, &weights);

// 3. Roll an unbiased bonus crit chance (12.50%)
let crit = client.roll_random_bps(&draw_seed, &2u64, &1_250u32);
```
