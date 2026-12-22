export type AdminRole = 'super_admin' | 'admin' | 'moderator' | 'analyst' | 'viewer';

export type AdminPermission =
  | 'users:read'
  | 'users:write'
  | 'rbac:manage'
  | 'moderation:read'
  | 'moderation:write'
  | 'config:read'
  | 'config:write'
  | 'system:control'
  | 'analytics:read'
  | 'emergency:pause'
  | 'emergency:unpause'
  | 'emergency:circuit_breaker'
  | 'audit:read';

export const ADMIN_ROLE_PERMISSIONS: Readonly<Record<AdminRole, ReadonlyArray<AdminPermission>>> = {
  super_admin: [
    'users:read',
    'users:write',
    'rbac:manage',
    'moderation:read',
    'moderation:write',
    'config:read',
    'config:write',
    'system:control',
    'analytics:read',
    'emergency:pause',
    'emergency:unpause',
    'emergency:circuit_breaker',
    'audit:read',
  ],
  admin: [
    'users:read',
    'users:write',
    'moderation:read',
    'moderation:write',
    'config:read',
    'config:write',
    'system:control',
    'analytics:read',
    'emergency:pause',
    'emergency:unpause',
    'emergency:circuit_breaker',
    'audit:read',
  ],
  moderator: ['users:read', 'moderation:read', 'moderation:write', 'analytics:read', 'audit:read'],
  analyst: ['analytics:read', 'config:read', 'audit:read'],
  viewer: ['analytics:read', 'config:read'],
};

export function isAdminRole(role: string): role is AdminRole {
  return Object.prototype.hasOwnProperty.call(ADMIN_ROLE_PERMISSIONS, role);
}

export function hasAdminPermission(role: string, permission: AdminPermission): boolean {
  if (!isAdminRole(role)) return false;
  return ADMIN_ROLE_PERMISSIONS[role].includes(permission);
}

export type ManagedUserStatus = 'active' | 'suspended' | 'banned';

export interface ManagedUserView {
  userId: string;
  walletAddress: string;
  displayName: string;
  role: AdminRole | 'player';
  status: ManagedUserStatus;
  statusReason?: string;
  shipsOwned: number;
  reputation: number;
  rateLimitStrikes: number;
}

export type ModerationQueueStatus = 'pending' | 'approved' | 'rejected' | 'escalated';

export interface ModerationQueueItemView {
  id: string;
  contentType: 'thread' | 'reply' | 'guide' | 'profile' | 'listing';
  targetId: string;
  authorId: string;
  reportedBy: string;
  reason: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: ModerationQueueStatus;
  reviewedBy?: string;
  reviewNote?: string;
  createdAt: number;
}

export interface RuntimeConfigView {
  revision: number;
  maxBatchSize: number;
  gasPriceCeiling: number;
  defaultTtlLedgers: number;
  rateLimitPerMinute: number;
  rewardMultiplierBps: number;
  maintenanceBanner: string;
  registrationEnabled: boolean;
  tradingEnabled: boolean;
  updatedAt: number;
  updatedBy: string;
}

export type FeatureFlagKey = 'nebulaScans' | 'marketplace' | 'pvpCombat' | 'guildWars' | 'bridge';
export type CircuitBreakerSubsystem = 'trading' | 'minting' | 'bridge' | 'staking' | 'pvp';
export type CircuitBreakerState = 'closed' | 'half_open' | 'open';

export interface CircuitBreakerEntryView {
  subsystem: CircuitBreakerSubsystem;
  state: CircuitBreakerState;
  reason: string;
  updatedBy: string;
  updatedAt: number;
}

export interface EmergencyStatusView {
  paused: boolean;
  pauseReason: string | null;
  pausedBy: string | null;
  pausedAt: number | null;
  unpauseScheduledAt: number | null;
  unpauseDelaySec: number;
  circuitBreakers: Record<CircuitBreakerSubsystem, CircuitBreakerEntryView>;
}

export interface AdminAuditEntryView {
  id: string;
  timestamp: number;
  actorId: string;
  actorRole: AdminRole;
  category: 'rbac' | 'user' | 'moderation' | 'config' | 'system' | 'emergency';
  action: string;
  target: string;
  severity: 'info' | 'warning' | 'critical';
  reason: string;
}

export function validateRuntimeConfig(cfg: RuntimeConfigView): string | null {
  if (!Number.isInteger(cfg.maxBatchSize) || cfg.maxBatchSize < 1 || cfg.maxBatchSize > 1000) {
    return 'Max batch size must be an integer between 1 and 1000.';
  }
  if (!Number.isInteger(cfg.defaultTtlLedgers) || cfg.defaultTtlLedgers < 1) {
    return 'Default TTL ledgers must be a positive integer.';
  }
  if (cfg.gasPriceCeiling < 1000) {
    return 'Gas price ceiling must be at least 1000.';
  }
  if (cfg.rateLimitPerMinute < 10 || cfg.rateLimitPerMinute > 10000) {
    return 'Rate limit per minute must be between 10 and 10000.';
  }
  if (cfg.rewardMultiplierBps < 5000 || cfg.rewardMultiplierBps > 50000) {
    return 'Reward multiplier BPS must be between 5000 and 50000.';
  }
  return null;
}
