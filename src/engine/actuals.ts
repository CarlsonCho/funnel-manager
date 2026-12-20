import type {
  ActualSalesRecord,
  DatabaseSnapshot,
  PartRecord,
  PriceProtectionRecord,
  VendorRecord,
} from '../db/types';
import {
  DEFAULT_DISTI_MARGIN,
  formatQuarterPeriodLabel,
} from './actualsHelpers';
import {
  createCalculationEngine,
  parseQuarter,
  type FunnelCalculationContext,
} from './calculations';
import {
  type KpiDelta,
  type OutlookFilters,
  buildOutlookRows,
} from './outlook';

export { DEFAULT_DISTI_MARGIN, formatQuarterPeriodLabel };

/** Rounds Price Protection adjustment to exact 6 decimal places without binary float noise. */
export function roundPp6(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON * Math.sign(value)) * 1_000_000) / 1_000_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Formats PP adjustment for compact grid display (4 decimals, $M). */
export function fmtPp4(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  })}M`;
}

/** Formats PP adjustment for editors, drill-downs, and raw precision inspection (6 decimals, $M). */
export function fmtPp6(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 6,
    maximumFractionDigits: 6,
  })}M`;
}

/** Formats exact dollar equivalent of a USD-millions PP adjustment (e.g. -0.019437 -> -$19,437.00). */
export function fmtPpDollarEquiv(valueM: number | null): string {
  if (valueM === null || !Number.isFinite(valueM)) return '—';
  const dollars = valueM * 1_000_000;
  const sign = dollars > 0 ? '+' : dollars < 0 ? '-' : '';
  return `${sign}$${Math.abs(dollars).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface ActualPartQuarterMetrics {
  partId: string;
  period: string;
  record: ActualSalesRecord | null;
  directUnitsMu: number | null;
  distiUnitsMu: number | null;
  totalUnitsMu: number | null;
  baseAspUsd: number | null;
  distiMargin: number;
  distiAspUsd: number | null;
  directRevenueM: number | null;
  distiRevenueM: number | null;
  actualPartRevenueM: number | null;
  blendedAspUsd: number | null;
  hasAnyInput: boolean;
  isComplete: boolean;
}

/**
 * Pure Actual Sales formula engine for a single Part + Quarter.
 * Preserves blank (null) vs explicit zero (0).
 * Never includes Price Protection in Actual Part Revenue or Blended ASP.
 */
export function computeActualPartQuarter(
  partId: string,
  period: string,
  record: ActualSalesRecord | null | undefined,
): ActualPartQuarterMetrics {
  const directUnitsMu = record ? record.DirectUnitsMu : null;
  const distiUnitsMu = record ? record.DistiUnitsMu : null;
  const baseAspUsd = record ? record.BaseASPUSD : null;
  const distiMargin = record && Number.isFinite(record.DistiMargin)
    ? record.DistiMargin
    : DEFAULT_DISTI_MARGIN;

  const hasDirectUnits = directUnitsMu !== null;
  const hasDistiUnits = distiUnitsMu !== null;
  const hasAnyUnits = hasDirectUnits || hasDistiUnits;
  const hasAnyInput = hasAnyUnits || baseAspUsd !== null;

  const totalUnitsMu = hasAnyUnits ? (directUnitsMu ?? 0) + (distiUnitsMu ?? 0) : null;
  const distiAspUsd = baseAspUsd !== null ? baseAspUsd * (1 - distiMargin) : null;

  const directRevenueM =
    directUnitsMu !== null && baseAspUsd !== null ? directUnitsMu * baseAspUsd : null;
  const distiRevenueM =
    distiUnitsMu !== null && distiAspUsd !== null ? distiUnitsMu * distiAspUsd : null;

  const hasAnyRevenue = directRevenueM !== null || distiRevenueM !== null;
  const actualPartRevenueM = hasAnyRevenue
    ? (directRevenueM ?? 0) + (distiRevenueM ?? 0)
    : null;

  const blendedAspUsd =
    actualPartRevenueM !== null && totalUnitsMu !== null && totalUnitsMu > 0
      ? actualPartRevenueM / totalUnitsMu
      : null;

  const isComplete = totalUnitsMu !== null && actualPartRevenueM !== null;

  return {
    partId,
    period,
    record: record ?? null,
    directUnitsMu,
    distiUnitsMu,
    totalUnitsMu,
    baseAspUsd,
    distiMargin,
    distiAspUsd,
    directRevenueM,
    distiRevenueM,
    actualPartRevenueM,
    blendedAspUsd,
    hasAnyInput,
    isComplete,
  };
}

export interface ActualSalesPartSummary {
  part: PartRecord;
  vendor: VendorRecord | undefined;
  isRambus: boolean;
  byQuarter: Record<string, ActualPartQuarterMetrics>;
  totalDirectUnitsMu: number | null;
  totalDistiUnitsMu: number | null;
  totalUnitsMu: number | null;
  totalDirectRevenueM: number | null;
  totalDistiRevenueM: number | null;
  totalRevenueM: number | null;
  weightedBlendedAspUsd: number | null;
  weightedBaseAspUsd: number | null;
}

export interface PriceProtectionCellInfo {
  period: string;
  record: PriceProtectionRecord | null;
  hasRecord: boolean;
  isExplicitZero: boolean;
  adjustmentM: number | null;
  hasActualSalesInQuarter: boolean;
  isPpOnlyQuarter: boolean;
}

export interface ActualSalesGridModel {
  quarters: string[];
  partRows: ActualSalesPartSummary[];
  /** Sum of Rambus Actual Part Revenue per quarter (excl. PP) */
  partRevenueByQuarter: Record<string, number | null>;
  totalPartRevenueM: number | null;
  /** Account-level Price Protection per quarter */
  ppByQuarter: Record<string, PriceProtectionCellInfo>;
  totalPpAdjustmentM: number | null;
  hasAnyPpRecordInRange: boolean;
  /** Account Actual Revenue = Sum Actual Part Revenue + PP (counted once per quarter) */
  accountRevenueByQuarter: Record<string, number | null>;
  totalAccountRevenueM: number | null;
}

export function buildActualSalesGrid(
  snapshot: Pick<DatabaseSnapshot, 'vendors' | 'parts' | 'actualSales' | 'priceProtection'>,
  quarters: string[],
  options?: {
    rambusOnly?: boolean;
    componentType?: string;
    search?: string;
  },
): ActualSalesGridModel {
  const vendorById = new Map(snapshot.vendors.map((v) => [v.VendorID, v]));
  const actualByKey = new Map<string, ActualSalesRecord>();
  for (const rec of snapshot.actualSales ?? []) {
    actualByKey.set(`${rec.PartID}::${rec.ProductionPeriod}`, rec);
  }
  const ppByPeriod = new Map<string, PriceProtectionRecord>();
  for (const rec of snapshot.priceProtection ?? []) {
    ppByPeriod.set(rec.ProductionPeriod, rec);
  }

  const rambusOnly = options?.rambusOnly ?? true;
  const compFilter = options?.componentType?.trim() ?? '';
  const searchLower = options?.search?.trim().toLowerCase() ?? '';

  const filteredParts = snapshot.parts
    .filter((pt) => {
      const v = vendorById.get(pt.VendorID);
      if (rambusOnly && !v?.IsRambus) return false;
      if (compFilter && pt.ComponentType !== compFilter) return false;
      if (searchLower) {
        const hay = `${pt.PartNumber} ${pt.PartID} ${pt.ComponentType} ${pt.DeviceFamily} ${v?.VendorName ?? ''}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const ct = a.ComponentType.localeCompare(b.ComponentType);
      if (ct !== 0) return ct;
      return a.PartNumber.localeCompare(b.PartNumber);
    });

  // Track unfiltered Rambus part revenue per quarter for Account Actual Revenue & PP-only detection
  const allRambusPartIds = new Set(
    snapshot.parts
      .filter((pt) => vendorById.get(pt.VendorID)?.IsRambus)
      .map((pt) => pt.PartID),
  );

  const partRevenueByQuarter: Record<string, number | null> = {};
  const unfilteredRambusPartRevByQ: Record<string, number | null> = {};
  const hasAnyRambusActualByQ: Record<string, boolean> = {};

  for (const q of quarters) {
    partRevenueByQuarter[q] = null;
    unfilteredRambusPartRevByQ[q] = null;
    hasAnyRambusActualByQ[q] = false;
  }

  for (const partId of allRambusPartIds) {
    for (const q of quarters) {
      const metrics = computeActualPartQuarter(partId, q, actualByKey.get(`${partId}::${q}`));
      if (metrics.hasAnyInput) {
        hasAnyRambusActualByQ[q] = true;
      }
      if (metrics.actualPartRevenueM !== null) {
        unfilteredRambusPartRevByQ[q] = (unfilteredRambusPartRevByQ[q] ?? 0) + metrics.actualPartRevenueM;
      }
    }
  }

  const partRows: ActualSalesPartSummary[] = filteredParts.map((part) => {
    const vendor = vendorById.get(part.VendorID);
    const byQuarter: Record<string, ActualPartQuarterMetrics> = {};
    let directUnitsSum: number | null = null;
    let distiUnitsSum: number | null = null;
    let totalUnitsSum: number | null = null;
    let directRevSum: number | null = null;
    let distiRevSum: number | null = null;
    let totalRevSum: number | null = null;
    let baseAspWeightedNum = 0;
    let baseAspWeightedDen = 0;

    for (const q of quarters) {
      const m = computeActualPartQuarter(part.PartID, q, actualByKey.get(`${part.PartID}::${q}`));
      byQuarter[q] = m;

      if (m.directUnitsMu !== null) directUnitsSum = (directUnitsSum ?? 0) + m.directUnitsMu;
      if (m.distiUnitsMu !== null) distiUnitsSum = (distiUnitsSum ?? 0) + m.distiUnitsMu;
      if (m.totalUnitsMu !== null) totalUnitsSum = (totalUnitsSum ?? 0) + m.totalUnitsMu;
      if (m.directRevenueM !== null) directRevSum = (directRevSum ?? 0) + m.directRevenueM;
      if (m.distiRevenueM !== null) distiRevSum = (distiRevSum ?? 0) + m.distiRevenueM;
      if (m.actualPartRevenueM !== null) {
        totalRevSum = (totalRevSum ?? 0) + m.actualPartRevenueM;
        if (vendor?.IsRambus) {
          partRevenueByQuarter[q] = (partRevenueByQuarter[q] ?? 0) + m.actualPartRevenueM;
        }
      }
      if (m.baseAspUsd !== null && m.totalUnitsMu !== null && m.totalUnitsMu > 0) {
        baseAspWeightedNum += m.baseAspUsd * m.totalUnitsMu;
        baseAspWeightedDen += m.totalUnitsMu;
      }
    }

    return {
      part,
      vendor,
      isRambus: Boolean(vendor?.IsRambus),
      byQuarter,
      totalDirectUnitsMu: directUnitsSum,
      totalDistiUnitsMu: distiUnitsSum,
      totalUnitsMu: totalUnitsSum,
      totalDirectRevenueM: directRevSum,
      totalDistiRevenueM: distiRevSum,
      totalRevenueM: totalRevSum,
      weightedBlendedAspUsd:
        totalRevSum !== null && totalUnitsSum !== null && totalUnitsSum > 0
          ? totalRevSum / totalUnitsSum
          : null,
      weightedBaseAspUsd: baseAspWeightedDen > 0 ? baseAspWeightedNum / baseAspWeightedDen : null,
    };
  });

  let totalPartRevenueM: number | null = null;
  const ppByQuarter: Record<string, PriceProtectionCellInfo> = {};
  const accountRevenueByQuarter: Record<string, number | null> = {};
  let totalPpAdjustmentM: number | null = null;
  let totalAccountRevenueM: number | null = null;
  let hasAnyPpRecordInRange = false;

  for (const q of quarters) {
    const qPartRev = partRevenueByQuarter[q];
    if (qPartRev !== null) totalPartRevenueM = (totalPartRevenueM ?? 0) + qPartRev;

    const ppRec = ppByPeriod.get(q) ?? null;
    const hasRecord = ppRec !== null;
    const adj = hasRecord ? roundPp6(ppRec.PPAdjustment) : null;
    if (hasRecord) {
      hasAnyPpRecordInRange = true;
      totalPpAdjustmentM = roundPp6((totalPpAdjustmentM ?? 0) + adj!);
    }

    ppByQuarter[q] = {
      period: q,
      record: ppRec,
      hasRecord,
      isExplicitZero: hasRecord && adj === 0,
      adjustmentM: adj,
      hasActualSalesInQuarter: hasAnyRambusActualByQ[q],
      isPpOnlyQuarter: hasRecord && !hasAnyRambusActualByQ[q],
    };

    const acctPartRev = unfilteredRambusPartRevByQ[q];
    if (acctPartRev !== null || hasRecord) {
      const acctTotal = roundPp6((acctPartRev ?? 0) + (adj ?? 0));
      accountRevenueByQuarter[q] = acctTotal;
      totalAccountRevenueM = roundPp6((totalAccountRevenueM ?? 0) + acctTotal);
    } else {
      accountRevenueByQuarter[q] = null;
    }
  }

  return {
    quarters,
    partRows,
    partRevenueByQuarter,
    totalPartRevenueM,
    ppByQuarter,
    totalPpAdjustmentM,
    hasAnyPpRecordInRange,
    accountRevenueByQuarter,
    totalAccountRevenueM,
  };
}

// ---------------------------------------------------------------------------
// Actual vs Funnel Matching & Variance Engine
// ---------------------------------------------------------------------------

export type MatchStatus = 'Matched' | 'Funnel Only' | 'Actual Only' | 'Incomplete';
export type ComparisonMode = 'Part Number' | 'Component Type' | 'Overall SK hynix Account';
export type ComparisonViewLevel = 'Part Summary' | 'Annual View' | 'Quarterly View';

export interface ActualVsFunnelPair {
  key: string; // `${partId}::${period}`
  partId: string;
  partNumber: string;
  componentType: string;
  deviceFamily: string;
  period: string;
  year: number;
  quarter: number;
  // Funnel metrics (Rambus only)
  hasFunnelPresence: boolean;
  funnelComplete: boolean;
  funnelRevenueM: number | null;
  funnelUnitsMu: number | null;
  funnelAspUsd: number | null;
  // Actual metrics (Rambus only, excl. PP)
  hasActualPresence: boolean;
  actualComplete: boolean;
  actualRevenueM: number | null;
  actualUnitsMu: number | null;
  actualAspUsd: number | null;
  actualMetrics: ActualPartQuarterMetrics;
  status: MatchStatus;
}

export interface ComparisonCoverageCounts {
  matched: number;
  funnelOnly: number;
  actualOnly: number;
  incomplete: number;
  total: number;
}

export interface VarianceMetrics {
  // Independent summary totals (ALL records in group)
  funnelRevenueM: number | null;
  actualRevenueM: number | null;
  funnelUnitsMu: number | null;
  actualUnitsMu: number | null;
  funnelAspUsd: number | null;
  actualAspUsd: number | null;
  // Strictly MATCHED-only sums & variance
  matchedFunnelRevenueM: number | null;
  matchedActualRevenueM: number | null;
  matchedFunnelUnitsMu: number | null;
  matchedActualUnitsMu: number | null;
  matchedFunnelAspUsd: number | null;
  matchedActualAspUsd: number | null;
  revenueVarianceM: number | null;
  revenueVariancePct: number | null;
  unitsVarianceMu: number | null;
  aspVarianceUsd: number | null;
  coverage: ComparisonCoverageCounts;
}

export function aggregateVarianceMetrics(pairs: ActualVsFunnelPair[]): VarianceMetrics {
  let funnelRevSum: number | null = null;
  let actualRevSum: number | null = null;
  let funnelUnitsSum: number | null = null;
  let actualUnitsSum: number | null = null;
  let funnelAspNum = 0;
  let funnelAspDen = 0;
  let actualAspNum = 0;
  let actualAspDen = 0;

  let mFunnelRev = 0;
  let mActualRev = 0;
  let mFunnelUnits = 0;
  let mActualUnits = 0;

  const coverage: ComparisonCoverageCounts = {
    matched: 0,
    funnelOnly: 0,
    actualOnly: 0,
    incomplete: 0,
    total: pairs.length,
  };

  for (const p of pairs) {
    if (p.funnelRevenueM !== null) funnelRevSum = (funnelRevSum ?? 0) + p.funnelRevenueM;
    if (p.actualRevenueM !== null) actualRevSum = (actualRevSum ?? 0) + p.actualRevenueM;
    if (p.funnelUnitsMu !== null) funnelUnitsSum = (funnelUnitsSum ?? 0) + p.funnelUnitsMu;
    if (p.actualUnitsMu !== null) actualUnitsSum = (actualUnitsSum ?? 0) + p.actualUnitsMu;

    if (p.funnelRevenueM !== null && p.funnelUnitsMu !== null && p.funnelUnitsMu > 0) {
      funnelAspNum += p.funnelRevenueM;
      funnelAspDen += p.funnelUnitsMu;
    }
    if (p.actualRevenueM !== null && p.actualUnitsMu !== null && p.actualUnitsMu > 0) {
      actualAspNum += p.actualRevenueM;
      actualAspDen += p.actualUnitsMu;
    }

    if (p.status === 'Matched') {
      coverage.matched += 1;
      mFunnelRev += p.funnelRevenueM ?? 0;
      mActualRev += p.actualRevenueM ?? 0;
      mFunnelUnits += p.funnelUnitsMu ?? 0;
      mActualUnits += p.actualUnitsMu ?? 0;
    } else if (p.status === 'Funnel Only') {
      coverage.funnelOnly += 1;
    } else if (p.status === 'Actual Only') {
      coverage.actualOnly += 1;
    } else {
      coverage.incomplete += 1;
    }
  }

  const hasMatched = coverage.matched > 0;
  const matchedFunnelAspUsd = hasMatched && mFunnelUnits > 0 ? mFunnelRev / mFunnelUnits : null;
  const matchedActualAspUsd = hasMatched && mActualUnits > 0 ? mActualRev / mActualUnits : null;
  const revenueVarianceM = hasMatched ? mActualRev - mFunnelRev : null;
  const revenueVariancePct =
    hasMatched && Math.abs(mFunnelRev) > 1e-12 ? (mActualRev - mFunnelRev) / mFunnelRev : null;
  const unitsVarianceMu = hasMatched ? mActualUnits - mFunnelUnits : null;
  const aspVarianceUsd =
    matchedFunnelAspUsd !== null && matchedActualAspUsd !== null
      ? matchedActualAspUsd - matchedFunnelAspUsd
      : null;

  return {
    funnelRevenueM: funnelRevSum,
    actualRevenueM: actualRevSum,
    funnelUnitsMu: funnelUnitsSum,
    actualUnitsMu: actualUnitsSum,
    funnelAspUsd: funnelAspDen > 0 ? funnelAspNum / funnelAspDen : null,
    actualAspUsd: actualAspDen > 0 ? actualAspNum / actualAspDen : null,
    matchedFunnelRevenueM: hasMatched ? mFunnelRev : null,
    matchedActualRevenueM: hasMatched ? mActualRev : null,
    matchedFunnelUnitsMu: hasMatched ? mFunnelUnits : null,
    matchedActualUnitsMu: hasMatched ? mActualUnits : null,
    matchedFunnelAspUsd,
    matchedActualAspUsd,
    revenueVarianceM,
    revenueVariancePct,
    unitsVarianceMu,
    aspVarianceUsd,
    coverage,
  };
}

export interface AvfFilters {
  componentType: string;
  deviceFamily: string;
  partId: string;
  partNumber: string;
  customer: string;
  memoryGeneration: string;
  moduleType: string;
  platform: string;
}

export const EMPTY_AVF_FILTERS: AvfFilters = {
  componentType: '',
  deviceFamily: '',
  partId: '',
  partNumber: '',
  customer: '',
  memoryGeneration: '',
  moduleType: '',
  platform: '',
};

export function hasProductSubsetFilter(filters: AvfFilters): boolean {
  return Boolean(
    filters.componentType ||
      filters.deviceFamily ||
      filters.partId ||
      filters.partNumber ||
      filters.customer ||
      filters.memoryGeneration ||
      filters.moduleType ||
      filters.platform,
  );
}

/**
 * Matches Funnel (from active or closed snapshot context) against Actual Sales
 * strictly on `PartID + ProductionPeriod`. Only Rambus parts participate.
 */
export function buildActualVsFunnelPairs(
  context: FunnelCalculationContext,
  actualSales: ActualSalesRecord[],
  quarters: string[],
  filters: AvfFilters,
): ActualVsFunnelPair[] {
  const vendorById = new Map(context.vendors.map((v) => [v.VendorID, v]));
  const partById = new Map(context.parts.map((p) => [p.PartID, p]));

  const hasProjectLevelFilter = Boolean(
    filters.customer || filters.memoryGeneration || filters.moduleType || filters.platform,
  );

  // Build Funnel rows using Outlook engine (applies project filters if any)
  const outlookFilters: OutlookFilters = {
    customer: filters.customer,
    memoryGeneration: filters.memoryGeneration,
    speed: '',
    dramProcessNode: '',
    moduleType: filters.moduleType,
    platform: filters.platform,
    remark: '',
    projectId: '',
    lifeCycle: '',
    componentType: filters.componentType,
    deviceFamily: filters.deviceFamily,
    vendorId: '',
    partNumber: filters.partNumber,
    startQuarter: quarters[0] ?? '2026-Q1',
    endQuarter: quarters[quarters.length - 1] ?? '2026-Q4',
  };

  const outlookRows = buildOutlookRows(context, quarters, outlookFilters).filter(
    (r) => r.isRambus && (!filters.partId || r.partId === filters.partId),
  );

  // Aggregate funnel metrics by PartID + Quarter
  const funnelByKey = new Map<
    string,
    {
      hasEligible: boolean;
      rev: number | null;
      units: number | null;
    }
  >();

  for (const row of outlookRows) {
    for (const q of quarters) {
      const m = row.byQuarter[q];
      if (!m || !m.isOverallEligible) continue;
      const key = `${row.partId}::${q}`;
      const acc = funnelByKey.get(key) ?? { hasEligible: false, rev: null, units: null };
      acc.hasEligible = true;
      if (m.rambusRevenueM !== null) acc.rev = (acc.rev ?? 0) + m.rambusRevenueM;
      if (m.rambusSomMu !== null) acc.units = (acc.units ?? 0) + m.rambusSomMu;
      funnelByKey.set(key, acc);
    }
  }

  // Index Actual Sales for Rambus parts passing product filters (note: actual sales are part-level,
  // so project-level filters only narrow funnel; actual records still attach by PartID unless filtered out by part filters)
  const actualByKey = new Map<string, ActualSalesRecord>();
  const quarterSet = new Set(quarters);
  const partSearch = filters.partNumber.trim().toLowerCase();

  for (const rec of actualSales) {
    if (!quarterSet.has(rec.ProductionPeriod)) continue;
    const part = partById.get(rec.PartID);
    if (!part) continue;
    const vendor = vendorById.get(part.VendorID);
    if (!vendor?.IsRambus) continue;
    if (filters.componentType && part.ComponentType !== filters.componentType) continue;
    if (filters.deviceFamily && part.DeviceFamily !== filters.deviceFamily) continue;
    if (filters.partId && part.PartID !== filters.partId) continue;
    if (partSearch && !part.PartNumber.toLowerCase().includes(partSearch)) continue;
    // If project-level filter is active, only include Actuals for parts present in filtered funnel
    if (hasProjectLevelFilter && !funnelByKey.has(`${rec.PartID}::${rec.ProductionPeriod}`)) {
      continue;
    }
    actualByKey.set(`${rec.PartID}::${rec.ProductionPeriod}`, rec);
  }

  const allKeys = new Set<string>([...funnelByKey.keys(), ...actualByKey.keys()]);
  const pairs: ActualVsFunnelPair[] = [];

  for (const key of allKeys) {
    const [partId, period] = key.split('::');
    const pq = parseQuarter(period);
    const part = partById.get(partId);
    if (!pq || !part) continue;

    const funnelAcc = funnelByKey.get(key);
    const hasFunnelPresence = Boolean(
      funnelAcc && (funnelAcc.rev !== null || funnelAcc.units !== null),
    );
    const funnelRevenueM = funnelAcc?.rev ?? null;
    const funnelUnitsMu = funnelAcc?.units ?? null;
    const funnelComplete = funnelRevenueM !== null && funnelUnitsMu !== null;
    const funnelAspUsd =
      funnelRevenueM !== null && funnelUnitsMu !== null && funnelUnitsMu > 0
        ? funnelRevenueM / funnelUnitsMu
        : null;

    const actualRec = actualByKey.get(key);
    const actualMetrics = computeActualPartQuarter(partId, period, actualRec);
    const hasActualPresence = actualMetrics.hasAnyInput;
    const actualComplete = actualMetrics.isComplete;

    if (!hasFunnelPresence && !hasActualPresence) continue;

    let status: MatchStatus;
    if (hasFunnelPresence && hasActualPresence) {
      status = funnelComplete && actualComplete ? 'Matched' : 'Incomplete';
    } else if (hasFunnelPresence) {
      status = funnelComplete ? 'Funnel Only' : 'Incomplete';
    } else {
      status = actualComplete ? 'Actual Only' : 'Incomplete';
    }

    pairs.push({
      key,
      partId,
      partNumber: part.PartNumber,
      componentType: part.ComponentType || 'Unspecified',
      deviceFamily: part.DeviceFamily,
      period,
      year: pq.year,
      quarter: pq.quarter,
      hasFunnelPresence,
      funnelComplete,
      funnelRevenueM,
      funnelUnitsMu,
      funnelAspUsd,
      hasActualPresence,
      actualComplete,
      actualRevenueM: actualMetrics.actualPartRevenueM,
      actualUnitsMu: actualMetrics.totalUnitsMu,
      actualAspUsd: actualMetrics.blendedAspUsd,
      actualMetrics,
      status,
    });
  }

  return pairs.sort((a, b) => {
    const pCmp = a.period.localeCompare(b.period);
    if (pCmp !== 0) return pCmp;
    const cCmp = a.componentType.localeCompare(b.componentType);
    if (cCmp !== 0) return cCmp;
    return a.partNumber.localeCompare(b.partNumber);
  });
}

export interface AvfComparisonRow {
  key: string;
  label: string;
  subLabel?: string;
  periodLabel: string;
  isExpandedDefault?: boolean;
  metrics: VarianceMetrics;
  pairs: ActualVsFunnelPair[];
  children: AvfComparisonRow[];
}

export interface AvfAccountTotalRow {
  label: string;
  isUnfilteredAccountTotal: boolean;
  funnelRevenueM: number | null;
  actualPartRevenueM: number | null;
  priceProtectionM: number | null;
  ppRecordCount: number;
  ppPeriods: Array<{
    period: string;
    adjustmentM: number;
    isExplicitZero: boolean;
    comment: string;
    isPpOnlyQuarter: boolean;
  }>;
  accountActualRevenueM: number | null;
  matchedRevenueVarianceM: number | null;
  matchedRevenueVariancePct: number | null;
  coverage: ComparisonCoverageCounts;
}

export interface ActualVsFunnelModel {
  pairs: ActualVsFunnelPair[];
  rows: AvfComparisonRow[];
  accountTotal: AvfAccountTotalRow;
  isFiltered: boolean;
  rangeLabel: string;
}

export function formatAvfRangeLabel(quarters: string[]): string {
  if (quarters.length === 0) return '—';
  const years = new Map<number, string[]>();
  for (const q of quarters) {
    const pq = parseQuarter(q);
    if (!pq) continue;
    const list = years.get(pq.year) ?? [];
    list.push(q);
    years.set(pq.year, list);
  }
  const entries = Array.from(years.entries()).sort((a, b) => a[0] - b[0]);
  if (entries.length === 1) {
    return formatQuarterPeriodLabel(entries[0][0], entries[0][1]);
  }
  return `${quarters[0]} – ${quarters[quarters.length - 1]}`;
}

export function buildActualVsFunnelModel(
  context: FunnelCalculationContext,
  actualSales: ActualSalesRecord[],
  priceProtection: PriceProtectionRecord[],
  quarters: string[],
  mode: ComparisonMode,
  viewLevel: ComparisonViewLevel,
  filters: AvfFilters,
): ActualVsFunnelModel {
  const isFiltered = hasProductSubsetFilter(filters);
  const pairs = buildActualVsFunnelPairs(context, actualSales, quarters, filters);

  // Build rows based on mode + viewLevel
  const groupPairsByPeriod = (items: ActualVsFunnelPair[], parentKey: string): AvfComparisonRow[] => {
    if (viewLevel === 'Part Summary') {
      return [];
    }
    if (viewLevel === 'Annual View') {
      const byYear = new Map<number, ActualVsFunnelPair[]>();
      for (const p of items) {
        const list = byYear.get(p.year) ?? [];
        list.push(p);
        byYear.set(p.year, list);
      }
      return Array.from(byYear.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([yr, yrPairs]) => {
          const yrQuartersInRange = quarters.filter((q) => q.startsWith(`${yr}-`));
          const pLabel = formatQuarterPeriodLabel(yr, yrQuartersInRange);
          return {
            key: `${parentKey}::FY${yr}`,
            label: pLabel,
            periodLabel: pLabel,
            metrics: aggregateVarianceMetrics(yrPairs),
            pairs: yrPairs,
            children: [],
          };
        });
    }
    // Quarterly View
    const byQ = new Map<string, ActualVsFunnelPair[]>();
    for (const p of items) {
      const list = byQ.get(p.period) ?? [];
      list.push(p);
      byQ.set(p.period, list);
    }
    return Array.from(byQ.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([q, qPairs]) => ({
        key: `${parentKey}::${q}`,
        label: q,
        periodLabel: q,
        metrics: aggregateVarianceMetrics(qPairs),
        pairs: qPairs,
        children: [],
      }));
  };

  let rows: AvfComparisonRow[] = [];

  if (mode === 'Overall SK hynix Account') {
    if (viewLevel === 'Part Summary') {
      const rLabel = formatAvfRangeLabel(quarters);
      rows = [
        {
          key: 'account::summary',
          label: 'SK hynix Account (excl. PP)',
          subLabel: 'All Rambus Parts',
          periodLabel: rLabel,
          metrics: aggregateVarianceMetrics(pairs),
          pairs,
          children: [],
        },
      ];
    } else if (viewLevel === 'Annual View') {
      const byYear = new Map<number, ActualVsFunnelPair[]>();
      for (const p of pairs) {
        const list = byYear.get(p.year) ?? [];
        list.push(p);
        byYear.set(p.year, list);
      }
      // Also include PP-only years when unfiltered
      if (!isFiltered) {
        for (const q of quarters) {
          const pq = parseQuarter(q);
          if (pq && priceProtection.some((pp) => pp.ProductionPeriod === q)) {
            if (!byYear.has(pq.year)) byYear.set(pq.year, []);
          }
        }
      }
      rows = Array.from(byYear.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([yr, yrPairs]) => {
          const yrQuartersInRange = quarters.filter((q) => q.startsWith(`${yr}-`));
          const pLabel = formatQuarterPeriodLabel(yr, yrQuartersInRange);
          const qChildren = groupQuarterChildrenForAccount(yrPairs, yrQuartersInRange, `acct-${yr}`);
          return {
            key: `acct::FY${yr}`,
            label: pLabel,
            subLabel: `${yrQuartersInRange.length} quarter(s)`,
            periodLabel: pLabel,
            metrics: aggregateVarianceMetrics(yrPairs),
            pairs: yrPairs,
            children: qChildren,
          };
        });
    } else {
      // Quarterly View
      const byQ = new Map<string, ActualVsFunnelPair[]>();
      for (const q of quarters) {
        const list = pairs.filter((p) => p.period === q);
        if (list.length > 0 || (!isFiltered && priceProtection.some((pp) => pp.ProductionPeriod === q))) {
          byQ.set(q, list);
        }
      }
      rows = Array.from(byQ.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([q, qPairs]) => ({
          key: `acct::${q}`,
          label: q,
          subLabel: `${qPairs.length} part(s)`,
          periodLabel: q,
          metrics: aggregateVarianceMetrics(qPairs),
          pairs: qPairs,
          children: qPairs.map((p) => ({
            key: `acct::${q}::${p.partId}`,
            label: p.partNumber,
            subLabel: p.componentType,
            periodLabel: q,
            metrics: aggregateVarianceMetrics([p]),
            pairs: [p],
            children: [],
          })),
        }));
    }
  } else if (mode === 'Component Type') {
    const byComp = new Map<string, ActualVsFunnelPair[]>();
    for (const p of pairs) {
      const list = byComp.get(p.componentType) ?? [];
      list.push(p);
      byComp.set(p.componentType, list);
    }
    const rLabel = formatAvfRangeLabel(quarters);
    rows = Array.from(byComp.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([comp, compPairs]) => {
        const children =
          viewLevel === 'Part Summary'
            ? groupPairsByPart(compPairs, `comp::${comp}`, rLabel)
            : groupPairsByPeriod(compPairs, `comp::${comp}`);
        return {
          key: `comp::${comp}`,
          label: comp,
          subLabel: `${new Set(compPairs.map((x) => x.partId)).size} part(s)`,
          periodLabel: rLabel,
          metrics: aggregateVarianceMetrics(compPairs),
          pairs: compPairs,
          children,
        };
      });
  } else {
    // Part Number (default)
    const byPart = new Map<string, ActualVsFunnelPair[]>();
    for (const p of pairs) {
      const list = byPart.get(p.partId) ?? [];
      list.push(p);
      byPart.set(p.partId, list);
    }
    const rLabel = formatAvfRangeLabel(quarters);
    rows = Array.from(byPart.entries())
      .map(([partId, partPairs]) => {
        const first = partPairs[0];
        return {
          key: `part::${partId}`,
          label: first.partNumber,
          subLabel: first.componentType,
          periodLabel: rLabel,
          metrics: aggregateVarianceMetrics(partPairs),
          pairs: partPairs,
          children: groupPairsByPeriod(partPairs, `part::${partId}`),
        };
      })
      .sort((a, b) => {
        const cCmp = (a.subLabel ?? '').localeCompare(b.subLabel ?? '');
        if (cCmp !== 0) return cCmp;
        return a.label.localeCompare(b.label);
      });
  }

  // Account Total incl. PP (only when NO product subset filters are active)
  const overall = aggregateVarianceMetrics(pairs);
  const quarterSet = new Set(quarters);
  const ppInRange = priceProtection
    .filter((pp) => quarterSet.has(pp.ProductionPeriod))
    .sort((a, b) => a.ProductionPeriod.localeCompare(b.ProductionPeriod));

  const actualPeriodsWithSales = new Set(
    pairs.filter((p) => p.hasActualPresence).map((p) => p.period),
  );
  const totalPpM =
    ppInRange.length > 0
      ? roundPp6(ppInRange.reduce((acc, rec) => acc + roundPp6(rec.PPAdjustment), 0))
      : null;

  const accountActualRevenueM =
    !isFiltered && (overall.actualRevenueM !== null || totalPpM !== null)
      ? roundPp6((overall.actualRevenueM ?? 0) + (totalPpM ?? 0))
      : overall.actualRevenueM;

  const accountTotal: AvfAccountTotalRow = {
    label: isFiltered ? 'Selected products (excl. PP)' : 'Account Total incl. PP',
    isUnfilteredAccountTotal: !isFiltered,
    funnelRevenueM: overall.funnelRevenueM,
    actualPartRevenueM: overall.actualRevenueM,
    priceProtectionM: isFiltered ? null : totalPpM,
    ppRecordCount: isFiltered ? 0 : ppInRange.length,
    ppPeriods: isFiltered
      ? []
      : ppInRange.map((rec) => {
          const adj = roundPp6(rec.PPAdjustment);
          return {
            period: rec.ProductionPeriod,
            adjustmentM: adj,
            isExplicitZero: adj === 0,
            comment: rec.Comment,
            isPpOnlyQuarter: !actualPeriodsWithSales.has(rec.ProductionPeriod),
          };
        }),
    accountActualRevenueM,
    matchedRevenueVarianceM: overall.revenueVarianceM,
    matchedRevenueVariancePct: overall.revenueVariancePct,
    coverage: overall.coverage,
  };

  return {
    pairs,
    rows,
    accountTotal,
    isFiltered,
    rangeLabel: formatAvfRangeLabel(quarters),
  };
}

function groupPairsByPart(
  items: ActualVsFunnelPair[],
  parentKey: string,
  periodLabel: string,
): AvfComparisonRow[] {
  const byPart = new Map<string, ActualVsFunnelPair[]>();
  for (const p of items) {
    const list = byPart.get(p.partId) ?? [];
    list.push(p);
    byPart.set(p.partId, list);
  }
  return Array.from(byPart.entries())
    .map(([partId, partPairs]) => ({
      key: `${parentKey}::${partId}`,
      label: partPairs[0].partNumber,
      subLabel: partPairs[0].deviceFamily || partPairs[0].componentType,
      periodLabel,
      metrics: aggregateVarianceMetrics(partPairs),
      pairs: partPairs,
      children: [],
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function groupQuarterChildrenForAccount(
  yrPairs: ActualVsFunnelPair[],
  yrQuarters: string[],
  parentKey: string,
): AvfComparisonRow[] {
  return yrQuarters.map((q) => {
    const qPairs = yrPairs.filter((p) => p.period === q);
    return {
      key: `${parentKey}::${q}`,
      label: q,
      periodLabel: q,
      metrics: aggregateVarianceMetrics(qPairs),
      pairs: qPairs,
      children: [],
    };
  });
}

// ---------------------------------------------------------------------------
// 5 Annual KPI Cards for Actual vs Funnel (shared Base Year)
// ---------------------------------------------------------------------------

function makeYoYPctDelta(base: number | null, next: number | null): KpiDelta {
  if (base === null || next === null) {
    return { display: '—', direction: 'unavailable', tooltip: 'Incomplete data for YoY comparison' };
  }
  if (Math.abs(base) < 1e-12) {
    return { display: 'N/A', direction: 'unavailable', tooltip: 'Base year value is zero' };
  }
  const pct = ((next - base) / Math.abs(base)) * 100;
  const rounded = Math.round(pct * 10) / 10;
  return {
    display: `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}%`,
    direction: rounded > 0.05 ? 'up' : rounded < -0.05 ? 'down' : 'flat',
    tooltip: `(${next.toFixed(2)} - ${base.toFixed(2)}) / ${base.toFixed(2)}`,
  };
}

export interface AvfAnnualKpis {
  baseYear: number;
  nextYear: number;
  funnelRevenue: { base: number | null; next: number | null; yoy: KpiDelta };
  actualPartRevenue: { base: number | null; next: number | null; yoy: KpiDelta };
  priceProtection: { base: number | null; next: number | null }; // NO YoY
  matchedRevenueVariance: {
    base: number | null;
    next: number | null;
    basePct: number | null;
    nextPct: number | null;
  }; // NO YoY
  coverage: { base: ComparisonCoverageCounts; next: ComparisonCoverageCounts }; // NO YoY
}

export function computeAvfAnnualKpis(
  context: FunnelCalculationContext,
  actualSales: ActualSalesRecord[],
  priceProtection: PriceProtectionRecord[],
  baseYear: number,
): AvfAnnualKpis {
  const nextYear = baseYear + 1;
  const baseQs = [1, 2, 3, 4].map((q) => `${baseYear}-Q${q}`);
  const nextQs = [1, 2, 3, 4].map((q) => `${nextYear}-Q${q}`);

  const baseModel = buildActualVsFunnelModel(
    context,
    actualSales,
    priceProtection,
    baseQs,
    'Part Number',
    'Annual View',
    EMPTY_AVF_FILTERS,
  );
  const nextModel = buildActualVsFunnelModel(
    context,
    actualSales,
    priceProtection,
    nextQs,
    'Part Number',
    'Annual View',
    EMPTY_AVF_FILTERS,
  );

  const baseMetrics = aggregateVarianceMetrics(baseModel.pairs);
  const nextMetrics = aggregateVarianceMetrics(nextModel.pairs);

  return {
    baseYear,
    nextYear,
    funnelRevenue: {
      base: baseMetrics.funnelRevenueM,
      next: nextMetrics.funnelRevenueM,
      yoy: makeYoYPctDelta(baseMetrics.funnelRevenueM, nextMetrics.funnelRevenueM),
    },
    actualPartRevenue: {
      base: baseMetrics.actualRevenueM,
      next: nextMetrics.actualRevenueM,
      yoy: makeYoYPctDelta(baseMetrics.actualRevenueM, nextMetrics.actualRevenueM),
    },
    priceProtection: {
      base: baseModel.accountTotal.priceProtectionM,
      next: nextModel.accountTotal.priceProtectionM,
    },
    matchedRevenueVariance: {
      base: baseMetrics.revenueVarianceM,
      next: nextMetrics.revenueVarianceM,
      basePct: baseMetrics.revenueVariancePct,
      nextPct: nextMetrics.revenueVariancePct,
    },
    coverage: {
      base: baseMetrics.coverage,
      next: nextMetrics.coverage,
    },
  };
}

// ---------------------------------------------------------------------------
// Data Explorer helper for Project Devices (includes non-eligible devices)
// ---------------------------------------------------------------------------

export interface ExplorerProjectDeviceRow {
  BOMID: string;
  ProjectID: string;
  ProjectName: string;
  DRAMProcessNode: string;
  ModuleType: string;
  LifeCycle: string;
  PartID: string;
  PartNumber: string;
  VendorName: string;
  IsRambus: boolean;
  ComponentType: string;
  DeviceFamily: string;
  ComponentDemandGroup: string;
  QtyPerModule: number;
  DesignStatus: string;
  DesignStatusEffectiveQuarter: string;
  EligibleNow: boolean;
  EligibilityReason: string;
  DeviceComment: string;
}

export function buildExplorerProjectDevices(
  snapshot: DatabaseSnapshot,
  activeSnapshotId: string,
  checkQuarter: string,
): ExplorerProjectDeviceRow[] {
  const engine = createCalculationEngine({
    snapshotId: activeSnapshotId,
    projects: snapshot.projects,
    vendors: snapshot.vendors,
    parts: snapshot.parts,
    projectBom: snapshot.projectBom,
    statusHistory: snapshot.statusHistory,
    runRates: snapshot.runRates,
    marketShares: snapshot.marketShares,
    asps: snapshot.asps,
  });

  const prjById = new Map(snapshot.projects.map((p) => [p.ProjectID, p]));
  const partById = new Map(snapshot.parts.map((pt) => [pt.PartID, pt]));
  const vendorById = new Map(snapshot.vendors.map((v) => [v.VendorID, v]));

  return snapshot.projectBom.map((b) => {
    const prj = prjById.get(b.ProjectID);
    const part = partById.get(b.PartID);
    const vendor = part ? vendorById.get(part.VendorID) : undefined;
    const evalResult = engine.computeDeviceQuarter(b.BOMID, checkQuarter);
    return {
      BOMID: b.BOMID,
      ProjectID: b.ProjectID,
      ProjectName: prj?.ProjectName ?? b.ProjectID,
      DRAMProcessNode: prj?.DRAMProcessNode ?? '',
      ModuleType: prj?.ModuleType ?? '',
      LifeCycle: prj?.LifeCycle ?? '',
      PartID: b.PartID,
      PartNumber: part?.PartNumber ?? b.PartID,
      VendorName: vendor?.VendorName ?? '',
      IsRambus: Boolean(vendor?.IsRambus),
      ComponentType: part?.ComponentType ?? '',
      DeviceFamily: part?.DeviceFamily ?? '',
      ComponentDemandGroup: b.ComponentDemandGroup,
      QtyPerModule: b.QtyPerModule,
      DesignStatus: b.DesignStatus,
      DesignStatusEffectiveQuarter: b.DesignStatusEffectiveQuarter,
      EligibleNow: evalResult.isOverallEligible,
      EligibilityReason:
        evalResult.isOverallEligible
          ? 'Eligible'
          : evalResult.projectIneligibilityReason ?? evalResult.deviceIneligibilityReason ?? 'Non-eligible',
      DeviceComment: b.DeviceComment,
    };
  });
}
