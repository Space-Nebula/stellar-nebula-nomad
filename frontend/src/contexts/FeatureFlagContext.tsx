import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from 'react';
import {
  DEFAULT_FEATURE_FLAGS,
  FeatureFlagSnapshot,
  FlagEvaluationResult,
  MAX_ROLLOUT_BPS,
  evaluateFeatureFlag,
  fetchRemoteFeatureFlags,
} from '../utils/featureFlags';

export interface FeatureFlagContextValue {
  snapshot: FeatureFlagSnapshot;
  subject: string;
  isLoading: boolean;
  lastError: string | null;
  evaluate: (key: string) => FlagEvaluationResult;
  isEnabled: (key: string) => boolean;
  getVariant: (key: string) => string;
  refresh: () => Promise<void>;
  setLocalOverride: (key: string, enabled: boolean | null) => void;
  localOverrides: Record<string, boolean>;
  setRolloutBps: (key: string, rolloutBps: number, actor?: string) => void;
  triggerKillSwitch: (key: string, actor?: string) => void;
  restoreFlag: (key: string, rolloutBps: number, actor?: string) => void;
  setGlobalKillSwitch: (active: boolean, actor?: string) => void;
  updateTargeting: (
    key: string,
    list: 'allowlist' | 'denylist',
    address: string,
    include: boolean
  ) => void;
}

const FeatureFlagContext = createContext<FeatureFlagContextValue | null>(null);

export interface FeatureFlagProviderProps {
  children: ReactNode;
  subject?: string;
  initialSnapshot?: FeatureFlagSnapshot;
  remoteEndpoint?: string;
  pollIntervalMs?: number;
}

export const FeatureFlagProvider: React.FC<FeatureFlagProviderProps> = ({
  children,
  subject = 'anonymous',
  initialSnapshot = DEFAULT_FEATURE_FLAGS,
  remoteEndpoint,
  pollIntervalMs = 30_000,
}) => {
  const [snapshot, setSnapshot] = useState<FeatureFlagSnapshot>(initialSnapshot);
  const [localOverrides, setLocalOverrides] = useState<Record<string, boolean>>({});
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [lastError, setLastError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!remoteEndpoint) {
      return;
    }
    setIsLoading(true);
    setLastError(null);
    try {
      const next = await fetchRemoteFeatureFlags(remoteEndpoint, snapshot);
      setSnapshot(next);
    } catch (err) {
      setLastError(err instanceof Error ? err.message : 'Failed to refresh feature flags');
    } finally {
      setIsLoading(false);
    }
  }, [remoteEndpoint, snapshot]);

  useEffect(() => {
    if (!remoteEndpoint) {
      return;
    }
    void refresh();
    if (pollIntervalMs <= 0) {
      return;
    }
    const id = setInterval(() => {
      void refresh();
    }, pollIntervalMs);
    return () => clearInterval(id);
  }, [remoteEndpoint, pollIntervalMs, refresh]);

  const setLocalOverride = useCallback((key: string, enabled: boolean | null) => {
    setLocalOverrides((prev) => {
      const next = { ...prev };
      if (enabled === null) {
        delete next[key];
      } else {
        next[key] = enabled;
      }
      return next;
    });
  }, []);

  const evaluate = useCallback(
    (key: string): FlagEvaluationResult => {
      if (snapshot.globalKillSwitch) {
        return evaluateFeatureFlag(snapshot, key, subject);
      }
      if (Object.prototype.hasOwnProperty.call(localOverrides, key)) {
        const enabled = localOverrides[key];
        const flag = snapshot.flags[key];
        return {
          enabled,
          variant: enabled ? 'on' : flag?.defaultVariant ?? 'off',
          bucketBps: 0,
          reason: 'local_override',
          flagVersion: flag?.version ?? 0,
        };
      }
      return evaluateFeatureFlag(snapshot, key, subject);
    },
    [snapshot, subject, localOverrides]
  );

  const isEnabled = useCallback((key: string) => evaluate(key).enabled, [evaluate]);
  const getVariant = useCallback((key: string) => evaluate(key).variant, [evaluate]);

  const setRolloutBps = useCallback((key: string, rolloutBps: number, actor = 'admin') => {
    const clamped = Math.max(0, Math.min(MAX_ROLLOUT_BPS, Math.round(rolloutBps)));
    const now = Math.floor(Date.now() / 1000);
    setSnapshot((prev) => {
      const existing = prev.flags[key];
      if (!existing || existing.status === 'archived' || existing.status === 'killed') {
        return prev;
      }
      const status = clamped > 0 ? 'active' : 'disabled';
      const updated = {
        ...existing,
        rolloutBps: clamped,
        status: status as 'active' | 'disabled',
        version: existing.version + 1,
        updatedAt: now,
      };
      const audit = prev.auditLog ?? [];
      return {
        ...prev,
        flags: { ...prev.flags, [key]: updated },
        auditLog: [
          {
            id: audit.length + 1,
            flagKey: key,
            actor,
            action: 'rollout',
            rolloutBps: clamped,
            status,
            timestamp: now,
          },
          ...audit,
        ],
      };
    });
  }, []);

  const triggerKillSwitch = useCallback((key: string, actor = 'operator') => {
    const now = Math.floor(Date.now() / 1000);
    setSnapshot((prev) => {
      const existing = prev.flags[key];
      if (!existing || existing.status === 'archived') {
        return prev;
      }
      const updated = {
        ...existing,
        status: 'killed' as const,
        rolloutBps: 0,
        version: existing.version + 1,
        updatedAt: now,
      };
      const audit = prev.auditLog ?? [];
      return {
        ...prev,
        flags: { ...prev.flags, [key]: updated },
        auditLog: [
          {
            id: audit.length + 1,
            flagKey: key,
            actor,
            action: 'kill',
            rolloutBps: 0,
            status: 'killed',
            timestamp: now,
          },
          ...audit,
        ],
      };
    });
  }, []);

  const restoreFlag = useCallback((key: string, rolloutBps: number, actor = 'admin') => {
    const clamped = Math.max(0, Math.min(MAX_ROLLOUT_BPS, Math.round(rolloutBps)));
    const now = Math.floor(Date.now() / 1000);
    setSnapshot((prev) => {
      const existing = prev.flags[key];
      if (!existing || existing.status === 'archived') {
        return prev;
      }
      const updated = {
        ...existing,
        status: 'active' as const,
        rolloutBps: clamped,
        version: existing.version + 1,
        updatedAt: now,
      };
      const audit = prev.auditLog ?? [];
      return {
        ...prev,
        flags: { ...prev.flags, [key]: updated },
        auditLog: [
          {
            id: audit.length + 1,
            flagKey: key,
            actor,
            action: 'restore',
            rolloutBps: clamped,
            status: 'active',
            timestamp: now,
          },
          ...audit,
        ],
      };
    });
  }, []);

  const setGlobalKillSwitch = useCallback((active: boolean, actor = 'admin') => {
    const now = Math.floor(Date.now() / 1000);
    setSnapshot((prev) => {
      const audit = prev.auditLog ?? [];
      return {
        ...prev,
        globalKillSwitch: active,
        auditLog: [
          {
            id: audit.length + 1,
            flagKey: 'global',
            actor,
            action: 'gkill',
            rolloutBps: 0,
            status: active ? 'killed' : 'active',
            timestamp: now,
          },
          ...audit,
        ],
      };
    });
  }, []);

  const updateTargeting = useCallback(
    (key: string, list: 'allowlist' | 'denylist', address: string, include: boolean) => {
      const trimmed = address.trim();
      if (!trimmed) {
        return;
      }
      setSnapshot((prev) => {
        const existing = prev.flags[key];
        if (!existing || existing.status === 'archived') {
          return prev;
        }
        const current = existing[list];
        const nextList = include
          ? current.includes(trimmed)
            ? current
            : [...current, trimmed]
          : current.filter((a) => a !== trimmed);
        return {
          ...prev,
          flags: {
            ...prev.flags,
            [key]: {
              ...existing,
              [list]: nextList,
              version: existing.version + 1,
              updatedAt: Math.floor(Date.now() / 1000),
            },
          },
        };
      });
    },
    []
  );

  const value = useMemo<FeatureFlagContextValue>(
    () => ({
      snapshot,
      subject,
      isLoading,
      lastError,
      evaluate,
      isEnabled,
      getVariant,
      refresh,
      setLocalOverride,
      localOverrides,
      setRolloutBps,
      triggerKillSwitch,
      restoreFlag,
      setGlobalKillSwitch,
      updateTargeting,
    }),
    [
      snapshot,
      subject,
      isLoading,
      lastError,
      evaluate,
      isEnabled,
      getVariant,
      refresh,
      setLocalOverride,
      localOverrides,
      setRolloutBps,
      triggerKillSwitch,
      restoreFlag,
      setGlobalKillSwitch,
      updateTargeting,
    ]
  );

  return <FeatureFlagContext.Provider value={value}>{children}</FeatureFlagContext.Provider>;
};

export function useFeatureFlags(): FeatureFlagContextValue {
  const ctx = useContext(FeatureFlagContext);
  if (!ctx) {
    throw new Error('useFeatureFlags must be used within a FeatureFlagProvider');
  }
  return ctx;
}

export function useFeatureFlag(key: string): FlagEvaluationResult {
  return useFeatureFlags().evaluate(key);
}

export function useFeatureEnabled(key: string): boolean {
  return useFeatureFlags().isEnabled(key);
}

export function useFeatureVariant(key: string): string {
  return useFeatureFlags().getVariant(key);
}

export interface FeatureGateProps {
  flag: string;
  expectedVariant?: string;
  fallback?: ReactNode;
  children: ReactNode;
}

/** Declarative feature-flag gate for UI rollouts and A/B experiments. */
export const FeatureGate: React.FC<FeatureGateProps> = ({
  flag,
  expectedVariant,
  fallback = null,
  children,
}) => {
  const evalResult = useFeatureFlag(flag);
  const matches =
    evalResult.enabled && (expectedVariant === undefined || evalResult.variant === expectedVariant);
  return <>{matches ? children : fallback}</>;
};
