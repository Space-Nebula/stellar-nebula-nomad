import React from 'react';
import {
  FIRST_ACTIONS,
  FirstActionId,
  countSetBits,
  getNextFirstAction,
  isFeatureFlagUnlocked,
} from '../../utils/onboarding';

export interface FirstActionsChecklistProps {
  firstActionsMask: number;
  disclosureMask: number;
  onCompleteAction: (actionId: FirstActionId) => void;
}

export const FirstActionsChecklist: React.FC<FirstActionsChecklistProps> = ({
  firstActionsMask,
  disclosureMask,
  onCompleteAction,
}) => {
  const completedCount = countSetBits(firstActionsMask);
  const nextAction = getNextFirstAction(firstActionsMask);

  return (
    <section
      aria-label="First Actions Guidance"
      style={{
        backgroundColor: '#1E293B',
        border: '1px solid #334155',
        borderRadius: '12px',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1.1rem' }}>
          First-Actions Checklist ({completedCount}/{FIRST_ACTIONS.length})
        </h3>
        <span style={{ color: '#38BDF8', fontSize: '0.82rem', fontWeight: 600 }}>
          Disclosure Tier {countSetBits(disclosureMask)}/5
        </span>
      </div>

      {nextAction && (
        <div
          style={{
            backgroundColor: 'rgba(56, 189, 248, 0.1)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            borderRadius: '8px',
            padding: '10px 12px',
            fontSize: '0.84rem',
            color: '#BAE6FD',
          }}
        >
          Next Recommended Action: <strong>{nextAction.title}</strong> — {nextAction.hint}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {FIRST_ACTIONS.map((action) => {
          const done = (firstActionsMask & (1 << action.id)) !== 0;
          const unlocked = isFeatureFlagUnlocked(disclosureMask, action.unlockFlag);
          return (
            <div
              key={action.id}
              style={{
                backgroundColor: '#0F172A',
                border: '1px solid #1E293B',
                borderRadius: '8px',
                padding: '10px 12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              <div>
                <div style={{ color: '#F8FAFC', fontWeight: 600, fontSize: '0.9rem' }}>
                  {action.title}
                </div>
                <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>
                  {action.hint} · Module:{' '}
                  <span style={{ color: unlocked ? '#10B981' : '#F59E0B' }}>
                    {action.unlockLabel} ({unlocked ? 'Unlocked' : 'Locked'})
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={done}
                onClick={() => onCompleteAction(action.id)}
                style={{
                  backgroundColor: done ? '#1E293B' : '#10B981',
                  color: done ? '#10B981' : '#0F172A',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  cursor: done ? 'default' : 'pointer',
                }}
              >
                {done ? 'Done' : 'Record Action'}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
