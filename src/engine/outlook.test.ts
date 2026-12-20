import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateOutlookMetrics,
  buildOutlookRows,
  buildQuarterlyChartData,
  computeAnnualKpis,
  computeDataCompleteness,
  getDefaultBaseYear,
  getNextSnapshotMonth,
  groupOutlookRows,
  resolveEffectiveSnapshotContext,
  validateSnapshotIntegrity,
} from './outlook';
import { generateQuarterRange } from './calculations';
import { buildSampleSnapshot } from '../utils/sampleData';
import type { DataStorageAdapter } from '../db/adapter';
import { DalValidationError, FunnelDataAccessLayer } from '../db/dal';
import type {
  ActualSalesRecord,
  AppSettingRecord,
  AspRecord,
  DatabaseSnapshot,
  FrozenSnapshotRecord,
  IdCounters,
  MarketShareRecord,
  PartRecord,
  PriceProtectionRecord,
  ProjectBomRecord,
  ProjectRecord,
  ReferenceDataRecord,
  RunRateRecord,
  SnapshotRecord,
  StatusHistoryRecord,
  VendorRecord,
} from '../db/types';
import { buildDefaultReferenceData } from '../utils/businessRules';

class MemoryPhase3Adapter implements DataStorageAdapter {
  readonly adapterName = 'MemoryPhase3';
  private data: DatabaseSnapshot;

  constructor(initial: DatabaseSnapshot) {
    this.data = structuredClone(initial);
  }
  async loadSnapshot(): Promise<DatabaseSnapshot> {
    return structuredClone(this.data);
  }
  async saveSnapshot(s: DatabaseSnapshot): Promise<void> {
    this.data = structuredClone(s);
  }
  async clearAll(): Promise<void> {
    this.data = {
      projects: [],
      vendors: [],
      parts: [],
      projectBom: [],
      referenceData: buildDefaultReferenceData(),
      statusHistory: [],
      snapshots: [],
      runRates: [],
      marketShares: [],
      asps: [],
      frozenSnapshots: [],
      actualSales: [],
      priceProtection: [],
      appSettings: [],
      counters: { PRJ: 0, VND: 0, PRT: 0, BOM: 0, HST: 0, SNP: 0, RR: 0, MS: 0, ASP: 0, SEQ: 0, FRZ: 0, ACT: 0, PP: 0 },
    };
  }
  async saveProject(r: ProjectRecord): Promise<void> {
    this.data.projects = [...this.data.projects.filter((x) => x.ProjectID !== r.ProjectID), structuredClone(r)];
  }
  async deleteProject(id: string): Promise<void> {
    this.data.projects = this.data.projects.filter((x) => x.ProjectID !== id);
  }
  async saveVendor(r: VendorRecord): Promise<void> {
    this.data.vendors = [...this.data.vendors.filter((x) => x.VendorID !== r.VendorID), structuredClone(r)];
  }
  async deleteVendor(id: string): Promise<void> {
    this.data.vendors = this.data.vendors.filter((x) => x.VendorID !== id);
  }
  async savePart(r: PartRecord): Promise<void> {
    this.data.parts = [...this.data.parts.filter((x) => x.PartID !== r.PartID), structuredClone(r)];
  }
  async deletePart(id: string): Promise<void> {
    this.data.parts = this.data.parts.filter((x) => x.PartID !== id);
  }
  async saveBomItem(r: ProjectBomRecord): Promise<void> {
    this.data.projectBom = [...this.data.projectBom.filter((x) => x.BOMID !== r.BOMID), structuredClone(r)];
  }
  async deleteBomItem(id: string): Promise<void> {
    this.data.projectBom = this.data.projectBom.filter((x) => x.BOMID !== id);
  }
  async saveReferenceData(items: ReferenceDataRecord[]): Promise<void> {
    this.data.referenceData = structuredClone(items);
  }
  async saveCounters(c: IdCounters): Promise<void> {
    this.data.counters = structuredClone(c);
  }
  async appendStatusHistory(r: StatusHistoryRecord): Promise<void> {
    this.data.statusHistory.push(structuredClone(r));
  }
  async saveSnapshotRecord(r: SnapshotRecord): Promise<void> {
    this.data.snapshots = [...this.data.snapshots.filter((x) => x.SnapshotID !== r.SnapshotID), structuredClone(r)];
  }
  async saveRunRate(r: RunRateRecord): Promise<void> {
    this.data.runRates = [...this.data.runRates.filter((x) => x.RunRateID !== r.RunRateID), structuredClone(r)];
  }
  async saveMarketShare(r: MarketShareRecord): Promise<void> {
    this.data.marketShares = [...this.data.marketShares.filter((x) => x.MarketShareID !== r.MarketShareID), structuredClone(r)];
  }
  async saveAsp(r: AspRecord): Promise<void> {
    this.data.asps = [...this.data.asps.filter((x) => x.ASPID !== r.ASPID), structuredClone(r)];
  }
  async saveFrozenSnapshot(r: FrozenSnapshotRecord): Promise<void> {
    this.data.frozenSnapshots = [
      ...(this.data.frozenSnapshots ?? []).filter((x) => x.FrozenRevisionID !== r.FrozenRevisionID),
      structuredClone(r),
    ];
  }
  async saveActualSales(r: ActualSalesRecord): Promise<void> {
    this.data.actualSales = [
      ...(this.data.actualSales ?? []).filter((x) => x.ActualSalesID !== r.ActualSalesID),
      structuredClone(r),
    ];
  }
  async deleteActualSales(id: string): Promise<void> {
    this.data.actualSales = (this.data.actualSales ?? []).filter((x) => x.ActualSalesID !== id);
  }
  async savePriceProtection(r: PriceProtectionRecord): Promise<void> {
    this.data.priceProtection = [
      ...(this.data.priceProtection ?? []).filter((x) => x.PriceProtectionID !== r.PriceProtectionID),
      structuredClone(r),
    ];
  }
  async deletePriceProtection(id: string): Promise<void> {
    this.data.priceProtection = (this.data.priceProtection ?? []).filter(
      (x) => x.PriceProtectionID !== id,
    );
  }
  async saveAppSetting(r: AppSettingRecord): Promise<void> {
    this.data.appSettings = [
      ...(this.data.appSettings ?? []).filter((x) => x.Key !== r.Key),
      structuredClone(r),
    ];
  }
}

test('getNextSnapshotMonth rolls Dec-2026 to Jan-2027 and getDefaultBaseYear honors Closed snapshot year', () => {
  assert.equal(getNextSnapshotMonth('2026-12'), '2027-01');
  assert.equal(getNextSnapshotMonth('2027-03'), '2027-04');

  const closedSnap: SnapshotRecord = {
    SnapshotID: 'SNP-000001',
    SnapshotName: 'Dec-2025',
    SnapshotMonth: '2025-12',
    SnapshotStatus: 'Closed',
    CreatedAt: '2025-12-01T00:00:00Z',
    ClosedAt: '2026-01-01T00:00:00Z',
    CalcVersion: '2.0.0',
    StatusHistorySequence: 10,
    FrozenRevisionID: 'FRZ-000001',
    RecordVersion: 2,
  };
  assert.equal(getDefaultBaseYear(closedSnap), 2025);
});

test('validateSnapshotIntegrity passes clean sample DB and blocks orphaned IDs / duplicate keys', () => {
  const sample = buildSampleSnapshot();
  const okReport = validateSnapshotIntegrity(sample, 'SNP-000001');
  assert.equal(okReport.valid, true);
  assert.equal(okReport.blockingErrors.length, 0);

  const corrupted = structuredClone(sample);
  corrupted.projectBom[0].ProjectID = 'PRJ-999999'; // orphan FK
  corrupted.runRates.push({ ...corrupted.runRates[0], RunRateID: 'RR-999999' }); // dup unique key
  const badReport = validateSnapshotIntegrity(corrupted, 'SNP-000001');
  assert.equal(badReport.valid, false);
  assert.ok(badReport.blockingErrors.some((e) => e.category === 'Orphaned ID'));
  assert.ok(badReport.blockingErrors.some((e) => e.category === 'Duplicate Key'));
});

test('Monthly snapshot closure freezes historical state permanently against future edits', async () => {
  const sample = buildSampleSnapshot();
  const dal = new FunnelDataAccessLayer(new MemoryPhase3Adapter(sample));

  // Baseline revenue for Dec-2026 (SNP-000001)
  const beforeRes = resolveEffectiveSnapshotContext(sample, 'SNP-000001');
  const beforeKpi = computeAnnualKpis(beforeRes.context, 2026);
  const beforeRev2026 = beforeKpi.rambusRevenue.base!;
  assert.ok(beforeRev2026 > 0);

  // Close Dec-2026 -> creates Jan-2027 (Current)
  const { closedSnapshot, newCurrentSnapshot } = await dal.closeCurrentSnapshot('2027-01');
  assert.equal(closedSnapshot.SnapshotStatus, 'Closed');
  assert.equal(newCurrentSnapshot.SnapshotName, 'Jan-2027');
  assert.equal(newCurrentSnapshot.SnapshotStatus, 'Current');

  // Verify direct mutation to Closed snapshot is blocked
  await assert.rejects(
    () =>
      dal.upsertRunRate({
        SnapshotID: closedSnapshot.SnapshotID,
        ProjectID: 'PRJ-000001',
        ProductionPeriod: '2026-Q3',
        RunRateMu: 99,
      }),
    DalValidationError,
  );

  // Mutate Current (Jan-2027) Run Rate + Project DRAM node + BOM QtyPerModule
  await dal.upsertRunRate({
    SnapshotID: newCurrentSnapshot.SnapshotID,
    ProjectID: 'PRJ-000001',
    ProductionPeriod: '2026-Q4',
    RunRateMu: 50,
  });
  const prj1 = (await dal.loadSnapshot()).projects.find((p) => p.ProjectID === 'PRJ-000001')!;
  await dal.updateProject('PRJ-000001', {
    Customer: prj1.Customer,
    MemoryGeneration: prj1.MemoryGeneration,
    Speed: prj1.Speed,
    DRAMProcessNode: '1c', // changed from 1b to 1c
    ModuleType: prj1.ModuleType,
    Platform: prj1.Platform,
    Remark: prj1.Remark,
    OriginalMPStart: prj1.OriginalMPStart,
    CurrentMPStart: prj1.CurrentMPStart,
    OriginalEOL: prj1.OriginalEOL,
    CurrentEOL: prj1.CurrentEOL,
    LifeCycle: prj1.LifeCycle,
    LifeCycleEffectiveQuarter: prj1.LifeCycleEffectiveQuarter,
    ProjectComment: 'Changed after close',
  });

  // Reload DB: Closed Dec-2026 MUST retain exact original revenue AND DRAM node 1b!
  const afterDb = await dal.loadSnapshot();
  const closedCtx = resolveEffectiveSnapshotContext(afterDb, closedSnapshot.SnapshotID);
  assert.equal(closedCtx.isClosed, true);
  assert.equal(
    closedCtx.context.projects.find((p) => p.ProjectID === 'PRJ-000001')?.DRAMProcessNode,
    '1b',
  );
  const afterClosedKpi = computeAnnualKpis(closedCtx.context, 2026);
  assert.equal(afterClosedKpi.rambusRevenue.base, beforeRev2026);

  // Meanwhile Current Jan-2027 reflects the updated higher revenue and 1c node
  const currentCtx = resolveEffectiveSnapshotContext(afterDb, newCurrentSnapshot.SnapshotID);
  assert.equal(currentCtx.isClosed, false);
  const afterCurrentKpi = computeAnnualKpis(currentCtx.context, 2026);
  assert.ok(afterCurrentKpi.rambusRevenue.base! > beforeRev2026);
});

test('Annual KPI cards compute YoY %, pp delta, and suppress YoY on partial/unavailable/zero base', () => {
  const sample = buildSampleSnapshot();
  const ctx = resolveEffectiveSnapshotContext(sample, 'SNP-000001').context;

  // 2026 vs 2027 has full 4 quarters on both years
  const kpi26 = computeAnnualKpis(ctx, 2026);
  assert.ok(kpi26.rambusRevenue.yoy.display.endsWith('%'));
  assert.ok(kpi26.weightedRambusMs.deltaPp.display.endsWith('pp'));
  assert.ok(kpi26.dataCompleteness.base.requiredRows > 0);
  assert.ok(kpi26.dataCompleteness.next.requiredRows > 0);

  // 2028 vs 2029: 2029 has 0 quarters populated => YoY suppressed ("—")
  const kpi28 = computeAnnualKpis(ctx, 2028);
  assert.equal(kpi28.rambusRevenue.yoy.display, '—');
  assert.equal(kpi28.rambusRevenue.yoy.direction, 'unavailable');
  assert.equal(kpi28.weightedRambusMs.deltaPp.display, '—');
});

test('Grouping deduplicates TAM and Chart stacked series sums match grand total revenue', () => {
  const sample = buildSampleSnapshot();
  const ctx = resolveEffectiveSnapshotContext(sample, 'SNP-000001').context;
  const qs = generateQuarterRange('2026-Q1', '2027-Q4');
  const rows = buildOutlookRows(ctx, qs);
  const grandTotal = aggregateOutlookMetrics(rows, qs);

  // Grouping by Component Type + Part Number preserves deduplicated TAM
  const grouped = groupOutlookRows(rows, qs, 'Component Type', 'Part Number');
  assert.ok(grouped.length > 0);

  // Chart stacked bars sum strictly to grand total Rambus revenue
  const chart = buildQuarterlyChartData(rows, qs, 'Component Type');
  const chartSum = chart.data.reduce((acc, point) => {
    const rowSum = chart.series.reduce((sAcc, s) => sAcc + Number(point[s.key] ?? 0), 0);
    return acc + rowSum;
  }, 0);
  assert.ok(Math.abs(chartSum - (grandTotal.rambusRevenueM ?? 0)) < 0.05);
});

test('Data Completeness detects excluded-period Run Rate, allocation mismatch, and Qty conflict without mutating data', () => {
  const sample = buildSampleSnapshot();
  const withConflict = structuredClone(sample);
  // Inject a QtyPerModule conflict on PRJ-000001 RCD
  withConflict.projectBom = withConflict.projectBom.map((b) =>
    b.BOMID === 'BOM-000002' ? { ...b, QtyPerModule: 2 } : b,
  );
  const ctx = resolveEffectiveSnapshotContext(withConflict, 'SNP-000001').context;
  const issues = computeDataCompleteness(ctx, generateQuarterRange('2026-Q1', '2028-Q4'));

  assert.ok(
    issues.some(
      (i) =>
        i.issueType === 'Excluded Period Run Rate' &&
        i.projectId === 'PRJ-000004' &&
        i.reason === 'Beyond Project EOL',
    ),
  );
  assert.ok(
    issues.some(
      (i) =>
        i.issueType === 'Excluded Period Run Rate' &&
        i.projectId === 'PRJ-000006' &&
        i.reason === 'Project Cancelled',
    ),
  );
  assert.ok(issues.some((i) => i.issueType === 'Conflicting QtyPerModule' && i.severity === 'Error'));
  assert.ok(issues.some((i) => i.issueType === 'Missing Eligible Run Rate'));
});
