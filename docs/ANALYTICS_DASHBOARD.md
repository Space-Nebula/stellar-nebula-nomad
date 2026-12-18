# Comprehensive Analytics Dashboard

Stellar Nebula Nomad provides a real-time analytics and telemetry system spanning on-chain metrics (`src/analytics.rs`), an Express aggregation API (`backend/analytics-api`), Prometheus/Grafana dashboards (`monitoring/`), and a responsive React dashboard (`frontend/src/views/AnalyticsDashboard.tsx`).

## Metric Categories

| Category | Key Metrics | Endpoint |
| --- | --- | --- |
| **System Health** | Contract status, uptime, transaction success rate, error breakdown, Soroban gas usage trends, storage usage | `GET /api/analytics/system-health` |
| **User Metrics** | DAU, MAU, D1/D7/D14/D30 retention cohorts, player segmentation (casual/regular/whale), conversion funnels | `GET /api/analytics/user-metrics` |
| **Economic Metrics** | Resource minting vs. burning (sources & sinks), 24h trading volume, liquidity depth, TVL, price history | `GET /api/analytics/economic-metrics` |
| **Engagement Metrics** | Average session duration, sessions per user, DAU/MAU stickiness ratio, tutorial completion rate, feature adoption | `GET /api/analytics/engagement-metrics` |
| **Performance Metrics** | RPC & contract P50/P95/P99 latency, throughput TPS, cache hit rate, indexer lag, CPU/memory utilization, per-endpoint breakdown | `GET /api/analytics/performance-metrics` |
| **Game Telemetry** | Registered ships, nebula scans, upgrades completed, player level distribution | `GET /api/analytics/game-metrics` |
| **Social & Guilds** | Active guilds, bonding activity score, leaderboard competitors, territories controlled | `GET /api/analytics/social-metrics` |

## API Endpoints

All endpoints under `/api/analytics` require administrator authentication via either `x-admin-key: <secret>` or `Authorization: Bearer <secret>`.

- `GET /api/analytics/overview?timeframe=today|week|month|year|custom&startDate=...&endDate=...` — Full aggregated snapshot across all 7 metric domains.
- `GET /api/analytics/system-health` — System health and gas trends.
- `GET /api/analytics/user-metrics` — User growth, cohorts, segmentation, and conversion funnels.
- `GET /api/analytics/economic-metrics` — Token and resource economy telemetry.
- `GET /api/analytics/engagement-metrics` — Session duration, stickiness, and feature adoption.
- `GET /api/analytics/performance-metrics` — Latency percentiles, TPS, and endpoint breakdown.
- `GET /api/analytics/game-metrics` — Core gameplay progression counters.
- `GET /api/analytics/social-metrics` — Guild and social activity metrics.
- `POST /api/analytics/events` — Ingest live telemetry events (`scan`, `trade`, `ship_mint`, `upgrade`, `session`, `error`, `tutorial_complete`).
- `GET /api/analytics/export-csv?section=<section>&timeframe=<tf>` — Download RFC-4180 escaped CSV report.
- `GET /api/analytics/export-json?section=<section>&timeframe=<tf>` — Download structured JSON report.

Allowed export sections: `overview`, `system`, `users`, `economic`, `game`, `social`, `engagement`, `performance`. Unknown section names fall back safely to `overview`.

## Frontend Usage

```tsx
import { AnalyticsDashboard } from '@stellar-nebula/frontend-components';

export function OperationsPage() {
  return (
    <AnalyticsDashboard
      userRole="admin"
      apiBaseUrl="/api/analytics"
      adminApiKey={process.env.REACT_APP_ADMIN_KEY}
    />
  );
}
```

### Access Control & Resilience

- **RBAC**: Only `admin`, `super_admin`, and `analyst` roles can mount the dashboard; other roles see a `Restricted Access` alert without initiating API or WebSocket connections.
- **Real-Time Updates**: Subscribes to WebSocket events (`trade`, `scan`, `upgrade`) to update KPI counters live.
- **Offline Fallback**: Gracefully falls back to cached snapshot metrics when the analytics API is unreachable.
- **Drill-Down Inspection**: Every metric card opens a modal with tabular detail views (error taxonomy, retention matrix, resource sources/sinks, daily engagement trend, endpoint latency table).

## Monitoring Stack Integration

The analytics API complements the infrastructure monitoring configuration under `monitoring/`:

- Prometheus scrape & alert rules: `monitoring/prometheus/`
- Soroban contract exporter: `monitoring/exporters/contract_exporter.py`
- Grafana dashboards: `monitoring/grafana/dashboards/`

## Running Tests

```bash
cd backend/analytics-api && npm test
cd frontend && npm test
```
