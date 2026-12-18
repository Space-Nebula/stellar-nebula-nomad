import React from 'react';

export interface PerformanceMetricsData {
  rpcLatencyMs: {
    p50: number;
    p95: number;
    p99: number;
  };
  contractExecutionMs: {
    p50: number;
    p95: number;
    p99: number;
  };
  throughputTps: number;
  peakThroughputTps: number;
  cacheHitRatePct: number;
  indexerLagBlocks: number;
  cpuUtilizationPct: number;
  memoryUtilizationPct: number;
  endpointBreakdown: Array<{
    endpoint: string;
    avgMs: number;
    p95Ms: number;
    errorRatePct: number;
    rpm: number;
  }>;
}

export interface PerformanceMetricsPanelProps {
  data: PerformanceMetricsData;
  onDrillDown: () => void;
}

export const PerformanceMetricsPanel: React.FC<PerformanceMetricsPanelProps> = ({
  data,
  onDrillDown,
}) => {
  const latencyColor =
    data.rpcLatencyMs.p95 <= 120
      ? '#10B981'
      : data.rpcLatencyMs.p95 <= 250
        ? '#F59E0B'
        : '#EF4444';

  return (
    <div
      style={{
        backgroundColor: '#1E293B',
        borderRadius: '12px',
        padding: '20px',
        border: '1px solid #334155',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1.1rem' }}>
          Performance & Latency
        </h3>
        <button
          type="button"
          onClick={onDrillDown}
          style={{
            background: 'none',
            border: 'none',
            color: '#38BDF8',
            fontSize: '0.85rem',
            cursor: 'pointer',
            fontWeight: 500,
          }}
        >
          Endpoints ↗
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
        <div style={{ backgroundColor: '#0F172A', padding: '12px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.75rem' }}>RPC P95 Latency</div>
          <div style={{ color: latencyColor, fontSize: '1.25rem', fontWeight: 700 }}>
            {data.rpcLatencyMs.p95} ms
          </div>
        </div>
        <div style={{ backgroundColor: '#0F172A', padding: '12px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.75rem' }}>Throughput</div>
          <div style={{ color: '#38BDF8', fontSize: '1.25rem', fontWeight: 700 }}>
            {data.throughputTps} TPS
          </div>
        </div>
        <div style={{ backgroundColor: '#0F172A', padding: '12px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.75rem' }}>Cache Hit Rate</div>
          <div style={{ color: '#10B981', fontSize: '1.25rem', fontWeight: 700 }}>
            {data.cacheHitRatePct}%
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', fontSize: '0.8rem' }}>
        <div style={{ backgroundColor: '#0F172A', padding: '10px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', marginBottom: '4px' }}>RPC Latency Percentiles</div>
          <div style={{ color: '#F8FAFC', fontWeight: 600 }}>
            P50: {data.rpcLatencyMs.p50}ms · P95: {data.rpcLatencyMs.p95}ms · P99: {data.rpcLatencyMs.p99}ms
          </div>
        </div>
        <div style={{ backgroundColor: '#0F172A', padding: '10px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', marginBottom: '4px' }}>Contract Execution</div>
          <div style={{ color: '#F8FAFC', fontWeight: 600 }}>
            P50: {data.contractExecutionMs.p50}ms · P95: {data.contractExecutionMs.p95}ms · Lag: {data.indexerLagBlocks} blk
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#94A3B8' }}>
        <span>CPU: {data.cpuUtilizationPct}%</span>
        <span>Memory: {data.memoryUtilizationPct}%</span>
        <span>Peak TPS: {data.peakThroughputTps}</span>
      </div>
    </div>
  );
};
