import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { OnboardingFlow } from '../views/OnboardingFlow';
import {
  ALL_DISCLOSURE_FLAGS,
  COMPLETION_BONUS_REWARD,
  TUTORIAL_STEP_REWARDS,
  canClaimCompletionReward,
  createInitialOnboardingState,
} from '../utils/onboarding';

describe('Onboarding & Tutorial Flow (#727)', () => {
  test('walks through welcome, 5 linear tutorial steps, progressive disclosure, and one-time completion reward claim', () => {
    render(<OnboardingFlow />);

    // Welcome flow
    expect(screen.getByText('Welcome Aboard, Nomad')).toBeDefined();
    fireEvent.click(screen.getByRole('radio', { name: /Trader/i }));
    fireEvent.click(screen.getByText('Begin Onboarding'));

    // Claim button disabled until all 5 steps complete
    const claimBtn = screen.getByRole('button', { name: /Claim \+250 Bonus/i });
    expect((claimBtn as HTMLButtonElement).disabled).toBe(true);

    // Complete steps 1 through 5 in strict linear order
    fireEvent.click(screen.getByText('Complete Step 1'));
    fireEvent.click(screen.getByText('Complete Step 2'));
    fireEvent.click(screen.getByText('Complete Step 3'));
    fireEvent.click(screen.getByText('Complete Step 4'));
    fireEvent.click(screen.getByText('Complete Step 5'));

    const stepSum = TUTORIAL_STEP_REWARDS.reduce((acc, v) => acc + v, 0);
    expect(screen.getByText(`${stepSum} Essence`)).toBeDefined();
    expect(screen.getByText('Disclosure Tier 5/5')).toBeDefined();

    // Claim completion bonus once
    const activeClaimBtn = screen.getByRole('button', { name: /Claim \+250 Bonus/i });
    expect((activeClaimBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(activeClaimBtn);

    expect(screen.getByRole('status').textContent).toContain('Completion Reward Claimed');
    expect(screen.getByText(`${stepSum + COMPLETION_BONUS_REWARD} Essence`)).toBeDefined();
  });

  test('records guided first actions and updates next recommended action', () => {
    const initial = { ...createInitialOnboardingState(), welcomed: true };
    render(<OnboardingFlow initialState={initial} />);

    expect(screen.getByText(/Next Recommended Action:/i).textContent).toContain(
      'Connect Stellar Wallet',
    );

    const recordButtons = screen.getAllByText('Record Action');
    fireEvent.click(recordButtons[0]);

    expect(screen.getByText(/Next Recommended Action:/i).textContent).toContain(
      'Mint First Ship NFT',
    );
    expect(screen.getByText('First-Actions Checklist (1/5)')).toBeDefined();
  });

  test('skipping tutorial unlocks all disclosure tiers and disables completion bonus claim', () => {
    const onStateChange = jest.fn();
    const initial = { ...createInitialOnboardingState(), welcomed: true };
    render(<OnboardingFlow initialState={initial} onStateChange={onStateChange} />);

    fireEvent.click(screen.getByText('Skip Tutorial'));

    const latest = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0];
    expect(latest.tutorialSkipped).toBe(true);
    expect(latest.disclosureMask).toBe(ALL_DISCLOSURE_FLAGS);
    expect(canClaimCompletionReward(latest)).toBe(false);
  });
});
