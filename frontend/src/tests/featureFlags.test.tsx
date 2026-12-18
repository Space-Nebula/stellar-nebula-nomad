import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  DEFAULT_FEATURE_FLAGS,
  FeatureFlagSnapshot,
  computeBucketBps,
  evaluateFeatureFlag,
  formatRolloutBps,
  validateVariants,
} from '../utils/featureFlags';
import { FeatureFlagProvider, FeatureGate, useFeatureFlag } from '../contexts/FeatureFlagContext';
import { FeatureFlagDashboard } from '../components/FeatureFlagDashboard';

const sampleSnapshot: FeatureFlagSnapshot = {
  globalKillSwitch: false,
  flags: {
    beta_bridge: {
      key: 'beta_bridge',
      description: 'Cross-chain bridge',
      status: 'active',
      rolloutBps: 500,
      salt: 7,
      startTime: 0,
      endTime: 0,
      defaultVariant: 'off',
      variants: [],
      allowlist: ['GALLOW1'],
      denylist: ['GDENY1', 'GBOTH1'],
      version: 1,
      updatedAt: 1_000,
    },
    ab_hud: {
      key: 'ab_hud',
      description: 'HUD A/B test',
      status: 'active',
      rolloutBps: 10_000,
      salt: 3,
      startTime: 1_000,
      endTime: 2_000,
      defaultVariant: 'control',
      variants: [
        { name: 'control', weightBps: 5_000 },
        { name: 'compact', weightBps: 5_000 },
      ],
      allowlist: [],
      denylist: [],
      version: 2,
      updatedAt: 1_000,
    },
  },
  auditLog: [],
};

describe('featureFlags SDK', () => {
  test('deterministic bucketing and basis point formatting', () => {
    const a = computeBucketBps('beta_bridge', 7, 'GPLAYER123', 'rol1');
    const b = computeBucketBps('beta_bridge', 7, 'GPLAYER123', 'rol1');
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(10_000);
    expect(formatRolloutBps(500)).toBe('5%');
    expect(formatRolloutBps(250)).toBe('2.50%');
  });

  test('enforces evaluation precedence: global kill-switch > denylist > allowlist > schedule', () => {
    const allowed = evaluateFeatureFlag(sampleSnapshot, 'beta_bridge', 'GALLOW1', 1_500);
    expect(allowed.enabled).toBe(true);
    expect(allowed.reason).toBe('allowlisted');

    const denied = evaluateFeatureFlag(sampleSnapshot, 'beta_bridge', 'GDENY1', 1_500);
    expect(denied.enabled).toBe(false);
    expect(denied.reason).toBe('denylisted');

    // Denylist wins over allowlist if an address appears in both
    const bothSnapshot: FeatureFlagSnapshot = {
      ...sampleSnapshot,
      flags: {
        ...sampleSnapshot.flags,
        beta_bridge: {
          ...sampleSnapshot.flags.beta_bridge,
          allowlist: ['GALLOW1', 'GBOTH1'],
        },
      },
    };
    expect(evaluateFeatureFlag(bothSnapshot, 'beta_bridge', 'GBOTH1', 1_500).reason).toBe(
      'denylisted'
    );

    // Schedule window enforcement
    expect(evaluateFeatureFlag(sampleSnapshot, 'ab_hud', 'GUSER1', 500).reason).toBe(
      'outside_schedule'
    );
    expect(evaluateFeatureFlag(sampleSnapshot, 'ab_hud', 'GUSER1', 1_500).enabled).toBe(true);
    expect(evaluateFeatureFlag(sampleSnapshot, 'ab_hud', 'GUSER1', 2_000).reason).toBe(
      'outside_schedule'
    );

    // Global kill-switch overrides everything
    const killed = evaluateFeatureFlag(
      { ...sampleSnapshot, globalKillSwitch: true },
      'beta_bridge',
      'GALLOW1',
      1_500
    );
    expect(killed.enabled).toBe(false);
    expect(killed.reason).toBe('global_kill_switch');
  });

  test('validates A/B variant weights', () => {
    expect(
      validateVariants([
        { name: 'control', weightBps: 5_000 },
        { name: 'variant_a', weightBps: 5_000 },
      ])
    ).toBeNull();
    expect(validateVariants([{ name: 'control', weightBps: 4_000 }])).not.toBeNull();
    expect(
      validateVariants([
        { name: 'dup', weightBps: 5_000 },
        { name: 'dup', weightBps: 5_000 },
      ])
    ).not.toBeNull();
  });
});

describe('FeatureFlagProvider and FeatureGate', () => {
  const Probe: React.FC = () => {
    const result = useFeatureFlag('beta_bridge');
    return <span data-testid="probe">{`${result.enabled}:${result.reason}`}</span>;
  };

  test('renders gated children for allowlisted user and fallback when missing', () => {
    render(
      <FeatureFlagProvider initialSnapshot={sampleSnapshot} subject="GALLOW1">
        <Probe />
        <FeatureGate flag="beta_bridge" fallback={<span>Off</span>}>
          <span>Bridge Enabled</span>
        </FeatureGate>
        <FeatureGate flag="unknown_flag" fallback={<span>Fallback</span>}>
          <span>Hidden</span>
        </FeatureGate>
      </FeatureFlagProvider>
    );

    expect(screen.getByTestId('probe').textContent).toBe('true:allowlisted');
    expect(screen.getByText('Bridge Enabled')).toBeDefined();
    expect(screen.getByText('Fallback')).toBeDefined();
  });
});

describe('FeatureFlagDashboard', () => {
  test('triggers kill-switch, rollout update, and global shutoff callbacks', () => {
    const onSetRolloutBps = jest.fn();
    const onTriggerKillSwitch = jest.fn();
    const onToggleGlobalKillSwitch = jest.fn();

    render(
      <FeatureFlagDashboard
        snapshot={DEFAULT_FEATURE_FLAGS}
        onSetRolloutBps={onSetRolloutBps}
        onTriggerKillSwitch={onTriggerKillSwitch}
        onToggleGlobalKillSwitch={onToggleGlobalKillSwitch}
      />
    );

    fireEvent.click(screen.getByText('Engage Global Kill-Switch'));
    expect(onToggleGlobalKillSwitch).toHaveBeenCalledWith(true);

    const killButtons = screen.getAllByText('Kill Switch');
    fireEvent.click(killButtons[0]);
    expect(onTriggerKillSwitch).toHaveBeenCalled();

    const presetButtons = screen.getAllByText('25%');
    fireEvent.click(presetButtons[0]);
    expect(onSetRolloutBps).toHaveBeenCalledWith('ethereum_bridge', 2_500);
  });
});
