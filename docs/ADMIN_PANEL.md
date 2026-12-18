# Comprehensive Admin Panel

The Stellar Nebula Nomad Operations Admin Panel provides role-restricted administrative controls across user management, content moderation, runtime configuration, system operations, embedded analytics, and emergency circuit breakers with an immutable audit trail.

## Role-Based Access Control (RBAC) Matrix

| Role | Permissions |
| --- | --- |
| `super_admin` | All permissions including `rbac:manage` and forced emergency unpause override |
| `admin` | `users:*`, `moderation:*`, `config:*`, `system:control`, `analytics:read`, `emergency:*`, `audit:read` |
| `moderator` | `users:read`, `moderation:read`, `moderation:write`, `analytics:read`, `audit:read` |
| `analyst` | `analytics:read`, `config:read`, `audit:read` |
| `viewer` | `analytics:read`, `config:read` |

Unauthenticated requests to `/api/admin/*` receive `401 Unauthorized`; authenticated requests whose role lacks the endpoint's required permission receive `403 Forbidden`.

## Backend Architecture

- **Service**: `backend/analytics-api/src/admin-service.ts` (`AdminService`)
- **Controller / Router**: `backend/analytics-api/src/admin-routes.ts` mounted at `/api/admin`

### Endpoints

- `GET /api/admin/rbac/me` — Inspect active operator identity, role, and granted permissions.
- `GET /api/admin/analytics-overview` — Embedded KPI overview sourced live from `MetricsCollector`.
- `GET /api/admin/users` — List and filter users by status or search query.
- `PATCH /api/admin/users/:userId/status` — Suspend, ban, or restore accounts with mandatory audit reason.
- `PATCH /api/admin/users/:userId/role` — Update RBAC role assignments *(requires `rbac:manage` / `super_admin`)*.
- `POST /api/admin/users/:userId/reset-rate-limits` — Clear rate-limit strikes.
- `GET /api/admin/moderation/queue` — Inspect pending, approved, rejected, or escalated items.
- `POST /api/admin/moderation/queue/:itemId/review` — Resolve moderation queue items with audit notes.
- `GET /api/admin/config` — Retrieve active runtime configuration and full revision history.
- `PATCH /api/admin/config` — Validate and commit a new configuration revision (`1 <= maxBatchSize <= 1000`, positive TTL, bounded rate limits & reward multiplier BPS).
- `POST /api/admin/config/rollback` — Roll back to a previous configuration revision.
- `GET /api/admin/system` — View subsystem feature flags and health status.
- `POST /api/admin/system/feature-flags` — Enable or disable platform feature flags (`nebulaScans`, `marketplace`, `pvpCombat`, `guildWars`, `bridge`).
- `POST /api/admin/system/actions` — Trigger `flush_cache` or `run_health_check`.
- `GET /api/admin/emergency` — Inspect global pause state, unpause timelock, and per-subsystem circuit breakers (`trading`, `minting`, `bridge`, `staking`, `pvp`).
- `POST /api/admin/emergency/pause` — Trigger global emergency pause with mandatory incident reason.
- `POST /api/admin/emergency/schedule-unpause` — Schedule a delayed recovery window (default `3600` seconds, mirroring `src/emergency_controls.rs`).
- `POST /api/admin/emergency/unpause` — Resume operations once the delay elapses (or immediately with `super_admin` `force: true`).
- `POST /api/admin/emergency/circuit-breakers/:subsystem` — Set subsystem breaker to `open`, `half_open`, or `closed`.
- `GET /api/admin/audit-log` — Query the append-only audit trail by `category`, `severity`, `actorId`, or `limit`.

## Frontend Components

- `AdminPanel` (`frontend/src/views/AdminPanel.tsx`) — RBAC-gated operations dashboard hiding unauthorized sections and actions.
- `UserManagementPanel`, `ModerationQueuePanel`, `ConfigManagementPanel`, `SystemControlsPanel`, `EmergencyControlsPanel` (`frontend/src/components/admin/`).
- `EmergencyControlsPanel` enforces a two-step confirmation click before pausing the platform and logs every pause, unpause, and circuit-breaker transition into the Audit Trail.
