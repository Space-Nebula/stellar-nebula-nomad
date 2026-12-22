import React, { useState } from 'react';
import {
  ALL_DISCLOSURE_FLAGS,
  COMPLETION_BONUS_REWARD,
  FIRST_ACTIONS,
  FirstActionId,
  OnboardingClientState,
  PlaystyleFocus,
  TOTAL_TUTORIAL_STEPS,
  TUTORIAL_STEP_REWARDS,
  canClaimCompletionReward,
  createInitialOnboardingState,
  disclosureMaskForStepCount,
} from '../utils/onboarding';
import { WelcomeModal } from '../components/onboarding/WelcomeModal';
import { TutorialWalkthrough } from '../components/onboarding/TutorialWalkthrough';
import { FirstActionsChecklist } from '../components/onboarding/FirstActionsChecklist';
import { CompletionRewardBanner } from '../components/onboarding/CompletionRewardBanner';

export interface OnboardingFlowProps {
  initialState?: OnboardingClientState;
  tutorialPath?: number[];
  onStateChange?: (state: OnboardingClientState) => void;
}

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  initialState,
  tutorialPath = [0, 1, 2, 3, 4],
  onStateChange,
}) => {
  const [state, setState] = useState<OnboardingClientState>(
    () => initialState ?? createInitialOnboardingState(tutorialPath),
  );

  const updateState = (updater: (prev: OnboardingClientState) => OnboardingClientState) => {
    setState((prev) => {
      const next = updater(prev);
      onStateChange?.(next);
      return next;
    });
  };

  const handleCompleteWelcome = (focus: PlaystyleFocus) => {
    updateState((prev) => ({
      ...prev,
      welcomed: true,
      skippedWelcome: false,
      selectedFocus: focus,
    }));
  };

  const handleSkipWelcome = () => {
    updateState((prev) => ({
      ...prev,
      welcomed: true,
      skippedWelcome: true,
      selectedFocus: 0,
    }));
  };

  const handleCompleteStep = (stepId: number) => {
    updateState((prev) => {
      if (prev.tutorialSkipped || prev.completedStepCount >= TOTAL_TUTORIAL_STEPS) return prev;
      const expected = prev.tutorialPath[prev.nextStepIndex];
      if (stepId !== expected) return prev;
      if ((prev.completedStepMask & (1 << stepId)) !== 0) return prev;

      const completedStepCount = prev.completedStepCount + 1;
      const reward = TUTORIAL_STEP_REWARDS[stepId] ?? 0;

      return {
        ...prev,
        completedStepMask: prev.completedStepMask | (1 << stepId),
        completedStepCount,
        nextStepIndex: prev.nextStepIndex + 1,
        disclosureMask: prev.disclosureMask | disclosureMaskForStepCount(completedStepCount),
        starterResources: prev.starterResources + reward,
      };
    });
  };

  const handleSkipTutorial = () => {
    updateState((prev) => ({
      ...prev,
      tutorialSkipped: true,
      disclosureMask: ALL_DISCLOSURE_FLAGS,
    }));
  };

  const handleCompleteFirstAction = (actionId: FirstActionId) => {
    updateState((prev) => {
      const bit = 1 << actionId;
      if ((prev.firstActionsMask & bit) !== 0) return prev;
      const nextMask = prev.firstActionsMask | bit;
      const actionDef = FIRST_ACTIONS.find((a) => a.id === actionId);
      const allDone = nextMask === (1 << FIRST_ACTIONS.length) - 1;
      return {
        ...prev,
        firstActionsMask: nextMask,
        disclosureMask:
          prev.disclosureMask |
          (allDone ? ALL_DISCLOSURE_FLAGS : actionDef?.unlockFlag ?? 0),
      };
    });
  };

  const handleClaimReward = () => {
    updateState((prev) => {
      if (!canClaimCompletionReward(prev)) return prev;
      return {
        ...prev,
        rewardClaimed: true,
        rewardClaimedAt: Date.now(),
        starterResources: prev.starterResources + COMPLETION_BONUS_REWARD,
      };
    });
  };

  return (
    <div
      style={{
        maxWidth: '960px',
        margin: '0 auto',
        padding: '24px 16px',
        color: '#F8FAFC',
        fontFamily: 'Inter, system-ui, sans-serif',
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
      }}
    >
      <div>
        <h1 style={{ margin: 0, fontSize: '1.65rem', fontWeight: 800 }}>
          Nomad Onboarding & Tutorial
        </h1>
        <p style={{ margin: '4px 0 0 0', color: '#94A3B8', fontSize: '0.88rem' }}>
          Step-by-step flight academy, progressive feature unlocks, and starter resource rewards
        </p>
      </div>

      {!state.welcomed ? (
        <WelcomeModal onComplete={handleCompleteWelcome} onSkip={handleSkipWelcome} />
      ) : (
        <>
          <CompletionRewardBanner state={state} onClaimReward={handleClaimReward} />
          <TutorialWalkthrough
            tutorialPath={state.tutorialPath}
            nextStepIndex={state.nextStepIndex}
            completedStepMask={state.completedStepMask}
            completedStepCount={state.completedStepCount}
            tutorialSkipped={state.tutorialSkipped}
            onCompleteStep={handleCompleteStep}
            onSkipTutorial={handleSkipTutorial}
          />
          <FirstActionsChecklist
            firstActionsMask={state.firstActionsMask}
            disclosureMask={state.disclosureMask}
            onCompleteAction={handleCompleteFirstAction}
          />
        </>
      )}
    </div>
  );
};
