import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AnalyticsDashboard } from '../views/AnalyticsDashboard';
import { AnalyticsExport } from '../components/analytics/AnalyticsExport';
import { EngagementMetricsPanel } from '../components/analytics/EngagementMetricsPanel';
import { PerformanceMetricsPanel } from '../components/analytics/PerformanceMetricsPanel';

jest.mock('../hooks/useWebSocket', () => ({
  useWebSocket: () => ({
    status: 'connected',
    isConnected: true,
    send: jest.fn(),
    subscribe: () => () => {},
    client: null,
  }),
}));

describe('Analytics Dashboard (#724)', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  test('blocks unauthorized roles cleanly', () => {
    render(<AnalyticsDashboard userRole="player" />);
    expect(screen.getByRole('alert')).toBeDefined();
    expect(screen.getByText('Restricted Access')).toBeDefined();
  });

  test('renders all analytics panels including engagement and performance', async () => {
    render(<AnalyticsDashboard userRole="admin" />);

    await waitFor(() => {
      expect(screen.getByText('System Analytics & Telemetry')).toBeDefined();
    });

    expect(screen.getByText('System Health')).toBeDefined();
    expect(screen.getByText('User Engagement & Retention')).toBeDefined();
    expect(screen.getByText('Economic Metrics & TVL')).toBeDefined();
    expect(screen.getByText('Engagement & Feature Adoption')).toBeDefined();
    expect(screen.getByText('Performance & Latency')).toBeDefined();
    expect(screen.getByText('Game Progression & Telemetry')).toBeDefined();
    expect(screen.getByText('Social, Guilds & Bonding')).toBeDefined();
  });

  test('opens performance endpoint drill-down modal', async () => {
    render(<AnalyticsDashboard userRole="analyst" />);

    await waitFor(() => {
      expect(screen.getByText('Endpoints ↗')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Endpoints ↗'));
    expect(screen.getByText('Endpoint Latency & Throughput Breakdown')).toBeDefined();
    expect(screen.getByText('soroban::scan_nebula')).toBeDefined();
  });

  test('AnalyticsExport triggers CSV and JSON exports for selected section', () => {
    const onCsv = jest.fn();
    const onJson = jest.fn();
    render(<AnalyticsExport onExportCsv={onCsv} onExportJson={onJson} />);

    fireEvent.change(screen.getByLabelText('Export section'), {
      target: { value: 'performance' },
    });
    fireEvent.click(screen.getByText('Export CSV'));
    expect(onCsv).toHaveBeenCalledWith('performance');

    fireEvent.click(screen.getByText('Export JSON'));
    expect(onJson).toHaveBeenCalledWith('performance');
  });

  test('EngagementMetricsPanel and PerformanceMetricsPanel display formatted stats', () => {
    const onDrill = jest.fn();
    render(
      <>
        <EngagementMetricsPanel
          data={{
            avgSessionDurationSec: 125,
            sessionsPerUser: 2.5,
            stickinessRatioPct: 15.2,
            tutorialCompletionRatePct: 80.1,
            activeQuestsCompleted24h: 420,
            featureAdoption: [{ feature: 'Nebula Scanner', activeUsers: 100, adoptionRatePct: 88 }],
            dailyEngagementTrend: [{ date: 'Day 1', activeSessions: 100, avgDurationSec: 125 }],
          }}
          onDrillDown={onDrill}
        />
        <PerformanceMetricsPanel
          data={{
            rpcLatencyMs: { p50: 40, p95: 95, p99: 180 },
            contractExecutionMs: { p50: 18, p95: 50, p99: 90 },
            throughputTps: 52.3,
            peakThroughputTps: 110.0,
            cacheHitRatePct: 95.1,
            indexerLagBlocks: 0,
            cpuUtilizationPct: 35.0,
            memoryUtilizationPct: 48.0,
            endpointBreakdown: [],
          }}
          onDrillDown={onDrill}
        />
      </>,
    );

    expect(screen.getByText('2m 5s')).toBeDefined();
    expect(screen.getByText('15.2%')).toBeDefined();
    expect(screen.getByText('95 ms')).toBeDefined();
    expect(screen.getByText('52.3 TPS')).toBeDefined();
  });
});
