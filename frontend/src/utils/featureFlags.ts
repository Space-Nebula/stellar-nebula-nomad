/**
 * Feature Flags SDK for Stellar Nebula Nomad (#723).
 *
 * Mirrors `src/feature_flags.rs` evaluation precedence, basis-point rollouts,
 * A/B variant allocation, allowlist/denylist targeting, scheduled windows, and
 * emergency kill-switches with zero external runtime dependencies.
 */

export const MAX_ROLLOUT_BPS = 10_000;
export const MAX_VARIANTS = 8;

export type FlagStatus = 'disabled' | 'active' | 'killed' | 'archived';

export type EvalReason =
  | 'global_kill_switch'
  | 'flag_killed'
  | 'flag_disabled'
  | 'flag_archived'
  | 'flag_not_found'
  | 'denylisted'
  | 'allowlisted'
  | 'outside_schedule'
  | 'rollout_included'
  | 'rollout_excluded'
  | 'local_override';

export interface FlagVariant {
  name: string;
  /** Allocation weight in basis points; all variants must sum to 10_000. */
  weightBps: number;
}

export interface FeatureFlagConfig {
  key: string;
  description?: string;
  status: FlagStatus;
  /** Percentage rollout in basis points (0..=10_000). */
  rolloutBps: number;
  salt: number;
  /** Earliest UNIX timestamp in seconds (0 = immediate). */
  startTime: number;
  /** Exclusive end UNIX timestamp in seconds (0 = no expiry). */
  endTime: number;
  defaultVariant: string;
  variants: FlagVariant[];
  allowlist: string[];
  denylist: string[];
  version: number;
  updatedAt: number;
}

export interface FlagAuditRecord {
  id: number;
  flagKey: string;
  actor: string;
  action: string;
  rolloutBps: number;
  status: FlagStatus;
  timestamp: number;
}

export interface FeatureFlagSnapshot {
  globalKillSwitch: boolean;
  flags: Record<string, FeatureFlagConfig>;
  auditLog?: FlagAuditRecord[];
  fetchedAt?: number;
}

export interface FlagEvaluationResult {
  enabled: boolean;
  variant: string;
  bucketBps: number;
  reason: EvalReason;
  flagVersion: number;
}

/**
 * Deterministic 32-bit FNV-1a hash folded into `[0, MAX_ROLLOUT_BPS)`.
 * Uses a domain tag (`rol1` vs `var1`) so rollout inclusion and A/B variant
 * selection are statistically independent.
 */
export function computeBucketBps(
  key: string,
  salt: number,
  subject: string,
  domain: 'rol1' | 'var1' = 'rol1'
): number {
  const input = `${domain}:${key}:${salt}:${subject}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // Extra avalanche pass for uniform distribution on short keys
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
  hash ^= hash >>> 16;
  return (hash >>> 0) % MAX_ROLLOUT_BPS;
}

/** Validate A/B variant definitions (matching on-chain `validate_variants`). */
export function validateVariants(variants: FlagVariant[]): string | null {
  if (variants.length === 0) {
    return null;
  }
  if (variants.length > MAX_VARIANTS) {
    return `At most ${MAX_VARIANTS} variants are allowed.`;
  }
  const seen = new Set<string>();
  let total = 0;
  for (const v of variants) {
    if (!v.name.trim()) {
      return 'Variant name cannot be empty.';
    }
    if (seen.has(v.name)) {
      return `Duplicate variant name: ${v.name}`;
    }
    if (!Number.isInteger(v.weightBps) || v.weightBps <= 0) {
      return `Variant ${v.name} must have a positive integer weightBps.`;
    }
    seen.add(v.name);
    total += v.weightBps;
  }
  if (total !== MAX_ROLLOUT_BPS) {
    return `Variant weights must sum to ${MAX_ROLLOUT_BPS} bps (got ${total}).`;
  }
  return null;
}

function selectVariant(flag: FeatureFlagConfig, subject: string): string {
  if (flag.variants.length === 0) {
    return 'on';
  }
  const variantBucket = computeBucketBps(flag.key, flag.salt, subject, 'var1');
  let cumulative = 0;
  for (const v of flag.variants) {
    cumulative += v.weightBps;
    if (variantBucket < cumulative) {
      return v.name;
    }
  }
  return flag.defaultVariant;
}

/**
 * Evaluate a single feature flag for `subject` using exact on-chain precedence:
 * 1. Global kill-switch
 * 2. Missing flag
 * 3. Flag status (killed / disabled / archived)
 * 4. Denylist
 * 5. Allowlist
 * 6. Schedule window `[startTime, endTime)`
 * 7. Deterministic rollout bucketing
 */
export function evaluateFeatureFlag(
  snapshot: FeatureFlagSnapshot,
  key: string,
  subject: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): FlagEvaluationResult {
  if (snapshot.globalKillSwitch) {
    return {
      enabled: false,
      variant: 'off',
      bucketBps: 0,
      reason: 'global_kill_switch',
      flagVersion: 0,
    };
  }

  const flag = snapshot.flags[key];
  if (!flag) {
    return {
      enabled: false,
      variant: 'off',
      bucketBps: 0,
      reason: 'flag_not_found',
      flagVersion: 0,
    };
  }

  const bucketBps = computeBucketBps(flag.key, flag.salt, subject, 'rol1');
  const disabled = (reason: EvalReason): FlagEvaluationResult => ({
    enabled: false,
    variant: flag.defaultVariant,
    bucketBps,
    reason,
    flagVersion: flag.version,
  });

  if (flag.status === 'killed') {
    return disabled('flag_killed');
  }
  if (flag.status === 'disabled') {
    return disabled('flag_disabled');
  }
  if (flag.status === 'archived') {
    return disabled('flag_archived');
  }

  if (flag.denylist.includes(subject)) {
    return disabled('denylisted');
  }
  if (flag.allowlist.includes(subject)) {
    return {
      enabled: true,
      variant: selectVariant(flag, subject),
      bucketBps,
      reason: 'allowlisted',
      flagVersion: flag.version,
    };
  }

  if (
    (flag.startTime > 0 && nowSec < flag.startTime) ||
    (flag.endTime > 0 && nowSec >= flag.endTime)
  ) {
    return disabled('outside_schedule');
  }

  if (bucketBps < flag.rolloutBps) {
    return {
      enabled: true,
      variant: selectVariant(flag, subject),
      bucketBps,
      reason: 'rollout_included',
      flagVersion: flag.version,
    };
  }

  return disabled('rollout_excluded');
}

export function isFeatureEnabled(
  snapshot: FeatureFlagSnapshot,
  key: string,
  subject: string,
  nowSec?: number
): boolean {
  return evaluateFeatureFlag(snapshot, key, subject, nowSec).enabled;
}

export function evaluateFeatureFlagsBatch(
  snapshot: FeatureFlagSnapshot,
  keys: string[],
  subject: string,
  nowSec?: number
): Record<string, FlagEvaluationResult> {
  const results: Record<string, FlagEvaluationResult> = {};
  for (const key of keys) {
    results[key] = evaluateFeatureFlag(snapshot, key, subject, nowSec);
  }
  return results;
}

/** Format basis points (0..=10_000) as a readable percentage string. */
export function formatRolloutBps(bps: number): string {
  const clamped = Math.max(0, Math.min(MAX_ROLLOUT_BPS, Math.round(bps)));
  return `${(clamped / 100).toFixed(clamped % 100 === 0 ? 0 : 2)}%`;
}

/** Default safe mainnet launch flag definitions (all progressive rollouts start gated). */
export const DEFAULT_FEATURE_FLAGS: FeatureFlagSnapshot = {
  globalKillSwitch: false,
  flags: {
    ethereum_bridge: {
      key: 'ethereum_bridge',
      description: 'Cross-chain Ethereum <-> Stellar asset bridge',
      status: 'active',
      rolloutBps: 500,
      salt: 1,
      startTime: 0,
      endTime: 0,
      defaultVariant: 'off',
      variants: [],
      allowlist: [],
      denylist: [],
      version: 1,
      updatedAt: 0,
    },
    nebula_renderer_v2: {
      key: 'nebula_renderer_v2',
      description: 'WebGL2 procedural nebula shader experiment',
      status: 'active',
      rolloutBps: 2_500,
      salt: 1,
      startTime: 0,
      endTime: 0,
      defaultVariant: 'control',
      variants: [
        { name: 'control', weightBps: 5_000 },
        { name: 'shader_v2', weightBps: 5_000 },
      ],
      allowlist: [],
      denylist: [],
      version: 1,
      updatedAt: 0,
    },
    gas_sponsorship: {
      key: 'gas_sponsorship',
      description: 'Fee-bump relayer gas sponsorship for new nomads',
      status: 'active',
      rolloutBps: 10_000,
      salt: 1,
      startTime: 0,
      endTime: 0,
      defaultVariant: 'off',
      variants: [],
      allowlist: [],
      denylist: [],
      version: 1,
      updatedAt: 0,
    },
  },
  auditLog: [],
};

const STORAGE_CACHE_KEY = 'snn:feature_flags:v1';

export function loadCachedSnapshot(): FeatureFlagSnapshot | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const raw = window.localStorage.getItem(STORAGE_CACHE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<FeatureFlagSnapshot>;
    if (typeof parsed.globalKillSwitch !== 'boolean' || !parsed.flags || typeof parsed.flags !== 'object') {
      return null;
    }
    return parsed as FeatureFlagSnapshot;
  } catch {
    return null;
  }
}

export function saveCachedSnapshot(snapshot: FeatureFlagSnapshot): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota / private-mode failures.
  }
}

/**
 * Fetch remote feature flag configuration with timeout and safe fallback.
 */
export async function fetchRemoteFeatureFlags(
  endpointUrl: string,
  fallback: FeatureFlagSnapshot = DEFAULT_FEATURE_FLAGS,
  timeoutMs = 4_000
): Promise<FeatureFlagSnapshot> {
  if (typeof fetch === 'undefined') {
    return fallback;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetch(endpointUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!response.ok) {
      return fallback;
    }
    const payload = (await response.json()) as Partial<FeatureFlagSnapshot>;
    if (typeof payload.globalKillSwitch !== 'boolean' || !payload.flags || typeof payload.flags !== 'object') {
      return fallback;
    }
    const normalized: FeatureFlagSnapshot = {
      globalKillSwitch: payload.globalKillSwitch,
      flags: payload.flags,
      auditLog: Array.isArray(payload.auditLog) ? payload.auditLog : [],
      fetchedAt: Math.floor(Date.now() / 1000),
    };
    saveCachedSnapshot(normalized);
    return normalized;
  } catch {
    return loadCachedSnapshot() ?? fallback;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
