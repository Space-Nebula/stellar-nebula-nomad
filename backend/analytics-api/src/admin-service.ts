import { MetricsCollector } from './metrics-collector';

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

export function isValidAdminRole(role: string): role is AdminRole {
  return Object.prototype.hasOwnProperty.call(ADMIN_ROLE_PERMISSIONS, role);
}

export function hasAdminPermission(role: AdminRole, permission: AdminPermission): boolean {
  return ADMIN_ROLE_PERMISSIONS[role].includes(permission);
}

export type ManagedUserStatus = 'active' | 'suspended' | 'banned';

export interface ManagedUser {
  userId: string;
  walletAddress: string;
  displayName: string;
  role: AdminRole | 'player';
  status: ManagedUserStatus;
  statusReason?: string;
  shipsOwned: number;
  reputation: number;
  rateLimitStrikes: number;
  lastActiveAt: number;
  createdAt: number;
}

export type ModerationQueueStatus = 'pending' | 'approved' | 'rejected' | 'escalated';

export interface ModerationQueueItem {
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
  reviewedAt?: number;
}

export interface RuntimeConfig {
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

export type FeatureFlagKey =
  | 'nebulaScans'
  | 'marketplace'
  | 'pvpCombat'
  | 'guildWars'
  | 'bridge';

export type CircuitBreakerSubsystem = 'trading' | 'minting' | 'bridge' | 'staking' | 'pvp';

export type CircuitBreakerState = 'closed' | 'half_open' | 'open';

export interface CircuitBreakerEntry {
  subsystem: CircuitBreakerSubsystem;
  state: CircuitBreakerState;
  reason: string;
  updatedBy: string;
  updatedAt: number;
}

export interface EmergencyStatus {
  paused: boolean;
  pauseReason: string | null;
  pausedBy: string | null;
  pausedAt: number | null;
  unpauseScheduledAt: number | null;
  unpauseDelaySec: number;
  circuitBreakers: Record<CircuitBreakerSubsystem, CircuitBreakerEntry>;
}

export interface SystemControlsState {
  featureFlags: Record<FeatureFlagKey, boolean>;
  lastCacheFlushAt: number | null;
  lastHealthCheckAt: number | null;
  lastHealthStatus: 'healthy' | 'degraded' | 'maintenance';
}

export type AuditCategory = 'rbac' | 'user' | 'moderation' | 'config' | 'system' | 'emergency';

export interface AdminAuditEntry {
  id: string;
  timestamp: number;
  actorId: string;
  actorRole: AdminRole;
  category: AuditCategory;
  action: string;
  target: string;
  severity: 'info' | 'warning' | 'critical';
  reason: string;
  before?: unknown;
  after?: unknown;
}

export class AdminServiceError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'AdminServiceError';
    this.statusCode = statusCode;
  }
}

export const DEFAULT_UNPAUSE_DELAY_SEC = 3_600;

export class AdminService {
  private readonly metrics: MetricsCollector;
  private users = new Map<string, ManagedUser>();
  private moderationQueue = new Map<string, ModerationQueueItem>();
  private configHistory: RuntimeConfig[] = [];
  private systemState: SystemControlsState;
  private emergencyState: EmergencyStatus;
  private auditTrail: AdminAuditEntry[] = [];
  private seq = 1;

  constructor(metrics: MetricsCollector) {
    this.metrics = metrics;
    const now = Date.now();

    this.users.set('usr-nova', {
      userId: 'usr-nova',
      walletAddress: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
      displayName: 'Commander Nova',
      role: 'admin',
      status: 'active',
      shipsOwned: 6,
      reputation: 420,
      rateLimitStrikes: 0,
      lastActiveAt: now - 300_000,
      createdAt: now - 86_400_000 * 45,
    });
    this.users.set('usr-vega', {
      userId: 'usr-vega',
      walletAddress: 'GBDEVU63Y6NTHJQQZIKVTC23NWLQVP3WJ2RI2OTSJTNYOIGICST6DUXR',
      displayName: 'Pilot Vega',
      role: 'moderator',
      status: 'active',
      shipsOwned: 4,
      reputation: 310,
      rateLimitStrikes: 1,
      lastActiveAt: now - 900_000,
      createdAt: now - 86_400_000 * 30,
    });
    this.users.set('usr-drifter', {
      userId: 'usr-drifter',
      walletAddress: 'GCX2ENOV5JE6G4M4K3V2X7F2N2J4K3P5Q6R7S8T9U0V1W2X3Y4Z5ABCD',
      displayName: 'Sector Drifter',
      role: 'player',
      status: 'active',
      shipsOwned: 2,
      reputation: 85,
      rateLimitStrikes: 3,
      lastActiveAt: now - 3_600_000,
      createdAt: now - 86_400_000 * 10,
    });

    this.moderationQueue.set('mq-1', {
      id: 'mq-1',
      contentType: 'thread',
      targetId: 'thr-88',
      authorId: 'usr-drifter',
      reportedBy: 'usr-vega',
      reason: 'Suspicious off-platform token swap link',
      severity: 'high',
      status: 'pending',
      createdAt: now - 1_800_000,
    });
    this.moderationQueue.set('mq-2', {
      id: 'mq-2',
      contentType: 'guide',
      targetId: 'cnt-14',
      authorId: 'usr-nova',
      reportedBy: 'usr-drifter',
      reason: 'Outdated fuel yield ratio',
      severity: 'low',
      status: 'pending',
      createdAt: now - 5_400_000,
    });

    this.configHistory.push({
      revision: 1,
      maxBatchSize: 100,
      gasPriceCeiling: 1_000_000,
      defaultTtlLedgers: 518_400,
      rateLimitPerMinute: 120,
      rewardMultiplierBps: 10_000,
      maintenanceBanner: '',
      registrationEnabled: true,
      tradingEnabled: true,
      updatedAt: now - 86_400_000,
      updatedBy: 'system-bootstrap',
    });

    this.systemState = {
      featureFlags: {
        nebulaScans: true,
        marketplace: true,
        pvpCombat: true,
        guildWars: true,
        bridge: true,
      },
      lastCacheFlushAt: null,
      lastHealthCheckAt: now - 60_000,
      lastHealthStatus: 'healthy',
    };

    const mkBreaker = (subsystem: CircuitBreakerSubsystem): CircuitBreakerEntry => ({
      subsystem,
      state: 'closed',
      reason: 'Nominal operation',
      updatedBy: 'system-bootstrap',
      updatedAt: now,
    });

    this.emergencyState = {
      paused: false,
      pauseReason: null,
      pausedBy: null,
      pausedAt: null,
      unpauseScheduledAt: null,
      unpauseDelaySec: DEFAULT_UNPAUSE_DELAY_SEC,
      circuitBreakers: {
        trading: mkBreaker('trading'),
        minting: mkBreaker('minting'),
        bridge: mkBreaker('bridge'),
        staking: mkBreaker('staking'),
        pvp: mkBreaker('pvp'),
      },
    };
  }

  private nextId(prefix: string): string {
    const id = `${prefix}-${this.seq}`;
    this.seq += 1;
    return id;
  }

  private recordAudit(entry: Omit<AdminAuditEntry, 'id' | 'timestamp'>): AdminAuditEntry {
    const record: AdminAuditEntry = {
      id: this.nextId('aud'),
      timestamp: Date.now(),
      ...entry,
    };
    this.auditTrail.unshift(record);
    return record;
  }

  // ── User Management & RBAC ───────────────────────────────────────────────

  public listUsers(filters?: { status?: ManagedUserStatus; search?: string }): ManagedUser[] {
    const q = filters?.search?.trim().toLowerCase();
    return Array.from(this.users.values())
      .filter((u) => (filters?.status ? u.status === filters.status : true))
      .filter((u) =>
        q
          ? u.userId.toLowerCase().includes(q) ||
            u.displayName.toLowerCase().includes(q) ||
            u.walletAddress.toLowerCase().includes(q)
          : true,
      );
  }

  public updateUserStatus(input: {
    actorId: string;
    actorRole: AdminRole;
    userId: string;
    status: ManagedUserStatus;
    reason: string;
  }): ManagedUser {
    const user = this.users.get(input.userId);
    if (!user) throw new AdminServiceError('User not found', 404);
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AdminServiceError('Reason of at least 3 characters is required', 400);
    }

    const prevStatus = user.status;
    user.status = input.status;
    user.statusReason = reason;

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'user',
      action: `user_status_${input.status}`,
      target: user.userId,
      severity: input.status === 'banned' ? 'critical' : 'warning',
      reason,
      before: { status: prevStatus },
      after: { status: user.status },
    });
    return { ...user };
  }

  public assignUserRole(input: {
    actorId: string;
    actorRole: AdminRole;
    userId: string;
    newRole: AdminRole | 'player';
    reason: string;
  }): ManagedUser {
    if (!hasAdminPermission(input.actorRole, 'rbac:manage')) {
      throw new AdminServiceError('Only super_admin can modify RBAC role assignments', 403);
    }
    const user = this.users.get(input.userId);
    if (!user) throw new AdminServiceError('User not found', 404);
    const prevRole = user.role;
    user.role = input.newRole;

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'rbac',
      action: 'assign_role',
      target: user.userId,
      severity: 'warning',
      reason: input.reason.trim() || 'RBAC role update',
      before: { role: prevRole },
      after: { role: input.newRole },
    });
    return { ...user };
  }

  public resetUserRateLimits(input: {
    actorId: string;
    actorRole: AdminRole;
    userId: string;
    reason: string;
  }): ManagedUser {
    const user = this.users.get(input.userId);
    if (!user) throw new AdminServiceError('User not found', 404);
    const prev = user.rateLimitStrikes;
    user.rateLimitStrikes = 0;

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'user',
      action: 'reset_rate_limits',
      target: user.userId,
      severity: 'info',
      reason: input.reason.trim() || 'Rate limit strikes cleared',
      before: { rateLimitStrikes: prev },
      after: { rateLimitStrikes: 0 },
    });
    return { ...user };
  }

  // ── Content Moderation Queue ─────────────────────────────────────────────

  public listModerationQueue(status?: ModerationQueueStatus): ModerationQueueItem[] {
    return Array.from(this.moderationQueue.values())
      .filter((item) => (status ? item.status === status : true))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  public reviewModerationItem(input: {
    actorId: string;
    actorRole: AdminRole;
    itemId: string;
    decision: Exclude<ModerationQueueStatus, 'pending'>;
    note: string;
  }): ModerationQueueItem {
    const item = this.moderationQueue.get(input.itemId);
    if (!item) throw new AdminServiceError('Moderation queue item not found', 404);
    const note = input.note.trim();
    if (note.length < 3) {
      throw new AdminServiceError('Moderation review note must be at least 3 characters', 400);
    }

    const prevStatus = item.status;
    item.status = input.decision;
    item.reviewedBy = input.actorId;
    item.reviewNote = note;
    item.reviewedAt = Date.now();

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'moderation',
      action: `moderation_${input.decision}`,
      target: item.id,
      severity: input.decision === 'escalated' ? 'warning' : 'info',
      reason: note,
      before: { status: prevStatus },
      after: { status: item.status },
    });
    return { ...item };
  }

  // ── Runtime Configuration Management ─────────────────────────────────────

  public getCurrentConfig(): RuntimeConfig {
    return { ...this.configHistory[this.configHistory.length - 1] };
  }

  public getConfigHistory(): RuntimeConfig[] {
    return this.configHistory.map((cfg) => ({ ...cfg }));
  }

  public updateConfig(input: {
    actorId: string;
    actorRole: AdminRole;
    patch: Partial<
      Pick<
        RuntimeConfig,
        | 'maxBatchSize'
        | 'gasPriceCeiling'
        | 'defaultTtlLedgers'
        | 'rateLimitPerMinute'
        | 'rewardMultiplierBps'
        | 'maintenanceBanner'
        | 'registrationEnabled'
        | 'tradingEnabled'
      >
    >;
    reason: string;
  }): RuntimeConfig {
    const prev = this.getCurrentConfig();
    const next: RuntimeConfig = {
      ...prev,
      ...input.patch,
      revision: prev.revision + 1,
      updatedAt: Date.now(),
      updatedBy: input.actorId,
    };

    this.validateConfig(next);
    this.configHistory.push(next);

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'config',
      action: 'update_config',
      target: `config_rev_${next.revision}`,
      severity: 'warning',
      reason: input.reason.trim() || 'Runtime configuration update',
      before: prev,
      after: next,
    });
    return { ...next };
  }

  public rollbackConfig(input: {
    actorId: string;
    actorRole: AdminRole;
    targetRevision: number;
    reason: string;
  }): RuntimeConfig {
    const target = this.configHistory.find((c) => c.revision === input.targetRevision);
    if (!target) {
      throw new AdminServiceError(`Configuration revision ${input.targetRevision} not found`, 404);
    }
    const prev = this.getCurrentConfig();
    const restored: RuntimeConfig = {
      ...target,
      revision: prev.revision + 1,
      updatedAt: Date.now(),
      updatedBy: input.actorId,
    };
    this.configHistory.push(restored);

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'config',
      action: 'rollback_config',
      target: `config_rev_${restored.revision}`,
      severity: 'warning',
      reason: input.reason.trim() || `Rollback to revision ${input.targetRevision}`,
      before: prev,
      after: restored,
    });
    return { ...restored };
  }

  private validateConfig(cfg: RuntimeConfig): void {
    if (!Number.isInteger(cfg.maxBatchSize) || cfg.maxBatchSize < 1 || cfg.maxBatchSize > 1_000) {
      throw new AdminServiceError('maxBatchSize must be an integer between 1 and 1000', 400);
    }
    if (!Number.isInteger(cfg.defaultTtlLedgers) || cfg.defaultTtlLedgers < 1) {
      throw new AdminServiceError('defaultTtlLedgers must be a positive integer', 400);
    }
    if (cfg.gasPriceCeiling < 1_000) {
      throw new AdminServiceError('gasPriceCeiling must be at least 1000', 400);
    }
    if (cfg.rateLimitPerMinute < 10 || cfg.rateLimitPerMinute > 10_000) {
      throw new AdminServiceError('rateLimitPerMinute must be between 10 and 10000', 400);
    }
    if (cfg.rewardMultiplierBps < 5_000 || cfg.rewardMultiplierBps > 50_000) {
      throw new AdminServiceError('rewardMultiplierBps must be between 5000 and 50000', 400);
    }
  }

  // ── System Controls ──────────────────────────────────────────────────────

  public getSystemControls(): SystemControlsState {
    return {
      ...this.systemState,
      featureFlags: { ...this.systemState.featureFlags },
    };
  }

  public toggleFeatureFlag(input: {
    actorId: string;
    actorRole: AdminRole;
    flag: FeatureFlagKey;
    enabled: boolean;
    reason: string;
  }): SystemControlsState {
    if (!Object.prototype.hasOwnProperty.call(this.systemState.featureFlags, input.flag)) {
      throw new AdminServiceError(`Unknown feature flag: ${input.flag}`, 400);
    }
    const prev = this.systemState.featureFlags[input.flag];
    this.systemState.featureFlags[input.flag] = input.enabled;

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'system',
      action: 'toggle_feature_flag',
      target: input.flag,
      severity: 'warning',
      reason: input.reason.trim() || `Set ${input.flag}=${String(input.enabled)}`,
      before: { enabled: prev },
      after: { enabled: input.enabled },
    });
    return this.getSystemControls();
  }

  public triggerSystemAction(input: {
    actorId: string;
    actorRole: AdminRole;
    action: 'flush_cache' | 'run_health_check';
    reason?: string;
  }): SystemControlsState {
    const now = Date.now();
    if (input.action === 'flush_cache') {
      this.systemState.lastCacheFlushAt = now;
    } else {
      this.systemState.lastHealthCheckAt = now;
      this.systemState.lastHealthStatus = this.emergencyState.paused
        ? 'maintenance'
        : this.metrics.getSystemHealth().contractStatus;
    }

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'system',
      action: input.action,
      target: 'platform-runtime',
      severity: 'info',
      reason: input.reason?.trim() || `Operator executed ${input.action}`,
    });
    return this.getSystemControls();
  }

  // ── Embedded Analytics Overview ──────────────────────────────────────────

  public getAnalyticsOverview(timeframe = 'week') {
    const full = this.metrics.getFullAnalytics(timeframe);
    return {
      generatedAt: full.generatedAt,
      timeframe: full.timeframe,
      systemHealth: full.systemHealth,
      kpis: {
        dau: full.userMetrics.dau,
        mau: full.userMetrics.mau,
        stickinessRatioPct: full.engagementMetrics.stickinessRatioPct,
        tvlXlm: full.economicMetrics.tvlXlm,
        tradingVolume24hXlm: full.economicMetrics.tradingVolume24hXlm,
        rpcLatencyP95Ms: full.performanceMetrics.rpcLatencyMs.p95,
        throughputTps: full.performanceMetrics.throughputTps,
        pendingModerationCount: this.listModerationQueue('pending').length,
        emergencyPaused: this.emergencyState.paused,
      },
    };
  }

  // ── Emergency Controls (Pause / Delayed Unpause / Circuit Breakers) ──────

  public getEmergencyStatus(): EmergencyStatus {
    return {
      ...this.emergencyState,
      circuitBreakers: { ...this.emergencyState.circuitBreakers },
    };
  }

  public pauseSystem(input: {
    actorId: string;
    actorRole: AdminRole;
    reason: string;
  }): EmergencyStatus {
    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new AdminServiceError('Emergency pause requires a reason of at least 5 characters', 400);
    }
    if (this.emergencyState.paused) {
      throw new AdminServiceError('System is already paused', 409);
    }

    const now = Date.now();
    this.emergencyState.paused = true;
    this.emergencyState.pauseReason = reason;
    this.emergencyState.pausedBy = input.actorId;
    this.emergencyState.pausedAt = now;
    this.emergencyState.unpauseScheduledAt = null;
    this.systemState.lastHealthStatus = 'maintenance';

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'emergency',
      action: 'emergency_pause',
      target: 'global_contract_runtime',
      severity: 'critical',
      reason,
      before: { paused: false },
      after: { paused: true },
    });
    return this.getEmergencyStatus();
  }

  public scheduleUnpause(input: {
    actorId: string;
    actorRole: AdminRole;
    delaySeconds?: number;
    reason: string;
  }): EmergencyStatus {
    if (!this.emergencyState.paused) {
      throw new AdminServiceError('System is not currently paused', 409);
    }
    const delaySec = Math.max(
      0,
      input.delaySeconds ?? this.emergencyState.unpauseDelaySec,
    );
    this.emergencyState.unpauseScheduledAt = Date.now() + delaySec * 1_000;

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'emergency',
      action: 'schedule_unpause',
      target: 'global_contract_runtime',
      severity: 'warning',
      reason: input.reason.trim() || `Scheduled unpause in ${delaySec}s`,
      after: { unpauseScheduledAt: this.emergencyState.unpauseScheduledAt },
    });
    return this.getEmergencyStatus();
  }

  public unpauseSystem(input: {
    actorId: string;
    actorRole: AdminRole;
    reason: string;
    force?: boolean;
  }): EmergencyStatus {
    if (!this.emergencyState.paused) {
      throw new AdminServiceError('System is not paused', 409);
    }

    const now = Date.now();
    const canForce = Boolean(input.force && input.actorRole === 'super_admin');
    if (!canForce) {
      if (this.emergencyState.unpauseScheduledAt === null) {
        throw new AdminServiceError(
          'Unpause delay window must be scheduled first (or super_admin force override)',
          409,
        );
      }
      if (now < this.emergencyState.unpauseScheduledAt) {
        throw new AdminServiceError(
          'Unpause timelock delay has not yet elapsed',
          409,
        );
      }
    }

    this.emergencyState.paused = false;
    this.emergencyState.pauseReason = null;
    this.emergencyState.pausedBy = null;
    this.emergencyState.pausedAt = null;
    this.emergencyState.unpauseScheduledAt = null;
    this.systemState.lastHealthStatus = 'healthy';

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'emergency',
      action: canForce ? 'emergency_unpause_forced' : 'emergency_unpause',
      target: 'global_contract_runtime',
      severity: 'critical',
      reason: input.reason.trim() || 'Resumed operations after emergency pause',
      before: { paused: true },
      after: { paused: false },
    });
    return this.getEmergencyStatus();
  }

  public setCircuitBreaker(input: {
    actorId: string;
    actorRole: AdminRole;
    subsystem: CircuitBreakerSubsystem;
    state: CircuitBreakerState;
    reason: string;
  }): CircuitBreakerEntry {
    const existing = this.emergencyState.circuitBreakers[input.subsystem];
    if (!existing) {
      throw new AdminServiceError(`Unknown circuit breaker subsystem: ${input.subsystem}`, 400);
    }
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AdminServiceError('Circuit breaker state change requires a reason', 400);
    }

    const prevState = existing.state;
    const updated: CircuitBreakerEntry = {
      subsystem: input.subsystem,
      state: input.state,
      reason,
      updatedBy: input.actorId,
      updatedAt: Date.now(),
    };
    this.emergencyState.circuitBreakers[input.subsystem] = updated;

    this.recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: 'emergency',
      action: `circuit_breaker_${input.state}`,
      target: input.subsystem,
      severity: input.state === 'open' ? 'critical' : 'warning',
      reason,
      before: { state: prevState },
      after: { state: input.state },
    });
    return { ...updated };
  }

  // ── Immutable Audit Trail ────────────────────────────────────────────────

  public getAuditTrail(filters?: {
    category?: AuditCategory;
    severity?: AdminAuditEntry['severity'];
    actorId?: string;
    limit?: number;
  }): AdminAuditEntry[] {
    const limit = Math.min(200, Math.max(1, filters?.limit ?? 100));
    return this.auditTrail
      .filter((e) => (filters?.category ? e.category === filters.category : true))
      .filter((e) => (filters?.severity ? e.severity === filters.severity : true))
      .filter((e) => (filters?.actorId ? e.actorId === filters.actorId : true))
      .slice(0, limit)
      .map((e) => ({ ...e }));
  }
}
