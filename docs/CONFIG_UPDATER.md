# Runtime configuration updates (#736)

`src/config_updater.rs` implements timelocked, multi-signature configuration
changes without redeploying the contract. It is exposed through the `cfg_*`
entry points on `NebulaNomadContract`.

## Model

| Item | Meaning |
| --- | --- |
| `UpdaterConfig` | Admin, time lock (`delay_seconds`) and `min_approvals`. |
| `PendingConfig` | Proposed value, timestamps and current approval count. |
| `LiveConfig` | Active value plus the time and approval count that made it live. |
| `ConfigAudit` | Append-only record of every state transition. |

## Lifecycle

1. `cfg_initialize(admin, signers, delay_seconds, min_approvals)` — one-time
   setup. Rejects a zero approval count and a time lock over 30 days.
2. `cfg_set_allowed_param(admin, param, allowed)` — admin-managed allowlist.
   Adding the first entry enables validation; after that, unknown params are
   rejected with `ParamNotAllowed`. Legacy deployments remain open until the
   allowlist is enabled.
3. `cfg_propose(caller, param, value)` — caller must be the admin or a
   registered signer. Re-proposing clears prior approvals and starts a fresh
   time lock. All-zero payloads are rejected as `InvalidValue`.
4. `cfg_approve(signer, param)` — one approval per signer per proposal.
5. `cfg_apply(caller, param)` — admin or signer only; approvals are recounted
   from the current signer list (so a removed signer cannot leave a phantom
   approval), then the time lock is checked. The outgoing value is appended to
   a bounded history (20 entries).
6. `cfg_cancel(admin, param)` — cancels a pending proposal.
7. `cfg_rollback_value(admin, param)` — restores the previous live value. The
   current value is retained, so rollbacks can themselves be rolled back.

Batch proposals use `batch_update_config` (max five params) and follow the same
validation and approval rules.

## Validation and access control

- **Validation**: allowlist membership, non-zero value, bounded delay, non-zero
  approvals, bounded batch size and checked arithmetic
  (`saturating_add` for `apply_after`).
- **Access control**: only the admin manages signers, the allowlist and
  rollbacks; only registered signers approve; applying requires an
  authenticated admin/signer. Every mutation calls `require_auth`. Adding or
  removing a signer also clears that signer's pending approval flags.
- **Audit**: `append_audit` records actor, short action code, parameter and
  timestamp on-chain (100-record ring buffer) and each transition also emits
  a `("cfg", ...)` event. Query with `cfg_audit(limit)`.

## Read APIs

`cfg_get_value`, `cfg_history`, `cfg_allowed_params`, `cfg_get_value` and the
module-level `get_pending_update` / `get_updater_config` helpers.

## Error codes

`ConfigError` codes 1–9 are unchanged; new codes are `InvalidDelay` (10),
`InvalidApprovals` (11), `ParamNotAllowed` (12), `InvalidValue` (13) and
`NoPreviousValue` (14). See `docs/ERROR_CODES.md`.
