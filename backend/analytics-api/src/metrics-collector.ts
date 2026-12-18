export type AnalyticsTimeframe = 'today' | 'week' | 'month' | 'year' | 'custom';

export type AnalyticsExportSection =
  | 'overview'
  | 'system'
  | 'users'
  | 'economic'
  | 'game'
  | 'social'
  | 'engagement'
  | 'performance';

export const VALID_EXPORT_SECTIONS: ReadonlyArray<AnalyticsExportSection> = [
  'overview',
  'system',
  'users',
  'economic',
  'game',
  'social',
  'engagement',
  'performance',
];

export interface TimeframeQuery {
  timeframe?: string;
  startDate?: string;
  endDate?: string;
}

export interface SystemHealthMetrics {
  contractStatus: 'healthy' | 'degraded' | 'maintenance';
  uptimeSeconds: number;
  transactionSuccessRate: number;
  totalTransactions24h: number;
  errorRatesByType: Record<string, number>;
  gasUsageTrends: Array<{ timestamp: string; avgGas: number; peakGas: number }>;
  storageUsageMb: number;
  maxStorageMb: number;
}

export interface UserMetrics {
  dau: number;
  mau: number;
  retentionCohorts: Array<{
    cohortDate: string;
    day1: number;
    day7: number;
    day14: number;
    day30: number;
  }>;
  userSegments: {
    casual: number;
    regular: number;
    whale: number;
  };
  conversionFunnels: Array<{
    step: string;
    users: number;
    dropoffRate: number;
  }>;
}

export interface EconomicMetrics {
  totalResourcesCreated: Record<string, number>;
  totalResourcesDestroyed: Record<string, number>;
  tradingVolume24hXlm: number;
  liquidityDepthXlm: number;
  tvlXlm: number;
  resourcePriceHistory: Array<{
    date: string;
    fuelPrice: number;
    orePrice: number;
    crystalPrice: number;
  }>;
}

export interface GameMetrics {
  shipsRegistered: number;
  nebulaScansPerformed: number;
  upgradesCompleted: number;
  averagePlayerLevel: number;
  levelDistribution: Record<string, number>;
}

export interface SocialMetrics {
  activeGuilds: number;
  bondingActivityScore: number;
  leaderboardCompetitors: number;
  guildTerritoriesControlled: number;
}

export interface EngagementMetrics {
  avgSessionDurationSec: number;
  sessionsPerUser: number;
  stickinessRatioPct: number;
  tutorialCompletionRatePct: number;
  activeQuestsCompleted24h: number;
  featureAdoption: Array<{
    feature: string;
    activeUsers: number;
    adoptionRatePct: number;
  }>;
  dailyEngagementTrend: Array<{
    date: string;
    activeSessions: number;
    avgDurationSec: number;
  }>;
}

export interface PerformanceMetrics {
  rpcLatencyMs: {
    p50: number;
    p95: number;
    p99: number;
  };
  contractExecutionMs: {
    p50: number;
    p95: number;
    p99: number;
  };
  throughputTps: number;
  peakThroughputTps: number;
  cacheHitRatePct: number;
  indexerLagBlocks: number;
  cpuUtilizationPct: number;
  memoryUtilizationPct: number;
  endpointBreakdown: Array<{
    endpoint: string;
    avgMs: number;
    p95Ms: number;
    errorRatePct: number;
    rpm: number;
  }>;
}

export interface AnalyticsEventInput {
  type:
    | 'scan'
    | 'trade'
    | 'ship_mint'
    | 'upgrade'
    | 'session'
    | 'error'
    | 'tutorial_complete';
  value?: number;
  latencyMs?: number;
  timestamp?: number;
  metadata?: Record<string, string | number>;
}

export interface FullAnalyticsData {
  timeframe: string;
  generatedAt: number;
  dateRange?: {
    startDate?: string;
    endDate?: string;
  };
  systemHealth: SystemHealthMetrics;
  userMetrics: UserMetrics;
  economicMetrics: EconomicMetrics;
  gameMetrics: GameMetrics;
  socialMetrics: SocialMetrics;
  engagementMetrics: EngagementMetrics;
  performanceMetrics: PerformanceMetrics;
}

export interface AnalyticsJsonExport {
  exportedAt: string;
  section: AnalyticsExportSection;
  timeframe: string;
  dateRange?: {
    startDate?: string;
    endDate?: string;
  };
  data: unknown;
}

const TIMEFRAME_SCALE: Record<AnalyticsTimeframe, number> = {
  today: 0.18,
  week: 1,
  month: 3.9,
  year: 44.5,
  custom: 1,
};

function resolveTimeframe(raw?: string): AnalyticsTimeframe {
  if (
    raw === 'today' ||
    raw === 'week' ||
    raw === 'month' ||
    raw === 'year' ||
    raw === 'custom'
  ) {
    return raw;
  }
  return 'week';
}

function resolveScale(query?: TimeframeQuery): number {
  const tf = resolveTimeframe(query?.timeframe);
  if (tf === 'custom' && query?.startDate && query?.endDate) {
    const startMs = Date.parse(query.startDate);
    const endMs = Date.parse(query.endDate);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      const days = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
      return Number((days / 7).toFixed(2));
    }
  }
  return TIMEFRAME_SCALE[tf];
}

export function normalizeExportSection(raw?: string): AnalyticsExportSection {
  if (raw && (VALID_EXPORT_SECTIONS as ReadonlyArray<string>).includes(raw)) {
    return raw as AnalyticsExportSection;
  }
  return 'overview';
}

function escapeCsvCell(value: string | number): string {
  const text = String(value);
  if (text.includes(',') || text.includes('"') || text.includes('\n')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function toCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export class MetricsCollector {
  private startTime = Date.now();
  private extraTransactions = 0;
  private extraErrors = 0;
  private extraScans = 0;
  private extraShips = 0;
  private extraUpgrades = 0;
  private extraTradeVolumeXlm = 0;
  private extraTutorialCompletions = 0;
  private extraSessions = 0;
  private totalSessionDurationDeltaSec = 0;
  private recordedLatenciesMs: number[] = [];

  public recordEvent(event: AnalyticsEventInput): {
    recorded: boolean;
    totalEventsProcessed: number;
  } {
    this.extraTransactions += 1;

    switch (event.type) {
      case 'scan':
        this.extraScans += Math.max(1, Math.floor(event.value ?? 1));
        break;
      case 'trade':
        this.extraTradeVolumeXlm += Math.max(0, event.value ?? 0);
        break;
      case 'ship_mint':
        this.extraShips += Math.max(1, Math.floor(event.value ?? 1));
        break;
      case 'upgrade':
        this.extraUpgrades += Math.max(1, Math.floor(event.value ?? 1));
        break;
      case 'session':
        this.extraSessions += 1;
        this.totalSessionDurationDeltaSec += Math.max(0, event.value ?? 0);
        break;
      case 'tutorial_complete':
        this.extraTutorialCompletions += 1;
        break;
      case 'error':
        this.extraErrors += 1;
        break;
    }

    if (typeof event.latencyMs === 'number' && event.latencyMs >= 0) {
      this.recordedLatenciesMs.push(event.latencyMs);
      if (this.recordedLatenciesMs.length > 500) {
        this.recordedLatenciesMs.shift();
      }
    }

    return {
      recorded: true,
      totalEventsProcessed: this.extraTransactions,
    };
  }

  public getFullAnalytics(
    timeframeOrQuery: string | TimeframeQuery = 'week',
  ): FullAnalyticsData {
    const query: TimeframeQuery =
      typeof timeframeOrQuery === 'string'
        ? { timeframe: timeframeOrQuery }
        : timeframeOrQuery;
    const timeframe = resolveTimeframe(query.timeframe);

    return {
      timeframe,
      generatedAt: Date.now(),
      ...(query.startDate || query.endDate
        ? { dateRange: { startDate: query.startDate, endDate: query.endDate } }
        : {}),
      systemHealth: this.getSystemHealth(),
      userMetrics: this.getUserMetrics(query),
      economicMetrics: this.getEconomicMetrics(query),
      gameMetrics: this.getGameMetrics(),
      socialMetrics: this.getSocialMetrics(),
      engagementMetrics: this.getEngagementMetrics(query),
      performanceMetrics: this.getPerformanceMetrics(),
    };
  }

  public getSystemHealth(): SystemHealthMetrics {
    const totalTx = 38_419 + this.extraTransactions;
    const baseFailures = Math.round(38_419 * 0.0058);
    const totalFailures = baseFailures + this.extraErrors;
    const successRate = Number(
      (((totalTx - totalFailures) / Math.max(1, totalTx)) * 100).toFixed(2),
    );
    const status: SystemHealthMetrics['contractStatus'] =
      successRate >= 98.5 ? 'healthy' : successRate >= 95 ? 'degraded' : 'maintenance';

    return {
      contractStatus: status,
      uptimeSeconds: Math.floor((Date.now() - this.startTime) / 1000) + 86_400 * 14,
      transactionSuccessRate: successRate,
      totalTransactions24h: totalTx,
      errorRatesByType: {
        INSUFFICIENT_BALANCE: 0.31,
        SLIPPAGE_EXCEEDED: 0.18,
        NONCE_MISMATCH: 0.06,
        CONTRACT_TIMEOUT: Number((0.03 + this.extraErrors * 0.01).toFixed(2)),
      },
      gasUsageTrends: [
        { timestamp: '00:00', avgGas: 12_400, peakGas: 18_900 },
        { timestamp: '04:00', avgGas: 11_200, peakGas: 15_400 },
        { timestamp: '08:00', avgGas: 18_900, peakGas: 24_500 },
        { timestamp: '12:00', avgGas: 22_400, peakGas: 31_000 },
        { timestamp: '16:00', avgGas: 28_900, peakGas: 38_200 },
        { timestamp: '20:00', avgGas: 24_100, peakGas: 33_400 },
      ],
      storageUsageMb: 142.8,
      maxStorageMb: 1024.0,
    };
  }

  public getUserMetrics(timeframeOrQuery: string | TimeframeQuery = 'week'): UserMetrics {
    const query: TimeframeQuery =
      typeof timeframeOrQuery === 'string'
        ? { timeframe: timeframeOrQuery }
        : timeframeOrQuery;
    const scale = Math.min(2.5, Math.max(0.5, Math.sqrt(resolveScale(query))));
    const dau = Math.round(4_210 * scale);
    const mau = Math.round(28_450 * scale);

    return {
      dau,
      mau,
      retentionCohorts: [
        { cohortDate: '2026-09-01', day1: 78.4, day7: 52.1, day14: 38.6, day30: 29.2 },
        { cohortDate: '2026-09-08', day1: 81.2, day7: 55.4, day14: 41.2, day30: 31.0 },
        { cohortDate: '2026-09-15', day1: 83.5, day7: 57.0, day14: 43.8, day30: 33.5 },
        { cohortDate: '2026-09-22', day1: 84.1, day7: 58.2, day14: 44.5, day30: 34.0 },
      ],
      userSegments: {
        casual: Math.round(18_200 * scale),
        regular: Math.round(8_950 * scale),
        whale: Math.round(1_300 * scale),
      },
      conversionFunnels: [
        { step: 'Wallet Connected', users: mau, dropoffRate: 0 },
        { step: 'Ship Minted', users: Math.round(22_100 * scale), dropoffRate: 22.3 },
        { step: 'First Nebula Scan', users: Math.round(19_400 * scale), dropoffRate: 12.2 },
        { step: 'Marketplace Trade', users: Math.round(14_200 * scale), dropoffRate: 26.8 },
        { step: 'Joined Guild', users: Math.round(9_800 * scale), dropoffRate: 31.0 },
      ],
    };
  }

  public getEconomicMetrics(
    timeframeOrQuery: string | TimeframeQuery = 'week',
  ): EconomicMetrics {
    const query: TimeframeQuery =
      typeof timeframeOrQuery === 'string'
        ? { timeframe: timeframeOrQuery }
        : timeframeOrQuery;
    const scale = resolveScale(query);

    return {
      totalResourcesCreated: {
        Fuel: Math.round(1_248_000 * scale),
        Ore: Math.round(894_000 * scale),
        DarkMatter: Math.round(142_000 * scale),
      },
      totalResourcesDestroyed: {
        Fuel: Math.round(984_000 * scale),
        Ore: Math.round(652_000 * scale),
        DarkMatter: Math.round(98_000 * scale),
      },
      tradingVolume24hXlm: Math.round(489_200 * Math.min(scale, 12)) + this.extraTradeVolumeXlm,
      liquidityDepthXlm: 2_450_000,
      tvlXlm: 8_750_000,
      resourcePriceHistory: [
        { date: 'Day 1', fuelPrice: 1.2, orePrice: 2.5, crystalPrice: 15.0 },
        { date: 'Day 2', fuelPrice: 1.25, orePrice: 2.6, crystalPrice: 15.4 },
        { date: 'Day 3', fuelPrice: 1.18, orePrice: 2.45, crystalPrice: 16.2 },
        { date: 'Day 4', fuelPrice: 1.32, orePrice: 2.7, crystalPrice: 16.8 },
        { date: 'Day 5', fuelPrice: 1.28, orePrice: 2.65, crystalPrice: 17.1 },
        { date: 'Day 6', fuelPrice: 1.35, orePrice: 2.8, crystalPrice: 17.5 },
        { date: 'Day 7', fuelPrice: 1.4, orePrice: 2.85, crystalPrice: 18.0 },
      ],
    };
  }

  public getGameMetrics(): GameMetrics {
    return {
      shipsRegistered: 18_450 + this.extraShips,
      nebulaScansPerformed: 248_900 + this.extraScans,
      upgradesCompleted: 67_420 + this.extraUpgrades,
      averagePlayerLevel: 14.8,
      levelDistribution: {
        '1-5': 5_400,
        '6-15': 8_200,
        '16-30': 3_800,
        '31+': 1_050,
      },
    };
  }

  public getSocialMetrics(): SocialMetrics {
    return {
      activeGuilds: 342,
      bondingActivityScore: 89.4,
      leaderboardCompetitors: 12_800,
      guildTerritoriesControlled: 86,
    };
  }

  public getEngagementMetrics(
    timeframeOrQuery: string | TimeframeQuery = 'week',
  ): EngagementMetrics {
    const query: TimeframeQuery =
      typeof timeframeOrQuery === 'string'
        ? { timeframe: timeframeOrQuery }
        : timeframeOrQuery;
    const users = this.getUserMetrics(query);
    const stickinessRatioPct = Number(
      ((users.dau / Math.max(1, users.mau)) * 100).toFixed(1),
    );
    const baseSessions = 11_420 + this.extraSessions;
    const avgSessionDurationSec =
      this.extraSessions > 0
        ? Math.round((1_285 * 100 + this.totalSessionDurationDeltaSec) / (100 + this.extraSessions))
        : 1_285;
    const tutorialCompletionRatePct = Number(
      Math.min(100, 74.6 + this.extraTutorialCompletions * 0.2).toFixed(1),
    );

    return {
      avgSessionDurationSec,
      sessionsPerUser: Number((baseSessions / Math.max(1, users.dau)).toFixed(2)),
      stickinessRatioPct,
      tutorialCompletionRatePct,
      activeQuestsCompleted24h: 16_340 + this.extraScans,
      featureAdoption: [
        { feature: 'Nebula Scanner', activeUsers: Math.round(users.dau * 0.91), adoptionRatePct: 91.0 },
        { feature: 'DEX & Marketplace', activeUsers: Math.round(users.dau * 0.64), adoptionRatePct: 64.0 },
        { feature: 'Guild Quests', activeUsers: Math.round(users.dau * 0.52), adoptionRatePct: 52.0 },
        { feature: 'PvP Tournaments', activeUsers: Math.round(users.dau * 0.37), adoptionRatePct: 37.0 },
        { feature: 'Cross-Chain Bridge', activeUsers: Math.round(users.dau * 0.21), adoptionRatePct: 21.0 },
      ],
      dailyEngagementTrend: [
        { date: 'Day 1', activeSessions: 9_840, avgDurationSec: 1_190 },
        { date: 'Day 2', activeSessions: 10_320, avgDurationSec: 1_220 },
        { date: 'Day 3', activeSessions: 10_950, avgDurationSec: 1_260 },
        { date: 'Day 4', activeSessions: 11_180, avgDurationSec: 1_275 },
        { date: 'Day 5', activeSessions: 11_640, avgDurationSec: 1_310 },
        { date: 'Day 6', activeSessions: 11_210, avgDurationSec: 1_265 },
        { date: 'Day 7', activeSessions: baseSessions, avgDurationSec },
      ],
    };
  }

  public getPerformanceMetrics(): PerformanceMetrics {
    let p50 = 42;
    let p95 = 118;
    let p99 = 245;

    if (this.recordedLatenciesMs.length >= 3) {
      const sorted = [...this.recordedLatenciesMs].sort((a, b) => a - b);
      const pick = (pct: number) =>
        sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * pct))];
      p50 = Math.round(pick(0.5));
      p95 = Math.round(pick(0.95));
      p99 = Math.round(pick(0.99));
    }

    return {
      rpcLatencyMs: { p50, p95, p99 },
      contractExecutionMs: { p50: 19, p95: 54, p99: 112 },
      throughputTps: Number((44.5 + this.extraTransactions * 0.05).toFixed(1)),
      peakThroughputTps: 128.4,
      cacheHitRatePct: 94.2,
      indexerLagBlocks: 1,
      cpuUtilizationPct: 38.6,
      memoryUtilizationPct: 51.4,
      endpointBreakdown: [
        { endpoint: '/api/analytics/overview', avgMs: 28, p95Ms: 64, errorRatePct: 0.04, rpm: 420 },
        { endpoint: 'soroban::scan_nebula', avgMs: 46, p95Ms: 112, errorRatePct: 0.21, rpm: 1_850 },
        { endpoint: 'soroban::execute_trade', avgMs: 62, p95Ms: 148, errorRatePct: 0.34, rpm: 940 },
        { endpoint: 'soroban::upgrade_ship', avgMs: 39, p95Ms: 88, errorRatePct: 0.12, rpm: 610 },
      ],
    };
  }

  public generateJsonExport(
    sectionInput: string,
    query?: TimeframeQuery,
  ): AnalyticsJsonExport {
    const section = normalizeExportSection(sectionInput);
    const timeframe = resolveTimeframe(query?.timeframe);
    const full = this.getFullAnalytics(query ?? { timeframe });

    const sectionMap: Record<AnalyticsExportSection, unknown> = {
      overview: full,
      system: full.systemHealth,
      users: full.userMetrics,
      economic: full.economicMetrics,
      game: full.gameMetrics,
      social: full.socialMetrics,
      engagement: full.engagementMetrics,
      performance: full.performanceMetrics,
    };

    return {
      exportedAt: new Date().toISOString(),
      section,
      timeframe,
      ...(full.dateRange ? { dateRange: full.dateRange } : {}),
      data: sectionMap[section],
    };
  }

  public generateCsv(sectionInput: string, query?: TimeframeQuery): string {
    const section = normalizeExportSection(sectionInput);

    if (section === 'economic') {
      const data = this.getEconomicMetrics(query);
      return toCsv(
        ['Date', 'FuelPrice', 'OrePrice', 'CrystalPrice'],
        data.resourcePriceHistory.map((row) => [
          row.date,
          row.fuelPrice,
          row.orePrice,
          row.crystalPrice,
        ]),
      );
    }

    if (section === 'system') {
      const data = this.getSystemHealth();
      return toCsv(
        ['Timestamp', 'AvgGas', 'PeakGas'],
        data.gasUsageTrends.map((row) => [row.timestamp, row.avgGas, row.peakGas]),
      );
    }

    if (section === 'users') {
      const data = this.getUserMetrics(query);
      return toCsv(
        ['CohortDate', 'Day1Pct', 'Day7Pct', 'Day14Pct', 'Day30Pct'],
        data.retentionCohorts.map((c) => [c.cohortDate, c.day1, c.day7, c.day14, c.day30]),
      );
    }

    if (section === 'game') {
      const data = this.getGameMetrics();
      return toCsv(
        ['LevelBracket', 'PlayerCount'],
        Object.entries(data.levelDistribution).map(([bracket, count]) => [bracket, count]),
      );
    }

    if (section === 'social') {
      const data = this.getSocialMetrics();
      return toCsv(
        ['Metric', 'Value'],
        [
          ['ActiveGuilds', data.activeGuilds],
          ['BondingActivityScore', data.bondingActivityScore],
          ['LeaderboardCompetitors', data.leaderboardCompetitors],
          ['GuildTerritoriesControlled', data.guildTerritoriesControlled],
        ],
      );
    }

    if (section === 'engagement') {
      const data = this.getEngagementMetrics(query);
      return toCsv(
        ['Feature', 'ActiveUsers', 'AdoptionRatePct'],
        data.featureAdoption.map((f) => [f.feature, f.activeUsers, f.adoptionRatePct]),
      );
    }

    if (section === 'performance') {
      const data = this.getPerformanceMetrics();
      return toCsv(
        ['Endpoint', 'AvgMs', 'P95Ms', 'ErrorRatePct', 'RPM'],
        data.endpointBreakdown.map((ep) => [
          ep.endpoint,
          ep.avgMs,
          ep.p95Ms,
          ep.errorRatePct,
          ep.rpm,
        ]),
      );
    }

    // Default overview CSV
    const full = this.getFullAnalytics(query);
    return toCsv(
      ['Metric', 'Value'],
      [
        ['ContractStatus', full.systemHealth.contractStatus],
        ['TxSuccessRate', `${full.systemHealth.transactionSuccessRate}%`],
        ['DAU', full.userMetrics.dau],
        ['MAU', full.userMetrics.mau],
        ['StickinessRatioPct', `${full.engagementMetrics.stickinessRatioPct}%`],
        ['AvgSessionDurationSec', full.engagementMetrics.avgSessionDurationSec],
        ['TVL_XLM', full.economicMetrics.tvlXlm],
        ['TradingVolume24h_XLM', full.economicMetrics.tradingVolume24hXlm],
        ['ShipsRegistered', full.gameMetrics.shipsRegistered],
        ['ActiveGuilds', full.socialMetrics.activeGuilds],
        ['RpcLatencyP95Ms', full.performanceMetrics.rpcLatencyMs.p95],
        ['ThroughputTps', full.performanceMetrics.throughputTps],
      ],
    );
  }
}
