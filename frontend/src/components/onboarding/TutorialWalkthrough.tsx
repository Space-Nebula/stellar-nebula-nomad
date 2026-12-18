import React from 'react';
import { TOTAL_TUTORIAL_STEPS, TUTORIAL_STEPS } from '../../utils/onboarding';

export interface TutorialWalkthroughProps {
  tutorialPath: number[];
  nextStepIndex: number;
  completedStepMask: number;
  completedStepCount: number;
  tutorialSkipped: boolean;
  onCompleteStep: (stepId: number) => void;
  onSkipTutorial: () => void;
}

export const TutorialWalkthrough: React.FC<TutorialWalkthroughProps> = ({
  tutorialPath,
  nextStepIndex,
  completedStepMask,
  completedStepCount,
  tutorialSkipped,
  onCompleteStep,
  onSkipTutorial,
}) => {
  const pct = Math.round((completedStepCount / TOTAL_TUTORIAL_STEPS) * 100);
  const expectedStepId =
    !tutorialSkipped && nextStepIndex < tutorialPath.length ? tutorialPath[nextStepIndex] : null;

  return (
    <section
      aria-label="Interactive Tutorial"
      style={{
        backgroundColor: '#1E293B',
        border: '1px solid #334155',
        borderRadius: '12px',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1.15rem' }}>
            Interactive Tutorial ({completedStepCount}/{TOTAL_TUTORIAL_STEPS})
          </h3>
          <div style={{ color: '#94A3B8', fontSize: '0.82rem' }}>
            {tutorialSkipped
              ? 'Tutorial skipped — all progressive features unlocked.'
              : completedStepCount >= TOTAL_TUTORIAL_STEPS
                ? 'All tutorial steps complete!'
                : 'Complete each step in sequence to earn starter resources and unlock modules.'}
          </div>
        </div>
        {!tutorialSkipped && completedStepCount < TOTAL_TUTORIAL_STEPS && (
          <button
            type="button"
            onClick={onSkipTutorial}
            style={{
              backgroundColor: 'transparent',
              color: '#94A3B8',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '6px 12px',
              fontSize: '0.8rem',
              cursor: 'pointer',
            }}
          >
            Skip Tutorial
          </button>
        )}
      </div>

      {/* Progress Bar */}
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{ height: '10px', backgroundColor: '#0F172A', borderRadius: '9999px', overflow: 'hidden' }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            backgroundColor: '#10B981',
            transition: 'width 0.25s ease',
          }}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {tutorialPath.map((stepId, idx) => {
          const def = TUTORIAL_STEPS[stepId];
          if (!def) return null;
          const isDone = (completedStepMask & (1 << stepId)) !== 0;
          const isCurrent = expectedStepId === stepId;

          return (
            <div
              key={stepId}
              style={{
                backgroundColor: '#0F172A',
                border: `1px solid ${isCurrent ? '#38BDF8' : isDone ? '#10B981' : '#1E293B'}`,
                borderRadius: '8px',
                padding: '12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ color: '#F8FAFC', fontWeight: 700, fontSize: '0.92rem' }}>
                  {idx + 1}. {def.title}{' '}
                  <span style={{ color: '#10B981', fontSize: '0.8rem' }}>+{def.reward} Essence</span>
                </div>
                <div style={{ color: '#94A3B8', fontSize: '0.82rem', marginTop: '2px' }}>
                  {def.description} · Unlocks: <strong>{def.unlocksLabel}</strong>
                </div>
              </div>
              {isDone ? (
                <span style={{ color: '#10B981', fontWeight: 700, fontSize: '0.82rem' }}>
                  Completed
                </span>
              ) : (
                <button
                  type="button"
                  disabled={!isCurrent}
                  onClick={() => onCompleteStep(stepId)}
                  style={{
                    backgroundColor: isCurrent ? '#2563EB' : '#334155',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '7px 14px',
                    fontWeight: 600,
                    fontSize: '0.82rem',
                    cursor: isCurrent ? 'pointer' : 'not-allowed',
                    opacity: isCurrent ? 1 : 0.5,
                  }}
                >
                  {isCurrent ? def.actionLabel : 'Locked'}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
