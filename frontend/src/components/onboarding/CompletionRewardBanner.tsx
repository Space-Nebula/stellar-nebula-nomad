import React from 'react';
import {
  COMPLETION_BONUS_REWARD,
  OnboardingClientState,
  canClaimCompletionReward,
} from '../../utils/onboarding';

export interface CompletionRewardBannerProps {
  state: OnboardingClientState;
  onClaimReward: () => void;
}

export const CompletionRewardBanner: React.FC<CompletionRewardBannerProps> = ({
  state,
  onClaimReward,
}) => {
  const claimable = canClaimCompletionReward(state);

  return (
    <section
      aria-label="Onboarding Completion Reward"
      style={{
        backgroundColor: '#1E293B',
        border: `1px solid ${state.rewardClaimed ? '#10B981' : claimable ? '#F59E0B' : '#334155'}`,
        borderRadius: '12px',
        padding: '18px 20px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px',
      }}
    >
      <div>
        <div style={{ color: '#F8FAFC', fontWeight: 700, fontSize: '1.05rem' }}>
          Onboarding Completion Bonus: +{COMPLETION_BONUS_REWARD} Cosmic Essence
        </div>
        <div style={{ color: '#94A3B8', fontSize: '0.84rem', marginTop: '4px' }}>
          Total Starter Resources Earned:{' '}
          <strong style={{ color: '#10B981' }}>{state.starterResources} Essence</strong>
          {state.tutorialSkipped && ' · Completion bonus unavailable when tutorial is skipped.'}
        </div>
      </div>

      {state.rewardClaimed ? (
        <span
          role="status"
          style={{
            backgroundColor: 'rgba(16, 185, 129, 0.15)',
            color: '#10B981',
            border: '1px solid #10B981',
            borderRadius: '8px',
            padding: '8px 14px',
            fontWeight: 700,
            fontSize: '0.85rem',
          }}
        >
          Completion Reward Claimed
        </span>
      ) : (
        <button
          type="button"
          disabled={!claimable}
          onClick={onClaimReward}
          style={{
            backgroundColor: claimable ? '#F59E0B' : '#334155',
            color: claimable ? '#0F172A' : '#94A3B8',
            border: 'none',
            borderRadius: '8px',
            padding: '9px 16px',
            fontWeight: 800,
            cursor: claimable ? 'pointer' : 'not-allowed',
          }}
        >
          Claim +{COMPLETION_BONUS_REWARD} Bonus
        </button>
      )}
    </section>
  );
};
