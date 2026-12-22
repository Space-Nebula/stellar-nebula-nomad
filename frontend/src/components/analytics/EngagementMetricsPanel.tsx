import React from 'react';

export interface EngagementMetricsData {
  avgSessionDurationSec: number;
  sessionsPerUser: number;
  stickinessRatioPct: number;
  tutorialCompletionRatePct: number;
  activeQuestsCompleted24h: number;
  featureAdoption: Array<{
    feature: string;
    activeUsers: number;
    adoptionRatePct: number;
  }>;
  dailyEngagementTrend: Array<{
    date: string;
    activeSessions: number;
    avgDurationSec: number;
  }>;
}

export interface EngagementMetricsPanelProps {
  data: EngagementMetricsData;
  onDrillDown: () => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}m ${secs}s`;
}

export const EngagementMetricsPanel: React.FC<EngagementMetricsPanelProps> = ({
  data,
  onDrillDown,
}) => {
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
          Engagement & Feature Adoption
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
          Trends ↗
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
        <div style={{ backgroundColor: '#0F172A', padding: '12px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.75rem' }}>Avg Session Duration</div>
          <div style={{ color: '#38BDF8', fontSize: '1.25rem', fontWeight: 700 }}>
            {formatDuration(data.avgSessionDurationSec)}
          </div>
        </div>
        <div style={{ backgroundColor: '#0F172A', padding: '12px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.75rem' }}>DAU / MAU Stickiness</div>
          <div style={{ color: '#10B981', fontSize: '1.25rem', fontWeight: 700 }}>
            {data.stickinessRatioPct}%
          </div>
        </div>
        <div style={{ backgroundColor: '#0F172A', padding: '12px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.75rem' }}>Tutorial Completion</div>
          <div style={{ color: '#A855F7', fontSize: '1.25rem', fontWeight: 700 }}>
            {data.tutorialCompletionRatePct}%
          </div>
        </div>
        <div style={{ backgroundColor: '#0F172A', padding: '12px', borderRadius: '8px' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.75rem' }}>Sessions / User</div>
          <div style={{ color: '#F59E0B', fontSize: '1.25rem', fontWeight: 700 }}>
            {data.sessionsPerUser.toFixed(2)}
          </div>
        </div>
      </div>

      <div>
        <div style={{ color: '#94A3B8', fontSize: '0.8rem', marginBottom: '8px', fontWeight: 500 }}>
          Feature Adoption Rates
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {data.featureAdoption.map((item) => (
            <div
              key={item.feature}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.75rem' }}
            >
              <span style={{ width: '125px', color: '#CBD5E1', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {item.feature}
              </span>
              <div
                style={{
                  flex: 1,
                  backgroundColor: '#0F172A',
                  height: '8px',
                  borderRadius: '4px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.max(0, item.adoptionRatePct))}%`,
                    height: '100%',
                    backgroundColor: '#10B981',
                  }}
                />
              </div>
              <span style={{ width: '42px', textAlign: 'right', color: '#94A3B8' }}>
                {item.adoptionRatePct}%
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
