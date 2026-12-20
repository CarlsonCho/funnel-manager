import type {
  AspRecord,
  DeviceDesignStatus,
  MarketShareRecord,
  PartRecord,
  ProjectBomRecord,
  ProjectLifeCycle,
  ProjectRecord,
  RunRateRecord,
  StatusHistoryRecord,
  VendorRecord,
} from '../db/types';

export const CALC_VERSION = '2.0.0';
export const MIN_QUARTER = '2022-Q1';
export const MAX_QUARTER = '2036-Q4';

export const ELIGIBLE_BOM_STATUSES: readonly DeviceDesignStatus[] = [
  'Qualifying',
  'Qualified',
  'Mass Production',
] as const;

export const NON_ELIGIBLE_BOM_STATUSES: readonly DeviceDesignStatus[] = [
  'Not Started',
  'EOL',
  'Dropped',
] as const;

export interface ParsedQuarter {
  year: number;
  quarter: number;
  period: string;
}

export function parseQuarter(period: string | undefined | null): ParsedQuarter | null {
  if (!period) return null;
  const trimmed = period.trim().toUpperCase();
  const match = /^(\d{4})-Q([1-4])$/.exec(trimmed);
  if (!match) return null;
  return {
    year: Number.parseInt(match[1], 10),
    quarter: Number.parseInt(match[2], 10),
    period: `${match[1]}-Q${match[2]}`,
  };
}

export function toQuarterIndex(period: string): number {
  const parsed = parseQuarter(period);
  if (!parsed) return Number.NaN;
  return parsed.year * 4 + (parsed.quarter - 1);
}

export function compareQuarters(a: string, b: string): number {
  return toQuarterIndex(a) - toQuarterIndex(b);
}

export function generateQuarterRange(start = MIN_QUARTER, end = MAX_QUARTER): string[] {
  const s = parseQuarter(start);
  const e = parseQuarter(end);
  if (!s || !e) return [];
  const startIdx = s.year * 4 + (s.quarter - 1);
  const endIdx = e.year * 4 + (e.quarter - 1);
  if (startIdx > endIdx) return [];
  const list: string[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    const year = Math.floor(i / 4);
    const q = (i % 4) + 1;
    list.push(`${year}-Q${q}`);
  }
  return list;
}

export const ALL_CANONICAL_QUARTERS = generateQuarterRange(MIN_QUARTER, MAX_QUARTER);

export function formatSnapshotMonthName(monthIso: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec((monthIso ?? '').trim());
  if (!match) return monthIso;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const mIdx = Number.parseInt(match[2], 10) - 1;
  return `${months[mIdx] ?? match[2]}-${match[1]}`;
}

export function getCurrentSnapshotMonth(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function isBomStatusEligible(status: string): boolean {
  return (ELIGIBLE_BOM_STATUSES as readonly string[]).includes(status);
}

export function isBomTransitionCrossingEligibility(
  prevStatus: string,
  nextStatus: string,
): boolean {
  if (!prevStatus || !nextStatus || prevStatus === nextStatus) return false;
  return isBomStatusEligible(prevStatus) !== isBomStatusEligible(nextStatus);
}

export function isProjectCancellationTransition(
  prevStatus: string,
  nextStatus: string,
): boolean {
  if (!prevStatus || !nextStatus || prevStatus === nextStatus) return false;
  return prevStatus === 'Cancelled' || nextStatus === 'Cancelled';
}

export interface EffectiveHistoryResolution {
  effectiveStatus: string;
  historyEntry: StatusHistoryRecord | null;
  everCancelledBefore: boolean;
}

/**
 * Resolves the effective status for an entity at a given canonical quarter using
 * append-only STATUS_HISTORY. Latest RecordedSequence wins within the same EffectiveQuarter.
 * Superseded entries are ignored.
 */
export function resolveEntityStatusAtQuarter(
  entityType: 'Project' | 'BOM',
  entityId: string,
  quarter: string,
  history: StatusHistoryRecord[],
  fallbackStatus: string,
  fallbackEffectiveQuarter: string,
): EffectiveHistoryResolution {
  const targetIdx = toQuarterIndex(quarter);
  if (Number.isNaN(targetIdx)) {
    return {
      effectiveStatus: fallbackStatus,
      historyEntry: null,
      everCancelledBefore: false,
    };
  }

  const entityEntries = history.filter(
    (h) => h.EntityType === entityType && h.EntityID === entityId,
  );

  // Exclude records superseded by a later Correction entry
  const supersededIds = new Set(
    entityEntries
      .map((h) => h.SupersedesHistoryID)
      .filter((id) => Boolean(id && id.trim())),
  );

  const activeEntries = entityEntries
    .filter((h) => !supersededIds.has(h.HistoryID))
    .sort((a, b) => a.RecordedSequence - b.RecordedSequence);

  if (activeEntries.length === 0) {
    // Fallback to record's current status / effective quarter if no history rows exist yet
    if (fallbackEffectiveQuarter) {
      const fbIdx = toQuarterIndex(fallbackEffectiveQuarter);
      if (!Number.isNaN(fbIdx) && targetIdx < fbIdx) {
        return {
          effectiveStatus: entityType === 'BOM' ? 'Not Started' : fallbackStatus,
          historyEntry: null,
          everCancelledBefore: false,
        };
      }
    }
    return {
      effectiveStatus: fallbackStatus,
      historyEntry: null,
      everCancelledBefore: false,
    };
  }

  // Deterministic ordering: pick the entry with the greatest EffectiveQuarter <= targetIdx,
  // breaking ties by highest RecordedSequence (latest recorded wins within the same quarter).
  let winner: StatusHistoryRecord | null = null;
  let winnerIdx = -Infinity;
  let everCancelledBefore = false;

  // Also check if entity was ever Cancelled at or before this quarter
  for (const entry of activeEntries) {
    const entryIdx = entry.EffectiveQuarter ? toQuarterIndex(entry.EffectiveQuarter) : -Infinity;
    if (Number.isNaN(entryIdx)) continue;
    if (entryIdx <= targetIdx) {
      if (entry.NewStatus === 'Cancelled' || entry.PreviousStatus === 'Cancelled') {
        if (entryIdx <= targetIdx && entry.NewStatus === 'Cancelled') {
          everCancelledBefore = true;
        }
      }
      if (
        winner === null ||
        entryIdx > winnerIdx ||
        (entryIdx === winnerIdx && entry.RecordedSequence > winner.RecordedSequence)
      ) {
        winner = entry;
        winnerIdx = entryIdx;
      }
    }
  }

  // Check if there was a Created baseline before any future transition
  if (winner === null) {
    // If all transitions start strictly AFTER this quarter, check the earliest entry's PreviousStatus
    const withQuarter = activeEntries
      .filter((h) => h.EffectiveQuarter && !Number.isNaN(toQuarterIndex(h.EffectiveQuarter)))
      .sort((a, b) => {
        const qa = toQuarterIndex(a.EffectiveQuarter);
        const qb = toQuarterIndex(b.EffectiveQuarter);
        if (qa !== qb) return qa - qb;
        return a.RecordedSequence - b.RecordedSequence;
      });
    const earliest = withQuarter[0];
    if (earliest) {
      if (earliest.RecordType === 'Created') {
        // Before creation effective quarter, BOM is Not Started; Project retains initial status
        return {
          effectiveStatus: entityType === 'BOM' ? 'Not Started' : earliest.NewStatus,
          historyEntry: earliest,
          everCancelledBefore: false,
        };
      }
      if (earliest.PreviousStatus) {
        return {
          effectiveStatus: earliest.PreviousStatus,
          historyEntry: earliest,
          everCancelledBefore: false,
        };
      }
    }
    return {
      effectiveStatus: fallbackStatus,
      historyEntry: null,
      everCancelledBefore: false,
    };
  }

  return {
    effectiveStatus: winner.NewStatus,
    historyEntry: winner,
    everCancelledBefore,
  };
}

export type ProjectIneligibilityReason = 'Beyond Project EOL' | 'Project Cancelled' | null;

export interface ProjectEligibility {
  eligible: boolean;
  reason: ProjectIneligibilityReason;
  effectiveLifeCycle: ProjectLifeCycle;
  needsReviewAfterResume: boolean;
}

/**
 * Quarter-by-quarter Project eligibility:
 * - Current EOL quarter IS eligible (inclusive). Quarters strictly AFTER Current EOL are NOT eligible ("Beyond Project EOL").
 * - LifeCycle "Cancelled" from EffectiveQuarter onward => NOT eligible ("Project Cancelled").
 * - Resuming from Cancelled sets needsReviewAfterResume = true (amber warning on stored values).
 */
export function evaluateProjectEligibility(
  project: ProjectRecord,
  quarter: string,
  statusHistory: StatusHistoryRecord[],
): ProjectEligibility {
  const targetIdx = toQuarterIndex(quarter);
  if (Number.isNaN(targetIdx)) {
    return {
      eligible: false,
      reason: 'Beyond Project EOL',
      effectiveLifeCycle: project.LifeCycle,
      needsReviewAfterResume: false,
    };
  }

  // 1. Check Current EOL inclusive rule
  if (project.CurrentEOL) {
    const eolIdx = toQuarterIndex(project.CurrentEOL);
    if (!Number.isNaN(eolIdx) && targetIdx > eolIdx) {
      return {
        eligible: false,
        reason: 'Beyond Project EOL',
        effectiveLifeCycle: project.LifeCycle,
        needsReviewAfterResume: false,
      };
    }
  }

  // 2. Resolve effective LifeCycle via STATUS_HISTORY
  const resolution = resolveEntityStatusAtQuarter(
    'Project',
    project.ProjectID,
    quarter,
    statusHistory,
    project.LifeCycle,
    project.LifeCycleEffectiveQuarter,
  );

  const effStatus = (resolution.effectiveStatus || project.LifeCycle) as ProjectLifeCycle;
  if (effStatus === 'Cancelled') {
    return {
      eligible: false,
      reason: 'Project Cancelled',
      effectiveLifeCycle: 'Cancelled',
      needsReviewAfterResume: false,
    };
  }

  // Resumption review warning when project was previously Cancelled and resumed at/before this quarter
  const resumedFromCancelled =
    resolution.everCancelledBefore &&
    resolution.historyEntry !== null &&
    resolution.historyEntry.PreviousStatus === 'Cancelled';

  return {
    eligible: true,
    reason: null,
    effectiveLifeCycle: effStatus,
    needsReviewAfterResume: resumedFromCancelled,
  };
}

export interface BomEligibility {
  eligible: boolean;
  reason: string | null;
  effectiveDesignStatus: DeviceDesignStatus;
}

/**
 * Quarter-by-quarter Device (Project x BOM) eligibility:
 * - Eligible: Qualifying, Qualified, Mass Production
 * - Non-eligible: Not Started, EOL, Dropped
 * - Latest RecordedSequence wins within the same EffectiveQuarter.
 */
export function evaluateBomEligibility(
  bom: ProjectBomRecord,
  quarter: string,
  statusHistory: StatusHistoryRecord[],
): BomEligibility {
  const resolution = resolveEntityStatusAtQuarter(
    'BOM',
    bom.BOMID,
    quarter,
    statusHistory,
    bom.DesignStatus,
    bom.DesignStatusEffectiveQuarter,
  );

  const effStatus = (resolution.effectiveStatus || bom.DesignStatus) as DeviceDesignStatus;
  if (isBomStatusEligible(effStatus)) {
    return {
      eligible: true,
      reason: null,
      effectiveDesignStatus: effStatus,
    };
  }

  return {
    eligible: false,
    reason: `Device ${effStatus}`,
    effectiveDesignStatus: effStatus,
  };
}

export function resolveDemandGroupKey(
  bom: ProjectBomRecord,
  part: PartRecord | undefined,
): string {
  const raw = (bom.ComponentDemandGroup ?? '').trim();
  if (raw) return raw;
  const fallback = (part?.ComponentType ?? '').trim();
  return fallback || 'Other';
}

export interface DemandGroupQuarterMetrics {
  projectId: string;
  demandGroup: string;
  quarter: string;
  projectEligible: boolean;
  projectIneligibilityReason: ProjectIneligibilityReason;
  runRateMu: number | null;
  effectiveQtyPerModule: number | null;
  hasQtyConflict: boolean;
  conflictingQuantities: number[];
  /** Physical Component TAM (deduplicated once per ProjectID + ComponentDemandGroup) */
  componentTamMu: number | null;
  /** Sum of MarketShare across eligible BOM devices in this group (0.00-1.00+) */
  allocatedShareSum: number;
  hasEligibleDevices: boolean;
  hasMissingShareInputs: boolean;
  hasIncompleteAllocationWarning: boolean;
  hasOverAllocationWarning: boolean;
  rambusSomMu: number | null;
  weightedRambusMs: number | null;
  totalEligibleSomMu: number | null;
  rambusRevenueM: number | null;
  totalRevenueM: number | null;
}

export interface DeviceQuarterMetrics {
  bomId: string;
  projectId: string;
  partId: string;
  demandGroup: string;
  quarter: string;
  projectEligible: boolean;
  projectIneligibilityReason: ProjectIneligibilityReason;
  deviceEligible: boolean;
  deviceIneligibilityReason: string | null;
  effectiveDesignStatus: DeviceDesignStatus;
  isOverallEligible: boolean;
  isRambus: boolean;
  componentTamMu: number | null;
  storedMarketShare: number | null;
  effectiveMarketShare: number | null;
  deviceSomMu: number | null;
  aspUsd: number | null;
  revenueM: number | null;
}

export interface FunnelCalculationContext {
  snapshotId: string;
  projects: ProjectRecord[];
  vendors: VendorRecord[];
  parts: PartRecord[];
  projectBom: ProjectBomRecord[];
  statusHistory: StatusHistoryRecord[];
  runRates: RunRateRecord[];
  marketShares: MarketShareRecord[];
  asps: AspRecord[];
}

export interface FunnelCalculationEngine {
  getProjectEligibility(projectId: string, quarter: string): ProjectEligibility;
  getBomEligibility(bomId: string, quarter: string): BomEligibility;
  getRunRateRecord(projectId: string, quarter: string): RunRateRecord | undefined;
  getMarketShareRecord(bomId: string, quarter: string): MarketShareRecord | undefined;
  getAspRecord(partId: string, quarter: string): AspRecord | undefined;
  computeDemandGroupQuarter(
    projectId: string,
    demandGroup: string,
    quarter: string,
  ): DemandGroupQuarterMetrics;
  computeDeviceQuarter(bomId: string, quarter: string): DeviceQuarterMetrics;
  computeProjectQuarterRollup(
    projectId: string,
    quarter: string,
  ): {
    projectEligible: boolean;
    runRateMu: number | null;
    totalTamMu: number | null;
    rambusSomMu: number | null;
    totalSomMu: number | null;
    rambusRevenueM: number | null;
    totalRevenueM: number | null;
    weightedRambusMs: number | null;
    weightedRambusAsp: number | null;
    hasAnyWarning: boolean;
  };
  computeWeightedAspForPart(
    partId: string,
    quarters: string[],
  ): {
    totalRevenueM: number | null;
    totalUnitsMu: number | null;
    weightedAspUsd: number | null;
  };
}

/**
 * Single centralized financial calculation engine used across all pages.
 * Maintains full numeric precision internally and distinguishes blank (null), 0, and N/A.
 */
export function createCalculationEngine(
  ctx: FunnelCalculationContext,
): FunnelCalculationEngine {
  const projectById = new Map(ctx.projects.map((p) => [p.ProjectID, p]));
  const vendorById = new Map(ctx.vendors.map((v) => [v.VendorID, v]));
  const partById = new Map(ctx.parts.map((p) => [p.PartID, p]));
  const bomById = new Map(ctx.projectBom.map((b) => [b.BOMID, b]));

  const runRateMap = new Map<string, RunRateRecord>();
  for (const rr of ctx.runRates) {
    if (rr.SnapshotID === ctx.snapshotId) {
      runRateMap.set(`${rr.ProjectID}::${rr.ProductionPeriod}`, rr);
    }
  }

  const msMap = new Map<string, MarketShareRecord>();
  for (const ms of ctx.marketShares) {
    if (ms.SnapshotID === ctx.snapshotId) {
      msMap.set(`${ms.BOMID}::${ms.ProductionPeriod}`, ms);
    }
  }

  const aspMap = new Map<string, AspRecord>();
  for (const asp of ctx.asps) {
    if (asp.SnapshotID === ctx.snapshotId) {
      aspMap.set(`${asp.PartID}::${asp.ProductionPeriod}`, asp);
    }
  }

  const bomByProjectAndGroup = new Map<string, ProjectBomRecord[]>();
  const groupsByProject = new Map<string, Set<string>>();
  for (const bom of ctx.projectBom) {
    const part = partById.get(bom.PartID);
    const group = resolveDemandGroupKey(bom, part);
    const key = `${bom.ProjectID}::${group}`;
    const existing = bomByProjectAndGroup.get(key) ?? [];
    existing.push(bom);
    bomByProjectAndGroup.set(key, existing);

    const gSet = groupsByProject.get(bom.ProjectID) ?? new Set<string>();
    gSet.add(group);
    groupsByProject.set(bom.ProjectID, gSet);
  }

  const prjEligCache = new Map<string, ProjectEligibility>();
  const bomEligCache = new Map<string, BomEligibility>();

  const getProjectEligibility = (projectId: string, quarter: string): ProjectEligibility => {
    const cacheKey = `${projectId}::${quarter}`;
    const cached = prjEligCache.get(cacheKey);
    if (cached) return cached;
    const project = projectById.get(projectId);
    if (!project) {
      return {
        eligible: false,
        reason: 'Project Cancelled',
        effectiveLifeCycle: 'Cancelled',
        needsReviewAfterResume: false,
      };
    }
    const res = evaluateProjectEligibility(project, quarter, ctx.statusHistory);
    prjEligCache.set(cacheKey, res);
    return res;
  };

  const getBomEligibility = (bomId: string, quarter: string): BomEligibility => {
    const cacheKey = `${bomId}::${quarter}`;
    const cached = bomEligCache.get(cacheKey);
    if (cached) return cached;
    const bom = bomById.get(bomId);
    if (!bom) {
      return {
        eligible: false,
        reason: 'Device Not Started',
        effectiveDesignStatus: 'Not Started',
      };
    }
    const res = evaluateBomEligibility(bom, quarter, ctx.statusHistory);
    bomEligCache.set(cacheKey, res);
    return res;
  };

  const getRunRateRecord = (projectId: string, quarter: string) =>
    runRateMap.get(`${projectId}::${quarter}`);

  const getMarketShareRecord = (bomId: string, quarter: string) =>
    msMap.get(`${bomId}::${quarter}`);

  const getAspRecord = (partId: string, quarter: string) =>
    aspMap.get(`${partId}::${quarter}`);

  const computeDemandGroupQuarter = (
    projectId: string,
    demandGroup: string,
    quarter: string,
  ): DemandGroupQuarterMetrics => {
    const prjElig = getProjectEligibility(projectId, quarter);
    const rrRec = getRunRateRecord(projectId, quarter);
    const runRateMu = rrRec?.RunRateMu ?? null;
    const groupBoms = bomByProjectAndGroup.get(`${projectId}::${demandGroup}`) ?? [];

    // Detect conflicting QtyPerModule within the same demand group
    const distinctQtys = Array.from(new Set(groupBoms.map((b) => b.QtyPerModule))).sort(
      (a, b) => a - b,
    );
    const hasQtyConflict = distinctQtys.length > 1;
    const effectiveQtyPerModule =
      !hasQtyConflict && distinctQtys.length === 1 ? distinctQtys[0] : null;

    // Deduplicated Component TAM = RunRateMu * QtyPerModule (ONCE per physical demand group)
    const componentTamMu =
      prjElig.eligible && runRateMu !== null && effectiveQtyPerModule !== null
        ? runRateMu * effectiveQtyPerModule
        : null;

    let allocatedShareSum = 0;
    let hasEligibleDevices = false;
    let hasMissingShareInputs = false;
    let rambusSomMuSum = 0;
    let hasValidRambusSom = false;
    let totalEligibleSomSum = 0;
    let hasValidTotalSom = false;
    let rambusRevSum = 0;
    let hasValidRambusRev = false;
    let totalRevSum = 0;
    let hasValidTotalRev = false;

    for (const bom of groupBoms) {
      const bomElig = getBomEligibility(bom.BOMID, quarter);
      if (!bomElig.eligible) continue;
      hasEligibleDevices = true;

      const part = partById.get(bom.PartID);
      const vendor = part ? vendorById.get(part.VendorID) : undefined;
      const isRambus = Boolean(vendor?.IsRambus);
      const msRec = getMarketShareRecord(bom.BOMID, quarter);
      const ms = msRec?.MarketShare ?? null;

      if (ms === null) {
        hasMissingShareInputs = true;
        continue;
      }

      allocatedShareSum += ms;

      if (prjElig.eligible && componentTamMu !== null) {
        const som = componentTamMu * ms;
        totalEligibleSomSum += som;
        hasValidTotalSom = true;
        if (isRambus) {
          rambusSomMuSum += som;
          hasValidRambusSom = true;
        }

        const aspRec = getAspRecord(bom.PartID, quarter);
        const asp = aspRec?.ASPUSD ?? null;
        if (asp !== null) {
          const rev = som * asp;
          totalRevSum += rev;
          hasValidTotalRev = true;
          if (isRambus) {
            rambusRevSum += rev;
            hasValidRambusRev = true;
          }
        }
      }
    }

    const EPS = 1e-6;
    const hasIncompleteAllocationWarning =
      prjElig.eligible &&
      hasEligibleDevices &&
      allocatedShareSum > EPS &&
      allocatedShareSum < 1 - EPS;
    const hasOverAllocationWarning =
      prjElig.eligible && hasEligibleDevices && allocatedShareSum > 1 + EPS;

    const rambusSomMu = prjElig.eligible && hasValidRambusSom ? rambusSomMuSum : null;
    const totalEligibleSomMu = prjElig.eligible && hasValidTotalSom ? totalEligibleSomSum : null;
    const weightedRambusMs =
      prjElig.eligible && componentTamMu !== null && componentTamMu > 0 && rambusSomMu !== null
        ? rambusSomMu / componentTamMu
        : null;

    return {
      projectId,
      demandGroup,
      quarter,
      projectEligible: prjElig.eligible,
      projectIneligibilityReason: prjElig.reason,
      runRateMu,
      effectiveQtyPerModule,
      hasQtyConflict,
      conflictingQuantities: distinctQtys,
      componentTamMu,
      allocatedShareSum,
      hasEligibleDevices,
      hasMissingShareInputs,
      hasIncompleteAllocationWarning,
      hasOverAllocationWarning,
      rambusSomMu,
      weightedRambusMs,
      totalEligibleSomMu,
      rambusRevenueM: hasValidRambusRev ? rambusRevSum : null,
      totalRevenueM: hasValidTotalRev ? totalRevSum : null,
    };
  };

  const computeDeviceQuarter = (bomId: string, quarter: string): DeviceQuarterMetrics => {
    const bom = bomById.get(bomId);
    if (!bom) {
      return {
        bomId,
        projectId: '',
        partId: '',
        demandGroup: '',
        quarter,
        projectEligible: false,
        projectIneligibilityReason: 'Project Cancelled',
        deviceEligible: false,
        deviceIneligibilityReason: 'Missing BOM',
        effectiveDesignStatus: 'Not Started',
        isOverallEligible: false,
        isRambus: false,
        componentTamMu: null,
        storedMarketShare: null,
        effectiveMarketShare: null,
        deviceSomMu: null,
        aspUsd: null,
        revenueM: null,
      };
    }

    const part = partById.get(bom.PartID);
    const vendor = part ? vendorById.get(part.VendorID) : undefined;
    const demandGroup = resolveDemandGroupKey(bom, part);
    const prjElig = getProjectEligibility(bom.ProjectID, quarter);
    const bomElig = getBomEligibility(bom.BOMID, quarter);
    const msRec = getMarketShareRecord(bom.BOMID, quarter);
    const aspRec = getAspRecord(bom.PartID, quarter);
    const dgMetrics = computeDemandGroupQuarter(bom.ProjectID, demandGroup, quarter);

    const isOverallEligible = prjElig.eligible && bomElig.eligible;
    const storedMarketShare = msRec?.MarketShare ?? null;
    const effectiveMarketShare = isOverallEligible ? storedMarketShare : null;
    const deviceSomMu =
      isOverallEligible &&
      dgMetrics.componentTamMu !== null &&
      effectiveMarketShare !== null
        ? dgMetrics.componentTamMu * effectiveMarketShare
        : null;
    const aspUsd = aspRec?.ASPUSD ?? null;
    const revenueM = deviceSomMu !== null && aspUsd !== null ? deviceSomMu * aspUsd : null;

    return {
      bomId: bom.BOMID,
      projectId: bom.ProjectID,
      partId: bom.PartID,
      demandGroup,
      quarter,
      projectEligible: prjElig.eligible,
      projectIneligibilityReason: prjElig.reason,
      deviceEligible: bomElig.eligible,
      deviceIneligibilityReason: bomElig.reason,
      effectiveDesignStatus: bomElig.effectiveDesignStatus,
      isOverallEligible,
      isRambus: Boolean(vendor?.IsRambus),
      componentTamMu: isOverallEligible ? dgMetrics.componentTamMu : null,
      storedMarketShare,
      effectiveMarketShare,
      deviceSomMu,
      aspUsd,
      revenueM,
    };
  };

  const computeProjectQuarterRollup = (projectId: string, quarter: string) => {
    const prjElig = getProjectEligibility(projectId, quarter);
    const rrRec = getRunRateRecord(projectId, quarter);
    const groups = Array.from(groupsByProject.get(projectId) ?? []);
    if (groups.length === 0) {
      return {
        projectEligible: prjElig.eligible,
        runRateMu: rrRec?.RunRateMu ?? null,
        totalTamMu: null,
        rambusSomMu: null,
        totalSomMu: null,
        rambusRevenueM: null,
        totalRevenueM: null,
        weightedRambusMs: null,
        weightedRambusAsp: null,
        hasAnyWarning: false,
      };
    }

    let tamSum = 0;
    let hasTam = false;
    let rbSomSum = 0;
    let hasRbSom = false;
    let totalSomSum = 0;
    let hasTotalSom = false;
    let rbRevSum = 0;
    let hasRbRev = false;
    let totalRevSum = 0;
    let hasTotalRev = false;
    let rbUnitsWithAsp = 0;
    let hasAnyWarning = false;

    for (const grp of groups) {
      const m = computeDemandGroupQuarter(projectId, grp, quarter);
      if (m.hasQtyConflict || m.hasIncompleteAllocationWarning || m.hasOverAllocationWarning) {
        hasAnyWarning = true;
      }
      if (m.componentTamMu !== null) {
        tamSum += m.componentTamMu;
        hasTam = true;
      }
      if (m.rambusSomMu !== null) {
        rbSomSum += m.rambusSomMu;
        hasRbSom = true;
      }
      if (m.totalEligibleSomMu !== null) {
        totalSomSum += m.totalEligibleSomMu;
        hasTotalSom = true;
      }
      if (m.rambusRevenueM !== null) {
        rbRevSum += m.rambusRevenueM;
        hasRbRev = true;
      }
      if (m.totalRevenueM !== null) {
        totalRevSum += m.totalRevenueM;
        hasTotalRev = true;
      }
      // Track valid Rambus units with ASP for true weighted ASP calculation
      const gBoms = bomByProjectAndGroup.get(`${projectId}::${grp}`) ?? [];
      for (const b of gBoms) {
        const d = computeDeviceQuarter(b.BOMID, quarter);
        if (d.isRambus && d.deviceSomMu !== null && d.aspUsd !== null) {
          rbUnitsWithAsp += d.deviceSomMu;
        }
      }
    }

    return {
      projectEligible: prjElig.eligible,
      runRateMu: rrRec?.RunRateMu ?? null,
      totalTamMu: hasTam ? tamSum : null,
      rambusSomMu: hasRbSom ? rbSomSum : null,
      totalSomMu: hasTotalSom ? totalSomSum : null,
      rambusRevenueM: hasRbRev ? rbRevSum : null,
      totalRevenueM: hasTotalRev ? totalRevSum : null,
      weightedRambusMs: hasTam && tamSum > 0 && hasRbSom ? rbSomSum / tamSum : null,
      weightedRambusAsp:
        hasRbRev && rbUnitsWithAsp > 0 ? rbRevSum / rbUnitsWithAsp : null,
      hasAnyWarning,
    };
  };

  const computeWeightedAspForPart = (partId: string, quarters: string[]) => {
    const partBoms = ctx.projectBom.filter((b) => b.PartID === partId);
    let revSum = 0;
    let unitSum = 0;
    for (const q of quarters) {
      for (const bom of partBoms) {
        const d = computeDeviceQuarter(bom.BOMID, q);
        if (d.isOverallEligible && d.deviceSomMu !== null && d.aspUsd !== null) {
          revSum += d.deviceSomMu * d.aspUsd;
          unitSum += d.deviceSomMu;
        }
      }
    }
    return {
      totalRevenueM: unitSum > 0 ? revSum : null,
      totalUnitsMu: unitSum > 0 ? unitSum : null,
      weightedAspUsd: unitSum > 0 ? revSum / unitSum : null,
    };
  };

  return {
    getProjectEligibility,
    getBomEligibility,
    getRunRateRecord,
    getMarketShareRecord,
    getAspRecord,
    computeDemandGroupQuarter,
    computeDeviceQuarter,
    computeProjectQuarterRollup,
    computeWeightedAspForPart,
  };
}
