import type {
  DatabaseSnapshot,
  FrozenSnapshotPayload,
  ProjectLifeCycle,
  SnapshotRecord,
} from '../db/types';
import {
  createCalculationEngine,
  isBomStatusEligible,
  isBomTransitionCrossingEligibility,
  parseQuarter,
  resolveDemandGroupKey,
  type FunnelCalculationContext,
} from './calculations';
import {
  formatDramProcessNodeDisplay,
  isValidDeviceDesignStatus,
  isValidProjectLifeCycle,
  normalizeTextKey,
} from '../utils/businessRules';

export function getKstCurrentYear(now: Date = new Date()): number {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
    }).format(now);
    const parsed = Number.parseInt(formatted, 10);
    if (Number.isFinite(parsed)) return parsed;
  } catch {
    // UTC+9 fallback
  }
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.getUTCFullYear();
}

export function getDefaultBaseYear(
  snapshot: SnapshotRecord | null | undefined,
  now: Date = new Date(),
): number {
  if (snapshot && snapshot.SnapshotStatus === 'Closed') {
    const m = /^(\d{4})-(\d{2})$/.exec((snapshot.SnapshotMonth ?? '').trim());
    if (m) {
      const y = Number.parseInt(m[1], 10);
      if (Number.isFinite(y)) return y;
    }
  }
  return getKstCurrentYear(now);
}

export function getNextSnapshotMonth(monthIso: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec((monthIso ?? '').trim());
  if (!m) {
    const now = new Date();
    const y = now.getUTCFullYear();
    const mo = now.getUTCMonth() + 2;
    return mo > 12 ? `${y + 1}-01` : `${y}-${String(mo).padStart(2, '0')}`;
  }
  let year = Number.parseInt(m[1], 10);
  let month = Number.parseInt(m[2], 10) + 1;
  if (month > 12) {
    year += 1;
    month = 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getYearQuarters(year: number): string[] {
  return [`${year}-Q1`, `${year}-Q2`, `${year}-Q3`, `${year}-Q4`];
}

export interface EffectiveSnapshotResolution {
  context: FunnelCalculationContext;
  snapshot: SnapshotRecord | null;
  isClosed: boolean;
  frozenRevisionId: string;
}

/**
 * Resolves the exact calculation context for a snapshot.
 * - For a Closed snapshot with a FrozenSnapshotRecord, uses the immutable frozen payload
 *   so future edits to the Current snapshot NEVER alter historical results.
 * - For the Current snapshot, uses live records scoped to that SnapshotID.
 */
export function resolveEffectiveSnapshotContext(
  db: DatabaseSnapshot,
  snapshotId: string | null | undefined,
): EffectiveSnapshotResolution {
  const targetSnap =
    (snapshotId ? db.snapshots.find((s) => s.SnapshotID === snapshotId) : undefined) ??
    db.snapshots.find((s) => s.SnapshotStatus === 'Current') ??
    db.snapshots[db.snapshots.length - 1] ??
    null;

  if (!targetSnap) {
    return {
      snapshot: null,
      isClosed: false,
      frozenRevisionId: '',
      context: {
        snapshotId: '__NONE__',
        projects: db.projects,
        vendors: db.vendors,
        parts: db.parts,
        projectBom: db.projectBom,
        statusHistory: db.statusHistory,
        runRates: db.runRates,
        marketShares: db.marketShares,
        asps: db.asps,
      },
    };
  }

  if (targetSnap.SnapshotStatus === 'Closed') {
    const frozen = (db.frozenSnapshots ?? []).find(
      (f) =>
        (targetSnap.FrozenRevisionID && f.FrozenRevisionID === targetSnap.FrozenRevisionID) ||
        f.SnapshotID === targetSnap.SnapshotID,
    );
    if (frozen) {
      try {
        const payload = JSON.parse(frozen.PayloadJSON) as FrozenSnapshotPayload;
        return {
          snapshot: targetSnap,
          isClosed: true,
          frozenRevisionId: frozen.FrozenRevisionID,
          context: {
            snapshotId: targetSnap.SnapshotID,
            projects: payload.projects ?? [],
            vendors: payload.vendors ?? [],
            parts: payload.parts ?? [],
            projectBom: payload.projectBom ?? [],
            statusHistory: payload.statusHistory ?? [],
            runRates: payload.runRates ?? [],
            marketShares: payload.marketShares ?? [],
            asps: payload.asps ?? [],
          },
        };
      } catch {
        // Fall through to read-only live scoped snapshot if JSON corrupted
      }
    }
    return {
      snapshot: targetSnap,
      isClosed: true,
      frozenRevisionId: targetSnap.FrozenRevisionID,
      context: {
        snapshotId: targetSnap.SnapshotID,
        projects: db.projects,
        vendors: db.vendors,
        parts: db.parts,
        projectBom: db.projectBom,
        statusHistory: db.statusHistory,
        runRates: db.runRates.filter((r) => r.SnapshotID === targetSnap.SnapshotID),
        marketShares: db.marketShares.filter((m) => m.SnapshotID === targetSnap.SnapshotID),
        asps: db.asps.filter((a) => a.SnapshotID === targetSnap.SnapshotID),
      },
    };
  }

  return {
    snapshot: targetSnap,
    isClosed: false,
    frozenRevisionId: '',
    context: {
      snapshotId: targetSnap.SnapshotID,
      projects: db.projects,
      vendors: db.vendors,
      parts: db.parts,
      projectBom: db.projectBom,
      statusHistory: db.statusHistory,
      runRates: db.runRates.filter((r) => r.SnapshotID === targetSnap.SnapshotID),
      marketShares: db.marketShares.filter((m) => m.SnapshotID === targetSnap.SnapshotID),
      asps: db.asps.filter((a) => a.SnapshotID === targetSnap.SnapshotID),
    },
  };
}

// ---------- Snapshot Closure Integrity Validation ----------

export interface IntegrityIssue {
  category: 'Orphaned ID' | 'Duplicate Key' | 'Status / History Inconsistency';
  entity: string;
  id: string;
  message: string;
}

export interface SnapshotIntegrityReport {
  valid: boolean;
  blockingErrors: IntegrityIssue[];
  checkedCounts: {
    projects: number;
    vendors: number;
    parts: number;
    bom: number;
    history: number;
    runRates: number;
    marketShares: number;
    asps: number;
  };
}

/**
 * Validates database integrity before closing the Current monthly snapshot.
 * Blocks closure on orphaned IDs, duplicate unique keys, or status/history inconsistencies.
 */
export function validateSnapshotIntegrity(
  db: DatabaseSnapshot,
  targetSnapshotId: string,
): SnapshotIntegrityReport {
  const errors: IntegrityIssue[] = [];

  const vendorIds = new Set(db.vendors.map((v) => v.VendorID));
  const partIds = new Set(db.parts.map((p) => p.PartID));
  const projectIds = new Set(db.projects.map((p) => p.ProjectID));
  const bomIds = new Set(db.projectBom.map((b) => b.BOMID));
  const snapshotIds = new Set(db.snapshots.map((s) => s.SnapshotID));
  const historyIds = new Set(db.statusHistory.map((h) => h.HistoryID));

  // 1. Duplicate vendor names (case-insensitive)
  const vendorNameSeen = new Set<string>();
  for (const v of db.vendors) {
    const key = normalizeTextKey(v.VendorName);
    if (vendorNameSeen.has(key)) {
      errors.push({
        category: 'Duplicate Key',
        entity: 'VENDORS',
        id: v.VendorID,
        message: `Duplicate VendorName "${v.VendorName}".`,
      });
    }
    vendorNameSeen.add(key);
  }

  // 2. Parts FK & duplicate key
  const partKeySeen = new Set<string>();
  for (const pt of db.parts) {
    if (!vendorIds.has(pt.VendorID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'PARTS',
        id: pt.PartID,
        message: `References missing VendorID "${pt.VendorID}".`,
      });
    }
    const key = `${pt.VendorID}::${normalizeTextKey(pt.PartNumber)}`;
    if (partKeySeen.has(key)) {
      errors.push({
        category: 'Duplicate Key',
        entity: 'PARTS',
        id: pt.PartID,
        message: `Duplicate VendorID + PartNumber "${pt.PartNumber}".`,
      });
    }
    partKeySeen.add(key);
  }

  // 3. Projects validation
  for (const prj of db.projects) {
    if (!isValidProjectLifeCycle(prj.LifeCycle)) {
      errors.push({
        category: 'Status / History Inconsistency',
        entity: 'PROJECTS',
        id: prj.ProjectID,
        message: `Invalid LifeCycle "${prj.LifeCycle}".`,
      });
    }
    if (prj.LifeCycle === 'Cancelled' && !parseQuarter(prj.LifeCycleEffectiveQuarter)) {
      errors.push({
        category: 'Status / History Inconsistency',
        entity: 'PROJECTS',
        id: prj.ProjectID,
        message: 'Cancelled project is missing canonical LifeCycleEffectiveQuarter.',
      });
    }
  }

  // 4. BOM FK, duplicate key & design status consistency
  const bomKeySeen = new Set<string>();
  for (const bom of db.projectBom) {
    if (!projectIds.has(bom.ProjectID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'PROJECT_BOM',
        id: bom.BOMID,
        message: `References missing ProjectID "${bom.ProjectID}".`,
      });
    }
    if (!partIds.has(bom.PartID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'PROJECT_BOM',
        id: bom.BOMID,
        message: `References missing PartID "${bom.PartID}".`,
      });
    }
    const key = `${bom.ProjectID}::${bom.PartID}`;
    if (bomKeySeen.has(key)) {
      errors.push({
        category: 'Duplicate Key',
        entity: 'PROJECT_BOM',
        id: bom.BOMID,
        message: `Duplicate ProjectID + PartID (${bom.ProjectID} / ${bom.PartID}).`,
      });
    }
    bomKeySeen.add(key);

    if (!isValidDeviceDesignStatus(bom.DesignStatus)) {
      errors.push({
        category: 'Status / History Inconsistency',
        entity: 'PROJECT_BOM',
        id: bom.BOMID,
        message: `Invalid DesignStatus "${bom.DesignStatus}".`,
      });
    }
  }

  // 5. STATUS_HISTORY consistency
  for (const h of db.statusHistory) {
    if (h.SupersedesHistoryID && !historyIds.has(h.SupersedesHistoryID)) {
      errors.push({
        category: 'Status / History Inconsistency',
        entity: 'STATUS_HISTORY',
        id: h.HistoryID,
        message: `SupersedesHistoryID "${h.SupersedesHistoryID}" does not exist.`,
      });
    }
    if (h.EntityType === 'Project' && !isValidProjectLifeCycle(h.NewStatus)) {
      errors.push({
        category: 'Status / History Inconsistency',
        entity: 'STATUS_HISTORY',
        id: h.HistoryID,
        message: `Invalid Project history status "${h.NewStatus}".`,
      });
    }
    if (h.EntityType === 'BOM' && !isValidDeviceDesignStatus(h.NewStatus)) {
      errors.push({
        category: 'Status / History Inconsistency',
        entity: 'STATUS_HISTORY',
        id: h.HistoryID,
        message: `Invalid BOM history status "${h.NewStatus}".`,
      });
    }
  }

  // 6. RUN_RATE scoped to target snapshot
  const scopedRr = db.runRates.filter((r) => r.SnapshotID === targetSnapshotId);
  const rrKeySeen = new Set<string>();
  for (const rr of scopedRr) {
    if (!snapshotIds.has(rr.SnapshotID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'RUN_RATE',
        id: rr.RunRateID,
        message: `References missing SnapshotID "${rr.SnapshotID}".`,
      });
    }
    if (!projectIds.has(rr.ProjectID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'RUN_RATE',
        id: rr.RunRateID,
        message: `References missing ProjectID "${rr.ProjectID}".`,
      });
    }
    const key = `${rr.SnapshotID}::${rr.ProjectID}::${rr.ProductionPeriod}`;
    if (rrKeySeen.has(key)) {
      errors.push({
        category: 'Duplicate Key',
        entity: 'RUN_RATE',
        id: rr.RunRateID,
        message: `Duplicate Run Rate key (${rr.ProjectID} / ${rr.ProductionPeriod}).`,
      });
    }
    rrKeySeen.add(key);
  }

  // 7. MARKET_SHARE scoped to target snapshot
  const scopedMs = db.marketShares.filter((m) => m.SnapshotID === targetSnapshotId);
  const msKeySeen = new Set<string>();
  for (const ms of scopedMs) {
    if (!snapshotIds.has(ms.SnapshotID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'MARKET_SHARE',
        id: ms.MarketShareID,
        message: `References missing SnapshotID "${ms.SnapshotID}".`,
      });
    }
    if (!bomIds.has(ms.BOMID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'MARKET_SHARE',
        id: ms.MarketShareID,
        message: `References missing BOMID "${ms.BOMID}".`,
      });
    }
    const key = `${ms.SnapshotID}::${ms.BOMID}::${ms.ProductionPeriod}`;
    if (msKeySeen.has(key)) {
      errors.push({
        category: 'Duplicate Key',
        entity: 'MARKET_SHARE',
        id: ms.MarketShareID,
        message: `Duplicate Market Share key (${ms.BOMID} / ${ms.ProductionPeriod}).`,
      });
    }
    msKeySeen.add(key);
  }

  // 8. ASP scoped to target snapshot
  const scopedAsp = db.asps.filter((a) => a.SnapshotID === targetSnapshotId);
  const aspKeySeen = new Set<string>();
  for (const asp of scopedAsp) {
    if (!snapshotIds.has(asp.SnapshotID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'ASP',
        id: asp.ASPID,
        message: `References missing SnapshotID "${asp.SnapshotID}".`,
      });
    }
    if (!partIds.has(asp.PartID)) {
      errors.push({
        category: 'Orphaned ID',
        entity: 'ASP',
        id: asp.ASPID,
        message: `References missing PartID "${asp.PartID}".`,
      });
    }
    const key = `${asp.SnapshotID}::${asp.PartID}::${asp.ProductionPeriod}`;
    if (aspKeySeen.has(key)) {
      errors.push({
        category: 'Duplicate Key',
        entity: 'ASP',
        id: asp.ASPID,
        message: `Duplicate ASP key (${asp.PartID} / ${asp.ProductionPeriod}).`,
      });
    }
    aspKeySeen.add(key);
  }

  return {
    valid: errors.length === 0,
    blockingErrors: errors,
    checkedCounts: {
      projects: db.projects.length,
      vendors: db.vendors.length,
      parts: db.parts.length,
      bom: db.projectBom.length,
      history: db.statusHistory.length,
      runRates: scopedRr.length,
      marketShares: scopedMs.length,
      asps: scopedAsp.length,
    },
  };
}

// ---------- Data Completeness Engine ----------

export type CompletenessSeverity = 'Error' | 'Warning' | 'Info';

export type CompletenessIssueType =
  | 'Missing Eligible Run Rate'
  | 'Missing Eligible Market Share'
  | 'Missing Applicable ASP'
  | 'M/S Allocation Mismatch'
  | 'Missing Design Status'
  | 'Missing Effective Quarter'
  | 'Conflicting QtyPerModule'
  | 'Excluded Period Run Rate';

export interface CompletenessIssue {
  id: string;
  severity: CompletenessSeverity;
  issueType: CompletenessIssueType;
  projectId: string;
  projectName: string;
  bomId: string;
  partId: string;
  partNumber: string;
  demandGroup: string;
  quarter: string;
  storedValue: string;
  reason: string;
  detail: string;
}

export interface AnnualCompletenessStats {
  year: number;
  completedRows: number;
  requiredRows: number;
  pct: number | null;
  isComplete: boolean;
}

export function computeAnnualCompletenessStats(
  ctx: FunnelCalculationContext,
  year: number,
): AnnualCompletenessStats {
  const quarters = getYearQuarters(year);
  const engine = createCalculationEngine(ctx);
  let required = 0;
  let completed = 0;
  const partAspChecked = new Set<string>();

  for (const q of quarters) {
    for (const prj of ctx.projects) {
      const prjElig = engine.getProjectEligibility(prj.ProjectID, q);
      if (!prjElig.eligible) continue;

      const projectBoms = ctx.projectBom.filter((b) => b.ProjectID === prj.ProjectID);
      const eligibleBoms = projectBoms.filter(
        (b) => engine.getBomEligibility(b.BOMID, q).eligible,
      );

      // Required Run Rate for every eligible project that has BOM lines (or any eligible project)
      if (projectBoms.length > 0 || eligibleBoms.length > 0) {
        required += 1;
        const rr = engine.getRunRateRecord(prj.ProjectID, q);
        if (rr && rr.RunRateMu !== null) completed += 1;
      }

      // Required Market Share + ASP for every eligible BOM line
      for (const bom of eligibleBoms) {
        required += 1;
        const ms = engine.getMarketShareRecord(bom.BOMID, q);
        if (ms && ms.MarketShare !== null) completed += 1;

        const aspKey = `${bom.PartID}::${q}`;
        if (!partAspChecked.has(aspKey)) {
          partAspChecked.add(aspKey);
          required += 1;
          const asp = engine.getAspRecord(bom.PartID, q);
          if (asp && asp.ASPUSD !== null) completed += 1;
        }
      }
    }
  }

  return {
    year,
    completedRows: completed,
    requiredRows: required,
    pct: required > 0 ? (completed / required) * 100 : null,
    isComplete: required > 0 && completed === required,
  };
}

export function computeDataCompleteness(
  ctx: FunnelCalculationContext,
  quarters: string[],
): CompletenessIssue[] {
  const issues: CompletenessIssue[] = [];
  const engine = createCalculationEngine(ctx);
  const partById = new Map(ctx.parts.map((p) => [p.PartID, p]));
  const projectById = new Map(ctx.projects.map((p) => [p.ProjectID, p]));
  const bomsByProject = new Map<string, typeof ctx.projectBom>();
  const demandGroupsByProject = new Map<string, Set<string>>();

  for (const bom of ctx.projectBom) {
    const arr = bomsByProject.get(bom.ProjectID) ?? [];
    arr.push(bom);
    bomsByProject.set(bom.ProjectID, arr);

    const gSet = demandGroupsByProject.get(bom.ProjectID) ?? new Set<string>();
    gSet.add(resolveDemandGroupKey(bom, partById.get(bom.PartID)));
    demandGroupsByProject.set(bom.ProjectID, gSet);
  }

  // 1. Structural BOM & Project metadata checks
  for (const prj of ctx.projects) {
    if (prj.LifeCycle === 'Cancelled' && !parseQuarter(prj.LifeCycleEffectiveQuarter)) {
      issues.push({
        id: `meq-prj-${prj.ProjectID}`,
        severity: 'Warning',
        issueType: 'Missing Effective Quarter',
        projectId: prj.ProjectID,
        projectName: prj.ProjectName,
        bomId: '',
        partId: '',
        partNumber: '',
        demandGroup: '',
        quarter: '',
        storedValue: '',
        reason: 'Project Cancelled',
        detail: 'Cancelled project requires canonical LifeCycleEffectiveQuarter (YYYY-Q#).',
      });
    }
  }

  for (const bom of ctx.projectBom) {
    const prj = projectById.get(bom.ProjectID);
    const part = partById.get(bom.PartID);
    const rawStatus = (bom.DesignStatus ?? '').trim();

    if (!rawStatus || !isValidDeviceDesignStatus(rawStatus)) {
      issues.push({
        id: `mds-${bom.BOMID}`,
        severity: 'Error',
        issueType: 'Missing Design Status',
        projectId: bom.ProjectID,
        projectName: prj?.ProjectName ?? bom.ProjectID,
        bomId: bom.BOMID,
        partId: bom.PartID,
        partNumber: part?.PartNumber ?? bom.PartID,
        demandGroup: resolveDemandGroupKey(bom, part),
        quarter: '',
        storedValue: rawStatus || 'Blank',
        reason: 'Design Status Not Set',
        detail: 'BOM device has no valid Design Status assigned.',
      });
    } else if (rawStatus !== 'Not Started' && !parseQuarter(bom.DesignStatusEffectiveQuarter)) {
      issues.push({
        id: `meq-bom-${bom.BOMID}`,
        severity: 'Warning',
        issueType: 'Missing Effective Quarter',
        projectId: bom.ProjectID,
        projectName: prj?.ProjectName ?? bom.ProjectID,
        bomId: bom.BOMID,
        partId: bom.PartID,
        partNumber: part?.PartNumber ?? bom.PartID,
        demandGroup: resolveDemandGroupKey(bom, part),
        quarter: '',
        storedValue: rawStatus,
        reason: 'Missing Effective Quarter',
        detail: `Device status "${rawStatus}" is missing DesignStatusEffectiveQuarter (YYYY-Q#).`,
      });
    } else {
      // Check history transitions crossing eligibility without EffectiveQuarter
      const crossedWithoutQ = ctx.statusHistory.some(
        (h) =>
          h.EntityType === 'BOM' &&
          h.EntityID === bom.BOMID &&
          isBomTransitionCrossingEligibility(h.PreviousStatus, h.NewStatus) &&
          !parseQuarter(h.EffectiveQuarter),
      );
      if (crossedWithoutQ) {
        issues.push({
          id: `meq-hist-${bom.BOMID}`,
          severity: 'Error',
          issueType: 'Missing Effective Quarter',
          projectId: bom.ProjectID,
          projectName: prj?.ProjectName ?? bom.ProjectID,
          bomId: bom.BOMID,
          partId: bom.PartID,
          partNumber: part?.PartNumber ?? bom.PartID,
          demandGroup: resolveDemandGroupKey(bom, part),
          quarter: '',
          storedValue: rawStatus,
          reason: 'Eligibility transition missing quarter',
          detail: 'Status history crosses eligible/non-eligible group without an EffectiveQuarter.',
        });
      }
    }
  }

  // 2. Conflicting QtyPerModule within same ProjectID + ComponentDemandGroup
  for (const [projectId, groups] of demandGroupsByProject.entries()) {
    const prj = projectById.get(projectId);
    const prjBoms = bomsByProject.get(projectId) ?? [];
    for (const grp of groups) {
      const grpBoms = prjBoms.filter(
        (b) => resolveDemandGroupKey(b, partById.get(b.PartID)) === grp,
      );
      const distinct = Array.from(new Set(grpBoms.map((b) => b.QtyPerModule))).sort((a, b) => a - b);
      if (distinct.length > 1) {
        issues.push({
          id: `qty-${projectId}-${grp}`,
          severity: 'Error',
          issueType: 'Conflicting QtyPerModule',
          projectId,
          projectName: prj?.ProjectName ?? projectId,
          bomId: grpBoms.map((b) => b.BOMID).join(', '),
          partId: '',
          partNumber: '',
          demandGroup: grp,
          quarter: 'All',
          storedValue: distinct.join(' vs '),
          reason: 'TAM cannot be deduplicated',
          detail: `${grp} demand group has conflicting QtyPerModule values (${distinct.join(', ')}).`,
        });
      }
    }
  }

  // 3. Quarter-by-quarter completeness & excluded-period non-zero Run Rate checks
  const reportedAspMissing = new Set<string>();

  for (const q of quarters) {
    for (const prj of ctx.projects) {
      const prjElig = engine.getProjectEligibility(prj.ProjectID, q);
      const rrRec = engine.getRunRateRecord(prj.ProjectID, q);
      const rrVal = rrRec?.RunRateMu ?? null;
      const prjBoms = bomsByProject.get(prj.ProjectID) ?? [];
      const eligibleBoms = prjBoms.filter((b) => engine.getBomEligibility(b.BOMID, q).eligible);

      // Excluded period with stored non-zero Run Rate
      if (!prjElig.eligible && rrVal !== null && rrVal !== 0) {
        issues.push({
          id: `excl-rr-${prj.ProjectID}-${q}`,
          severity: 'Info',
          issueType: 'Excluded Period Run Rate',
          projectId: prj.ProjectID,
          projectName: prj.ProjectName,
          bomId: '',
          partId: '',
          partNumber: '',
          demandGroup: '',
          quarter: q,
          storedValue: `${rrVal.toFixed(2)} Mu`,
          reason: prjElig.reason ?? 'Project Cancelled',
          detail: `Non-zero Run Rate (${rrVal.toFixed(2)} Mu) is preserved in DB but excluded from calculations.`,
        });
        continue;
      }

      // Eligible project with non-zero Run Rate where ALL BOM devices are excluded
      if (prjElig.eligible && rrVal !== null && rrVal !== 0 && prjBoms.length > 0 && eligibleBoms.length === 0) {
        const statuses = prjBoms.map((b) => engine.getBomEligibility(b.BOMID, q).effectiveDesignStatus);
        let exactReason = 'Device Not Started';
        if (statuses.some((s) => !s || !isValidDeviceDesignStatus(s))) {
          exactReason = 'Design Status Not Set';
        } else if (statuses.every((s) => s === 'Dropped')) {
          exactReason = 'Device Dropped';
        } else if (statuses.every((s) => s === 'EOL')) {
          exactReason = 'Device EOL';
        } else if (statuses.every((s) => s === 'Not Started')) {
          exactReason = 'Device Not Started';
        } else if (statuses.includes('Dropped')) {
          exactReason = 'Device Dropped';
        } else if (statuses.includes('EOL')) {
          exactReason = 'Device EOL';
        }
        issues.push({
          id: `excl-dev-rr-${prj.ProjectID}-${q}`,
          severity: 'Info',
          issueType: 'Excluded Period Run Rate',
          projectId: prj.ProjectID,
          projectName: prj.ProjectName,
          bomId: '',
          partId: '',
          partNumber: '',
          demandGroup: '',
          quarter: q,
          storedValue: `${rrVal.toFixed(2)} Mu`,
          reason: exactReason,
          detail: `Run Rate (${rrVal.toFixed(2)} Mu) entered for ${q}, but all ${prjBoms.length} BOM device(s) are ineligible (${Array.from(new Set(statuses)).join(', ')}).`,
        });
      }

      if (!prjElig.eligible) continue;

      // Missing eligible Run Rate
      if (rrVal === null) {
        if (eligibleBoms.length > 0) {
          issues.push({
            id: `mrr-${prj.ProjectID}-${q}`,
            severity: 'Error',
            issueType: 'Missing Eligible Run Rate',
            projectId: prj.ProjectID,
            projectName: prj.ProjectName,
            bomId: '',
            partId: '',
            partNumber: '',
            demandGroup: '',
            quarter: q,
            storedValue: 'Blank',
            reason: `${eligibleBoms.length} eligible BOM device(s)`,
            detail: `Eligible project with active BOM devices has no Run Rate forecast for ${q}.`,
          });
        } else if (prj.CurrentMPStart && q >= prj.CurrentMPStart) {
          issues.push({
            id: `mrr-w-${prj.ProjectID}-${q}`,
            severity: 'Warning',
            issueType: 'Missing Eligible Run Rate',
            projectId: prj.ProjectID,
            projectName: prj.ProjectName,
            bomId: '',
            partId: '',
            partNumber: '',
            demandGroup: '',
            quarter: q,
            storedValue: 'Blank',
            reason: 'On or after MP Start',
            detail: `Project is at/past Current MP Start (${prj.CurrentMPStart}) with blank Run Rate in ${q}.`,
          });
        }
      }

      // Check demand group M/S allocation mismatch
      const groups = Array.from(demandGroupsByProject.get(prj.ProjectID) ?? []);
      for (const grp of groups) {
        const dg = engine.computeDemandGroupQuarter(prj.ProjectID, grp, q);
        if (dg.hasOverAllocationWarning) {
          issues.push({
            id: `ms-over-${prj.ProjectID}-${grp}-${q}`,
            severity: 'Error',
            issueType: 'M/S Allocation Mismatch',
            projectId: prj.ProjectID,
            projectName: prj.ProjectName,
            bomId: '',
            partId: '',
            partNumber: '',
            demandGroup: grp,
            quarter: q,
            storedValue: `${(dg.allocatedShareSum * 100).toFixed(1)}%`,
            reason: 'Over-allocated (>100%)',
            detail: `Eligible Market Share sum exceeds 100% for ${grp} in ${q}.`,
          });
        } else if (dg.hasIncompleteAllocationWarning) {
          issues.push({
            id: `ms-inc-${prj.ProjectID}-${grp}-${q}`,
            severity: 'Warning',
            issueType: 'M/S Allocation Mismatch',
            projectId: prj.ProjectID,
            projectName: prj.ProjectName,
            bomId: '',
            partId: '',
            partNumber: '',
            demandGroup: grp,
            quarter: q,
            storedValue: `${(dg.allocatedShareSum * 100).toFixed(1)}%`,
            reason: 'Incomplete allocation (<100%)',
            detail: `Eligible Market Share sums to ${(dg.allocatedShareSum * 100).toFixed(1)}% for ${grp} in ${q}. Shares are not auto-redistributed.`,
          });
        }
      }

      // Missing eligible Market Share & missing applicable ASP
      for (const bom of eligibleBoms) {
        const part = partById.get(bom.PartID);
        const demandGroup = resolveDemandGroupKey(bom, part);
        const msRec = engine.getMarketShareRecord(bom.BOMID, q);
        const msVal = msRec?.MarketShare ?? null;
        if (msVal === null) {
          issues.push({
            id: `mms-${bom.BOMID}-${q}`,
            severity: rrVal !== null && rrVal > 0 ? 'Error' : 'Warning',
            issueType: 'Missing Eligible Market Share',
            projectId: prj.ProjectID,
            projectName: prj.ProjectName,
            bomId: bom.BOMID,
            partId: bom.PartID,
            partNumber: part?.PartNumber ?? bom.PartID,
            demandGroup,
            quarter: q,
            storedValue: 'Blank',
            reason: rrVal !== null && rrVal > 0 ? `Run Rate ${rrVal.toFixed(2)} Mu active` : 'Eligible device',
            detail: `Eligible BOM device ${part?.PartNumber ?? bom.PartID} has blank Market Share in ${q}.`,
          });
        }

        const aspRec = engine.getAspRecord(bom.PartID, q);
        const aspVal = aspRec?.ASPUSD ?? null;
        const aspKey = `${bom.PartID}::${q}`;
        if (aspVal === null && !reportedAspMissing.has(aspKey)) {
          reportedAspMissing.add(aspKey);
          issues.push({
            id: `masp-${bom.PartID}-${q}`,
            severity: rrVal !== null && rrVal > 0 && msVal !== null && msVal > 0 ? 'Error' : 'Warning',
            issueType: 'Missing Applicable ASP',
            projectId: prj.ProjectID,
            projectName: prj.ProjectName,
            bomId: bom.BOMID,
            partId: bom.PartID,
            partNumber: part?.PartNumber ?? bom.PartID,
            demandGroup,
            quarter: q,
            storedValue: 'Blank',
            reason: 'Missing global Part ASP',
            detail: `Part ${part?.PartNumber ?? bom.PartID} has no global ASP (USD/unit) entered for ${q}.`,
          });
        }
      }
    }
  }

  // Sort Error -> Warning -> Info, then Quarter -> ProjectID
  const sevOrder: Record<CompletenessSeverity, number> = { Error: 0, Warning: 1, Info: 2 };
  return issues.sort((a, b) => {
    const sDiff = sevOrder[a.severity] - sevOrder[b.severity];
    if (sDiff !== 0) return sDiff;
    const qDiff = (a.quarter || '0000').localeCompare(b.quarter || '0000');
    if (qDiff !== 0) return qDiff;
    return a.projectId.localeCompare(b.projectId);
  });
}

// ---------- Outlook Filtering, Grouping, KPIs, Chart & Drill-Down ----------

export type OutlookDimension =
  | 'Project'
  | 'Memory Generation'
  | 'Speed'
  | 'DRAM Process Node'
  | 'Module Type'
  | 'Platform'
  | 'Remark'
  | 'Component Type'
  | 'Device Family'
  | 'Vendor'
  | 'Part Number'
  | 'Life Cycle';

export const OUTLOOK_DIMENSIONS: readonly OutlookDimension[] = [
  'Component Type',
  'Device Family',
  'Part Number',
  'DRAM Process Node',
  'Project',
  'Memory Generation',
  'Speed',
  'Module Type',
  'Platform',
  'Remark',
  'Vendor',
  'Life Cycle',
] as const;

export type ChartGroupDimension =
  | 'Component Type'
  | 'Device Family'
  | 'Part Number'
  | 'DRAM Process Node';

export const CHART_GROUP_DIMENSIONS: readonly ChartGroupDimension[] = [
  'Component Type',
  'Device Family',
  'Part Number',
  'DRAM Process Node',
] as const;

export interface OutlookFilters {
  customer: string;
  memoryGeneration: string;
  speed: string;
  dramProcessNode: string;
  moduleType: string;
  platform: string;
  remark: string;
  projectId: string;
  lifeCycle: ProjectLifeCycle | '';
  componentType: string;
  deviceFamily: string;
  vendorId: string;
  partNumber: string;
  startQuarter: string;
  endQuarter: string;
}

export const EMPTY_OUTLOOK_FILTERS: Omit<OutlookFilters, 'startQuarter' | 'endQuarter'> = {
  customer: '',
  memoryGeneration: '',
  speed: '',
  dramProcessNode: '',
  moduleType: '',
  platform: '',
  remark: '',
  projectId: '',
  lifeCycle: '',
  componentType: '',
  deviceFamily: '',
  vendorId: '',
  partNumber: '',
};

export interface OutlookLineQuarter {
  quarter: string;
  isOverallEligible: boolean;
  isRambus: boolean;
  runRateMu: number | null;
  qtyPerModule: number;
  hasQtyConflict: boolean;
  /** Physical deduplicated Component TAM for (ProjectID, DemandGroup, Quarter) */
  componentTamMu: number | null;
  /** Deduplication key for TAM rollups across any grouping */
  tamDedupeKey: string;
  marketShare: number | null;
  deviceSomMu: number | null;
  rambusSomMu: number | null;
  aspUsd: number | null;
  rambusRevenueM: number | null;
  totalRevenueM: number | null;
  validRambusUnitsForAsp: number;
  projectIneligibilityReason: string | null;
  deviceIneligibilityReason: string | null;
}

export interface OutlookDetailRow {
  bomId: string;
  projectId: string;
  projectName: string;
  customer: string;
  memoryGeneration: string;
  speed: string;
  dramProcessNode: string;
  dramProcessNodeLabel: string;
  moduleType: string;
  platform: string;
  remark: string;
  lifeCycle: ProjectLifeCycle;
  partId: string;
  partNumber: string;
  componentType: string;
  deviceFamily: string;
  vendorId: string;
  vendorName: string;
  isRambus: boolean;
  demandGroup: string;
  qtyPerModule: number;
  byQuarter: Record<string, OutlookLineQuarter>;
}

export function getDimensionValue(row: OutlookDetailRow, dim: OutlookDimension): string {
  switch (dim) {
    case 'Project':
      return `${row.projectId} · ${row.projectName}`;
    case 'Memory Generation':
      return row.memoryGeneration || 'Unspecified';
    case 'Speed':
      return row.speed ? `${row.speed} MT/s` : 'Unspecified';
    case 'DRAM Process Node':
      return row.dramProcessNodeLabel || 'Unspecified';
    case 'Module Type':
      return row.moduleType || 'Unspecified';
    case 'Platform':
      return row.platform || 'Unspecified';
    case 'Remark':
      return row.remark || 'Unspecified';
    case 'Component Type':
      return row.componentType || 'Unspecified';
    case 'Device Family':
      return row.deviceFamily || 'Unspecified';
    case 'Vendor':
      return row.vendorName || 'Unspecified';
    case 'Part Number':
      return row.partNumber || 'Unspecified';
    case 'Life Cycle':
      return row.lifeCycle || 'Unspecified';
  }
}

export function buildOutlookRows(
  ctx: FunnelCalculationContext,
  quarters: string[],
  filters?: Partial<OutlookFilters>,
): OutlookDetailRow[] {
  const engine = createCalculationEngine(ctx);
  const projectById = new Map(ctx.projects.map((p) => [p.ProjectID, p]));
  const partById = new Map(ctx.parts.map((p) => [p.PartID, p]));
  const vendorById = new Map(ctx.vendors.map((v) => [v.VendorID, v]));

  const rows: OutlookDetailRow[] = [];

  for (const bom of ctx.projectBom) {
    const prj = projectById.get(bom.ProjectID);
    const part = partById.get(bom.PartID);
    const vendor = part ? vendorById.get(part.VendorID) : undefined;
    if (!prj || !part) continue;

    if (filters) {
      if (filters.customer && prj.Customer !== filters.customer) continue;
      if (filters.memoryGeneration && prj.MemoryGeneration !== filters.memoryGeneration) continue;
      if (filters.speed && prj.Speed !== filters.speed) continue;
      if (filters.dramProcessNode) {
        if (filters.dramProcessNode === '__BLANK__' && prj.DRAMProcessNode !== '') continue;
        if (filters.dramProcessNode !== '__BLANK__' && prj.DRAMProcessNode !== filters.dramProcessNode) {
          continue;
        }
      }
      if (filters.moduleType && prj.ModuleType !== filters.moduleType) continue;
      if (filters.platform && prj.Platform !== filters.platform) continue;
      if (filters.remark) {
        if (filters.remark === '__BLANK__' && prj.Remark !== '') continue;
        if (filters.remark !== '__BLANK__' && prj.Remark !== filters.remark) continue;
      }
      if (filters.projectId && prj.ProjectID !== filters.projectId) continue;
      if (filters.lifeCycle && prj.LifeCycle !== filters.lifeCycle) continue;
      if (filters.componentType && part.ComponentType !== filters.componentType) continue;
      if (filters.deviceFamily && part.DeviceFamily !== filters.deviceFamily) continue;
      if (filters.vendorId && part.VendorID !== filters.vendorId) continue;
      if (
        filters.partNumber &&
        !part.PartNumber.toLowerCase().includes(filters.partNumber.trim().toLowerCase())
      ) {
        continue;
      }
    }

    const demandGroup = resolveDemandGroupKey(bom, part);
    const byQuarter: Record<string, OutlookLineQuarter> = {};
    for (const q of quarters) {
      const dm = engine.computeDeviceQuarter(bom.BOMID, q);
      const dg = engine.computeDemandGroupQuarter(prj.ProjectID, demandGroup, q);
      const isRambus = Boolean(vendor?.IsRambus);
      const rambusSomMu = isRambus && dm.deviceSomMu !== null ? dm.deviceSomMu : null;
      const rambusRevenueM = isRambus && dm.revenueM !== null ? dm.revenueM : null;
      const validRambusUnitsForAsp =
        isRambus && dm.deviceSomMu !== null && dm.aspUsd !== null ? dm.deviceSomMu : 0;

      byQuarter[q] = {
        quarter: q,
        isOverallEligible: dm.isOverallEligible,
        isRambus,
        runRateMu: dg.runRateMu,
        qtyPerModule: bom.QtyPerModule,
        hasQtyConflict: dg.hasQtyConflict,
        componentTamMu: dm.componentTamMu,
        tamDedupeKey: `${prj.ProjectID}::${demandGroup}::${q}`,
        marketShare: dm.effectiveMarketShare,
        deviceSomMu: dm.deviceSomMu,
        rambusSomMu,
        aspUsd: dm.aspUsd,
        rambusRevenueM,
        totalRevenueM: dm.revenueM,
        validRambusUnitsForAsp,
        projectIneligibilityReason: dm.projectIneligibilityReason,
        deviceIneligibilityReason: dm.deviceIneligibilityReason,
      };
    }

    rows.push({
      bomId: bom.BOMID,
      projectId: prj.ProjectID,
      projectName: prj.ProjectName,
      customer: prj.Customer,
      memoryGeneration: prj.MemoryGeneration,
      speed: prj.Speed,
      dramProcessNode: prj.DRAMProcessNode,
      dramProcessNodeLabel: prj.DRAMProcessNode
        ? formatDramProcessNodeDisplay(prj.DRAMProcessNode)
        : 'Unspecified',
      moduleType: prj.ModuleType,
      platform: prj.Platform,
      remark: prj.Remark,
      lifeCycle: prj.LifeCycle,
      partId: part.PartID,
      partNumber: part.PartNumber,
      componentType: part.ComponentType,
      deviceFamily: part.DeviceFamily,
      vendorId: part.VendorID,
      vendorName: vendor?.VendorName ?? part.VendorID,
      isRambus: Boolean(vendor?.IsRambus),
      demandGroup,
      qtyPerModule: bom.QtyPerModule,
      byQuarter,
    });
  }

  return rows;
}

export interface AggregatedMetrics {
  rambusRevenueM: number | null;
  totalRevenueM: number | null;
  rambusSomMu: number | null;
  deduplicatedTamMu: number | null;
  weightedRambusMs: number | null;
  weightedRambusAsp: number | null;
  validRambusUnitsForAsp: number;
  populatedQuartersCount: number;
}

/**
 * Aggregates rows across the specified quarters with strict TAM deduplication
 * (never double-counting the same ProjectID + ComponentDemandGroup + Quarter)
 * and true volume-weighted M/S and ASP.
 */
export function aggregateOutlookMetrics(
  rows: OutlookDetailRow[],
  quarters: string[],
): AggregatedMetrics {
  const tamSeen = new Map<string, number>();
  let rbRevSum = 0;
  let hasRbRev = false;
  let totalRevSum = 0;
  let hasTotalRev = false;
  let rbSomSum = 0;
  let hasRbSom = false;
  let rbUnitsForAsp = 0;
  const populatedQuarters = new Set<string>();

  for (const q of quarters) {
    let qHasAny = false;
    for (const row of rows) {
      const cell = row.byQuarter[q];
      if (!cell || !cell.isOverallEligible) continue;

      if (cell.componentTamMu !== null && !tamSeen.has(cell.tamDedupeKey)) {
        tamSeen.set(cell.tamDedupeKey, cell.componentTamMu);
      }
      if (cell.rambusSomMu !== null) {
        rbSomSum += cell.rambusSomMu;
        hasRbSom = true;
        qHasAny = true;
      }
      if (cell.rambusRevenueM !== null) {
        rbRevSum += cell.rambusRevenueM;
        hasRbRev = true;
        qHasAny = true;
      }
      if (cell.totalRevenueM !== null) {
        totalRevSum += cell.totalRevenueM;
        hasTotalRev = true;
      }
      if (cell.validRambusUnitsForAsp > 0) {
        rbUnitsForAsp += cell.validRambusUnitsForAsp;
      }
    }
    if (qHasAny) populatedQuarters.add(q);
  }

  let tamSum = 0;
  const hasTam = tamSeen.size > 0;
  for (const val of tamSeen.values()) tamSum += val;

  return {
    rambusRevenueM: hasRbRev ? rbRevSum : null,
    totalRevenueM: hasTotalRev ? totalRevSum : null,
    rambusSomMu: hasRbSom ? rbSomSum : null,
    deduplicatedTamMu: hasTam ? tamSum : null,
    weightedRambusMs: hasTam && tamSum > 0 && hasRbSom ? rbSomSum / tamSum : null,
    weightedRambusAsp: hasRbRev && rbUnitsForAsp > 0 ? rbRevSum / rbUnitsForAsp : null,
    validRambusUnitsForAsp: rbUnitsForAsp,
    populatedQuartersCount: populatedQuarters.size,
  };
}

export interface KpiDelta {
  display: string;
  direction: 'up' | 'down' | 'flat' | 'unavailable';
  tooltip: string;
}

export interface AnnualKpiSet {
  baseYear: number;
  nextYear: number;
  rambusRevenue: {
    base: number | null;
    next: number | null;
    baseQuarters: number;
    nextQuarters: number;
    yoy: KpiDelta;
  };
  rambusSom: {
    base: number | null;
    next: number | null;
    baseQuarters: number;
    nextQuarters: number;
    yoy: KpiDelta;
  };
  componentTam: {
    base: number | null;
    next: number | null;
    baseQuarters: number;
    nextQuarters: number;
    yoy: KpiDelta;
  };
  weightedRambusMs: {
    base: number | null;
    next: number | null;
    baseQuarters: number;
    nextQuarters: number;
    deltaPp: KpiDelta;
  };
  dataCompleteness: {
    base: AnnualCompletenessStats;
    next: AnnualCompletenessStats;
  };
}

function computeYoYPercent(
  baseVal: number | null,
  nextVal: number | null,
  baseQ: number,
  nextQ: number,
  baseYear: number,
  nextYear: number,
): KpiDelta {
  if (baseVal === null || nextVal === null) {
    const missingYear = baseVal === null && nextVal === null
      ? `${baseYear} & ${nextYear}`
      : baseVal === null
        ? String(baseYear)
        : String(nextYear);
    return {
      display: '—',
      direction: 'unavailable',
      tooltip: `Unavailable data for ${missingYear}; YoY % not shown.`,
    };
  }
  if (baseQ < 4 || nextQ < 4) {
    return {
      display: '—',
      direction: 'unavailable',
      tooltip: `Partial year coverage (${baseYear}: ${baseQ}/4 qtrs, ${nextYear}: ${nextQ}/4 qtrs); YoY % suppressed.`,
    };
  }
  if (baseVal === 0) {
    return {
      display: '—',
      direction: 'unavailable',
      tooltip: `${baseYear} base value is 0; YoY % cannot be divided by zero.`,
    };
  }
  const pct = ((nextVal - baseVal) / baseVal) * 100;
  const sign = pct > 0.0001 ? '+' : '';
  return {
    display: `${sign}${pct.toFixed(1)}%`,
    direction: pct > 0.05 ? 'up' : pct < -0.05 ? 'down' : 'flat',
    tooltip: `Full 4-quarter comparison (${baseYear} → ${nextYear}).`,
  };
}

function computePpDelta(
  baseVal: number | null,
  nextVal: number | null,
  baseQ: number,
  nextQ: number,
  baseYear: number,
  nextYear: number,
): KpiDelta {
  if (baseVal === null || nextVal === null) {
    return {
      display: '—',
      direction: 'unavailable',
      tooltip: 'Weighted M/S unavailable for one or both years.',
    };
  }
  if (baseQ < 4 || nextQ < 4) {
    return {
      display: '—',
      direction: 'unavailable',
      tooltip: `Partial year coverage (${baseYear}: ${baseQ}/4 qtrs, ${nextYear}: ${nextQ}/4 qtrs); pp delta suppressed.`,
    };
  }
  const pp = (nextVal - baseVal) * 100;
  const sign = pp > 0.0001 ? '+' : '';
  return {
    display: `${sign}${pp.toFixed(1)} pp`,
    direction: pp > 0.05 ? 'up' : pp < -0.05 ? 'down' : 'flat',
    tooltip: `${(baseVal * 100).toFixed(1)}% → ${(nextVal * 100).toFixed(1)}% (${baseYear} → ${nextYear}).`,
  };
}

/**
 * Computes the 5 compact annual KPI summary cards using all 4 calendar quarters
 * of Base Year and Next Year (independent of lower table quarter range).
 */
export function computeAnnualKpis(
  ctx: FunnelCalculationContext,
  baseYear: number,
): AnnualKpiSet {
  const nextYear = baseYear + 1;
  const baseQs = getYearQuarters(baseYear);
  const nextQs = getYearQuarters(nextYear);
  const allRows = buildOutlookRows(ctx, [...baseQs, ...nextQs]);

  const baseAgg = aggregateOutlookMetrics(allRows, baseQs);
  const nextAgg = aggregateOutlookMetrics(allRows, nextQs);

  // Count distinct quarters with non-null deduplicated TAM
  const countTamQuarters = (qs: string[]) => {
    let count = 0;
    for (const q of qs) {
      const m = aggregateOutlookMetrics(allRows, [q]);
      if (m.deduplicatedTamMu !== null) count += 1;
    }
    return count;
  };
  const countSomQuarters = (qs: string[]) => {
    let count = 0;
    for (const q of qs) {
      const m = aggregateOutlookMetrics(allRows, [q]);
      if (m.rambusSomMu !== null) count += 1;
    }
    return count;
  };
  const countRevQuarters = (qs: string[]) => {
    let count = 0;
    for (const q of qs) {
      const m = aggregateOutlookMetrics(allRows, [q]);
      if (m.rambusRevenueM !== null) count += 1;
    }
    return count;
  };
  const countMsQuarters = (qs: string[]) => {
    let count = 0;
    for (const q of qs) {
      const m = aggregateOutlookMetrics(allRows, [q]);
      if (m.weightedRambusMs !== null) count += 1;
    }
    return count;
  };

  const revBaseQ = countRevQuarters(baseQs);
  const revNextQ = countRevQuarters(nextQs);
  const somBaseQ = countSomQuarters(baseQs);
  const somNextQ = countSomQuarters(nextQs);
  const tamBaseQ = countTamQuarters(baseQs);
  const tamNextQ = countTamQuarters(nextQs);
  const msBaseQ = countMsQuarters(baseQs);
  const msNextQ = countMsQuarters(nextQs);

  return {
    baseYear,
    nextYear,
    rambusRevenue: {
      base: baseAgg.rambusRevenueM,
      next: nextAgg.rambusRevenueM,
      baseQuarters: revBaseQ,
      nextQuarters: revNextQ,
      yoy: computeYoYPercent(
        baseAgg.rambusRevenueM,
        nextAgg.rambusRevenueM,
        revBaseQ,
        revNextQ,
        baseYear,
        nextYear,
      ),
    },
    rambusSom: {
      base: baseAgg.rambusSomMu,
      next: nextAgg.rambusSomMu,
      baseQuarters: somBaseQ,
      nextQuarters: somNextQ,
      yoy: computeYoYPercent(
        baseAgg.rambusSomMu,
        nextAgg.rambusSomMu,
        somBaseQ,
        somNextQ,
        baseYear,
        nextYear,
      ),
    },
    componentTam: {
      base: baseAgg.deduplicatedTamMu,
      next: nextAgg.deduplicatedTamMu,
      baseQuarters: tamBaseQ,
      nextQuarters: tamNextQ,
      yoy: computeYoYPercent(
        baseAgg.deduplicatedTamMu,
        nextAgg.deduplicatedTamMu,
        tamBaseQ,
        tamNextQ,
        baseYear,
        nextYear,
      ),
    },
    weightedRambusMs: {
      base: baseAgg.weightedRambusMs,
      next: nextAgg.weightedRambusMs,
      baseQuarters: msBaseQ,
      nextQuarters: msNextQ,
      deltaPp: computePpDelta(
        baseAgg.weightedRambusMs,
        nextAgg.weightedRambusMs,
        msBaseQ,
        msNextQ,
        baseYear,
        nextYear,
      ),
    },
    dataCompleteness: {
      base: computeAnnualCompletenessStats(ctx, baseYear),
      next: computeAnnualCompletenessStats(ctx, nextYear),
    },
  };
}

export interface OutlookSubGroupNode {
  key: string;
  label: string;
  dimension: OutlookDimension;
  rows: OutlookDetailRow[];
  byQuarter: Record<string, AggregatedMetrics>;
  byYear: Record<number, AggregatedMetrics>;
  total: AggregatedMetrics;
}

export interface OutlookGroupNode {
  key: string;
  label: string;
  dimension: OutlookDimension;
  rows: OutlookDetailRow[];
  subGroups: OutlookSubGroupNode[];
  byQuarter: Record<string, AggregatedMetrics>;
  byYear: Record<number, AggregatedMetrics>;
  total: AggregatedMetrics;
}

export function groupOutlookRows(
  rows: OutlookDetailRow[],
  quarters: string[],
  groupBy: OutlookDimension,
  thenBy: OutlookDimension | '',
): OutlookGroupNode[] {
  const yearMap = new Map<number, string[]>();
  for (const q of quarters) {
    const pq = parseQuarter(q);
    if (!pq) continue;
    const arr = yearMap.get(pq.year) ?? [];
    arr.push(q);
    yearMap.set(pq.year, arr);
  }

  const computeMaps = (targetRows: OutlookDetailRow[]) => {
    const byQuarter: Record<string, AggregatedMetrics> = {};
    for (const q of quarters) {
      byQuarter[q] = aggregateOutlookMetrics(targetRows, [q]);
    }
    const byYear: Record<number, AggregatedMetrics> = {};
    for (const [year, qs] of yearMap.entries()) {
      byYear[year] = aggregateOutlookMetrics(targetRows, qs);
    }
    return {
      byQuarter,
      byYear,
      total: aggregateOutlookMetrics(targetRows, quarters),
    };
  };

  const buckets = new Map<string, OutlookDetailRow[]>();
  for (const row of rows) {
    const label = getDimensionValue(row, groupBy);
    const list = buckets.get(label) ?? [];
    list.push(row);
    buckets.set(label, list);
  }

  const groups: OutlookGroupNode[] = Array.from(buckets.entries()).map(([label, gRows]) => {
    const maps = computeMaps(gRows);
    let subGroups: OutlookSubGroupNode[] = [];
    if (thenBy && thenBy !== groupBy) {
      const subBuckets = new Map<string, OutlookDetailRow[]>();
      for (const r of gRows) {
        const subLabel = getDimensionValue(r, thenBy);
        const sList = subBuckets.get(subLabel) ?? [];
        sList.push(r);
        subBuckets.set(subLabel, sList);
      }
      subGroups = Array.from(subBuckets.entries())
        .map(([subLabel, sRows]) => ({
          key: `${groupBy}:${label}__${thenBy}:${subLabel}`,
          label: subLabel,
          dimension: thenBy,
          rows: sRows,
          ...computeMaps(sRows),
        }))
        .sort((a, b) => (b.total.rambusRevenueM ?? -1) - (a.total.rambusRevenueM ?? -1) || a.label.localeCompare(b.label));
    }

    return {
      key: `${groupBy}:${label}`,
      label,
      dimension: groupBy,
      rows: gRows,
      subGroups,
      ...maps,
    };
  });

  return groups.sort(
    (a, b) => (b.total.rambusRevenueM ?? -1) - (a.total.rambusRevenueM ?? -1) || a.label.localeCompare(b.label),
  );
}

export interface ChartSeriesMeta {
  key: string;
  label: string;
  color: string;
}

const CHART_PALETTE = [
  '#1d4ed8', // blue-700
  '#0d9488', // teal-600
  '#d97706', // amber-600
  '#475569', // slate-600
  '#7c3aed', // violet-600
  '#0284c7', // sky-600
  '#e11d48', // rose-600
  '#059669', // emerald-600
  '#64748b', // slate-500
  '#ca8a04', // yellow-600
];

export function buildQuarterlyChartData(
  rows: OutlookDetailRow[],
  quarters: string[],
  groupBy: ChartGroupDimension,
): {
  data: Array<Record<string, string | number>>;
  series: ChartSeriesMeta[];
} {
  const seriesSet = new Map<string, number>();
  for (const row of rows) {
    const label = getDimensionValue(row, groupBy);
    let rev = 0;
    for (const q of quarters) {
      rev += row.byQuarter[q]?.rambusRevenueM ?? 0;
    }
    if (rev > 0) {
      seriesSet.set(label, (seriesSet.get(label) ?? 0) + rev);
    }
  }

  const orderedLabels = Array.from(seriesSet.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label]) => label);

  const series: ChartSeriesMeta[] = orderedLabels.map((label, idx) => ({
    key: label,
    label,
    color: CHART_PALETTE[idx % CHART_PALETTE.length],
  }));

  const data = quarters.map((q) => {
    const point: Record<string, string | number> = { quarter: q };
    for (const label of orderedLabels) {
      point[label] = 0;
    }
    for (const row of rows) {
      const label = getDimensionValue(row, groupBy);
      const rev = row.byQuarter[q]?.rambusRevenueM ?? 0;
      if (rev > 0 && label in point) {
        point[label] = Number(((point[label] as number) + rev).toFixed(4));
      }
    }
    return point;
  });

  return { data, series };
}
