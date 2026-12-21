# Feature Flags & Safe Rollout Guide

> **Issue #723** — On-chain and client-side feature flag architecture for gradual percentage rollouts, A/B experimentation, targeted releases, and instant emergency kill-switches across Stellar Nebula Nomad.

---

## 1. Architecture Overview

The feature flag system spans two synchronized layers so both smart-contract operations and frontend UI experiences obey identical rollout and safety rules:

| Layer | Location | Responsibility |
| --- | --- | --- |
| **On-chain module** | `src/feature_flags.rs` | Authoritative Soroban storage, admin/operator RBAC, deterministic SHA-256 hash bucketing (`0..10_000` bps), A/B variant selection, allowlist/denylist overrides, schedule windows, emergency kill-switches, and immutable audit entries + Soroban events. |
| **Frontend Evaluation SDK** | `frontend/src/utils/featureFlags.ts` | Zero-dependency TypeScript evaluator mirroring on-chain precedence, deterministic bucketing, variant validation, remote JSON polling with timeout, and `localStorage` fallback caching. |
| **React Provider & Gates** | `frontend/src/contexts/FeatureFlagContext.tsx` | `FeatureFlagProvider`, `useFeatureFlag`, `useFeatureEnabled`, `useFeatureVariant`, `<FeatureGate>`, and QA local overrides. |
| **Admin Dashboard** | `frontend/src/components/FeatureFlagDashboard.tsx` | Rollout percentage sliders/presets, per-flag and global kill-switches, allowlist/denylist management, live address evaluator, and audit trail viewer. |

---

## 2. Deterministic Evaluation Precedence

Both `src/feature_flags.rs::evaluate_flag` and `frontend/src/utils/featureFlags.ts::evaluateFeatureFlag` enforce the exact same strict priority order:

1. **Global Kill-Switch (`GlobalKillSwitch`)** — When active, every flag immediately evaluates to `enabled = false` regardless of allowlists or rollout percentage.
2. **Flag Existence (`FlagNotFound`)** — Unknown flags fail closed (`enabled = false`, `variant = "off"`).
3. **Flag Lifecycle Status (`FlagKilled`, `FlagDisabled`, `FlagArchived`)** — Only `Active` flags proceed to targeting and rollout evaluation.
4. **Explicit Denylist (`Denylisted`)** — Always overrides the allowlist and rollout bucket (used to exclude compromised or flagged addresses).
5. **Explicit Allowlist (`Allowlisted`)** — Enables the flag for QA testers, internal validators, and early-access cohorts even at `0`–`1` bps rollout.
6. **Scheduled Window (`OutsideSchedule`)** — If `start_time > 0` and `now < start_time`, or `end_time > 0` and `now >= end_time`, the flag evaluates disabled.
7. **Deterministic Hash Bucketing (`RolloutIncluded` / `RolloutExcluded`)** — Computes `bucket_bps` in `0..10_000` from `(domain="rol1", flag_key, salt, subject_address)`. Enabled when `bucket_bps < rollout_bps`.

### Independent A/B Variant Bucketing

When a flag configures weighted `variants` (weights must be positive integers summing to `10_000` bps, up to `MAX_VARIANTS = 8`), variant assignment hashes `(domain="var1", flag_key, salt, subject_address)`. Using a separate domain tag guarantees that even a 1% or 5% canary rollout splits uniformly across all experiment arms instead of starving higher-index variants.

---

## 3. Role Separation & Security Controls

| Action | Primary Admin | Emergency Operator | Any Other Address |
| --- | :---: | :---: | :---: |
| `initialize`, `transfer_admin`, `add_operator`, `remove_operator` | Allowed | Denied | Denied |
| `create_flag`, `update_flag`, `archive_flag` | Allowed | Denied | Denied |
| `set_rollout_bps` / `set_rollout_percent` (non-killed flags) | Allowed | Allowed | Denied |
| `set_allowlist` / `set_denylist` | Allowed | Allowed | Denied |
| `trigger_kill_switch` (single flag) | Allowed | Allowed | Denied |
| `set_global_kill_switch(..., true)` (engage) | Allowed | Allowed | Denied |
| `restore_flag` (re-enable a killed flag) | Allowed | **Denied** | Denied |
| `set_global_kill_switch(..., false)` (clear) | Allowed | **Denied** | Denied |

**Design rationale:** On-call operators can shut down a misbehaving feature in seconds without waiting for multi-sig quorum, while re-enabling a killed feature requires the primary admin (multi-sig in mainnet production) after root-cause verification.

Every state transition increments `flag.version`, writes an immutable `FlagAuditEntry` (`FfAuditEntry(id)`), and publishes a Soroban event on topic `("fflag", action)`.

---

## 4. Safe Gradual Rollout Playbook

Follow this standard ramp schedule for every mainnet feature release:

| Stage | Target Audience | `rollout_bps` | Minimum Soak | Promotion Gate |
| --- | --- | --- | --- | --- |
| **Stage 0 — Internal QA** | Allowlisted team addresses | `1` bps (0.01%) + allowlist | 24 hours | Zero contract reverts, expected event telemetry |
| **Stage 1 — Canary** | 1% of players | `100` bps | 12 hours | Error rate < 0.5%, p99 latency within baseline, zero unexpected alerts |
| **Stage 2 — Early Access** | 5% of players | `500` bps | 24 hours | Economic invariants stable, gas cost within budget |
| **Stage 3 — Broad Beta** | 25% of players | `2_500` bps | 24 hours | Support ticket volume normal, zero security anomalies |
| **Stage 4 — Half Fleet** | 50% of players | `5_000` bps | 24 hours | A/B KPIs meet target (if experiment) |
| **Stage 5 — General Availability** | 100% of players | `10_000` bps | 7 days | Ready for code cleanup and `archive_flag` |

To re-randomize cohorts for a fresh A/B test without changing the flag key, increment `salt` via `update_flag`.

---

## 5. Emergency Kill-Switch Procedure

### Single-Feature Shutoff (Target: < 60 seconds)

1. Identify the offending flag key (e.g. `bridge`, `new_ui`).
2. Trigger `feature_flags::trigger_kill_switch(env, operator, key)` (or click **Kill Switch** in `FeatureFlagDashboard`).
3. Verify `evaluate_flag` returns `enabled = false` with `reason = FlagKilled` and confirm Soroban event `("fflag", "kill")` in monitoring.
4. Open an incident following `docs/runbooks/incident-response.md`.
5. Only after remediation is verified on testnet, have the primary mainnet multi-sig admin call `restore_flag(env, admin, key, 100)` to resume at a 1% canary.

### Global Emergency Shutoff

If a systemic issue affects multiple newly rolled-out features simultaneously:
1. Call `feature_flags::set_global_kill_switch(env, operator, true)`.
2. Verify `is_global_kill_switch_active(env) == true` and all gated surfaces fail closed.
3. Coordinate with `emergency_controls::pause_contract` if core contract state writes must also halt.
4. Clear with `set_global_kill_switch(env, admin, false)` only after post-incident sign-off.

---

## 6. Frontend Usage Examples

### Wrapping the App

```tsx
import { FeatureFlagProvider, DEFAULT_FEATURE_FLAGS } from '@stellar-nebula/frontend-components';

export function App({ walletAddress }: { walletAddress: string }) {
  return (
    <FeatureFlagProvider
      subject={walletAddress}
      initialSnapshot={DEFAULT_FEATURE_FLAGS}
      remoteEndpoint="/api/feature-flags"
      pollIntervalMs={30_000}
    >
      <MainRouter />
    </FeatureFlagProvider>
  );
}
```

### Gating UI Components & A/B Variants

```tsx
import { FeatureGate, useFeatureVariant } from '@stellar-nebula/frontend-components';

export function BridgeSection() {
  const rendererVariant = useFeatureVariant('nebula_renderer_v2');

  return (
    <>
      <FeatureGate flag="ethereum_bridge" fallback={<p>Bridge rollout in progress.</p>}>
        <BridgePanel />
      </FeatureGate>
      {rendererVariant === 'shader_v2' ? <NebulaV2 /> : <NebulaClassic />}
    </>
  );
}
```

---

## 7. Flag Hygiene & Lifecycle

- **Naming:** Use concise `snake_case` symbols (`<= 9` chars for `symbol_short!` on-chain; descriptive keys in frontend snapshots).
- **Expiration:** Every temporary release flag should set `end_time` or carry a target cleanup date within 30 days of reaching 100% GA.
- **Retirement:** Once a feature is permanently baked in or abandoned, call `archive_flag(env, admin, key)` to freeze its configuration and remove dead code branches in the next release.
- **Storage safety:** All storage keys in `FeatureFlagKey` are `Ff`-prefixed (`FfAdmin`, `FfOperators`, `FfGlobalKillSwitch`, `FfFlag`, `FfFlagIndex`, `FfAllowlist`, `FfDenylist`, `FfAuditCounter`, `FfAuditEntry`) to guarantee zero collisions under `scripts/check_storage_keys.py --strict`.
