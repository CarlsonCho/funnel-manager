import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_CANONICAL_QUARTERS,
  createCalculationEngine,
  evaluateBomEligibility,
  evaluateProjectEligibility,
  resolveEntityStatusAtQuarter,
} from './calculations';
import { buildSampleSnapshot } from '../utils/sampleData';
import type { DataStorageAdapter } from '../db/adapter';
import { FunnelDataAccessLayer, DalValidationError } from '../db/dal';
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

class MemoryStorageAdapter implements DataStorageAdapter {
  readonly adapterName = 'MemoryTest';
  private data: DatabaseSnapshot;

  constructor(initial?: DatabaseSnapshot) {
    this.data = initial
      ? structuredClone(initial)
      : {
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

test('Canonical quarter range spans 2022-Q1 through 2036-Q4 (60 quarters)', () => {
  assert.equal(ALL_CANONICAL_QUARTERS[0], '2022-Q1');
  assert.equal(ALL_CANONICAL_QUARTERS[ALL_CANONICAL_QUARTERS.length - 1], '2036-Q4');
  assert.equal(ALL_CANONICAL_QUARTERS.length, 60);
});

test('Project EOL is inclusive and Cancelled/Resume sets review warning', () => {
  const sample = buildSampleSnapshot();
  const prj4 = sample.projects.find((p) => p.ProjectID === 'PRJ-000004')!;
  assert.equal(evaluateProjectEligibility(prj4, '2028-Q2', sample.statusHistory).eligible, true);
  const afterEol = evaluateProjectEligibility(prj4, '2028-Q3', sample.statusHistory);
  assert.equal(afterEol.eligible, false);
  assert.equal(afterEol.reason, 'Beyond Project EOL');

  const prj6 = sample.projects.find((p) => p.ProjectID === 'PRJ-000006')!;
  assert.equal(evaluateProjectEligibility(prj6, '2026-Q1', sample.statusHistory).eligible, true);
  const cancelled = evaluateProjectEligibility(prj6, '2026-Q2', sample.statusHistory);
  assert.equal(cancelled.eligible, false);
  assert.equal(cancelled.reason, 'Project Cancelled');
  const resumed = evaluateProjectEligibility(prj6, '2026-Q4', sample.statusHistory);
  assert.equal(resumed.eligible, true);
  assert.equal(resumed.needsReviewAfterResume, true);
});

test('STATUS_HISTORY resolves latest RecordedSequence on same EffectiveQuarter and ignores superseded entries', () => {
  const history: StatusHistoryRecord[] = [
    {
      HistoryID: 'HST-000001',
      EntityType: 'BOM',
      EntityID: 'BOM-000099',
      RecordType: 'Transition',
      PreviousStatus: 'Not Started',
      NewStatus: 'Qualifying',
      EffectiveQuarter: '2026-Q2',
      RecordedAt: '2026-01-01T00:00:00Z',
      RecordedSequence: 1,
      SupersedesHistoryID: '',
      StateJSON: '{}',
      OperationID: 'OP1',
    },
    {
      HistoryID: 'HST-000002',
      EntityType: 'BOM',
      EntityID: 'BOM-000099',
      RecordType: 'Transition',
      PreviousStatus: 'Qualifying',
      NewStatus: 'Dropped',
      EffectiveQuarter: '2026-Q2',
      RecordedAt: '2026-01-02T00:00:00Z',
      RecordedSequence: 2,
      SupersedesHistoryID: '',
      StateJSON: '{}',
      OperationID: 'OP2',
    },
    {
      HistoryID: 'HST-000003',
      EntityType: 'BOM',
      EntityID: 'BOM-000099',
      RecordType: 'Correction',
      PreviousStatus: 'Qualifying',
      NewStatus: 'Qualified',
      EffectiveQuarter: '2026-Q2',
      RecordedAt: '2026-01-03T00:00:00Z',
      RecordedSequence: 3,
      SupersedesHistoryID: 'HST-000002',
      StateJSON: '{}',
      OperationID: 'OP3',
    },
  ];
  const resolved = resolveEntityStatusAtQuarter('BOM', 'BOM-000099', '2026-Q2', history, 'Dropped', '2026-Q2');
  assert.equal(resolved.effectiveStatus, 'Qualified');
  assert.equal(resolved.historyEntry?.HistoryID, 'HST-000003');
});

test('Incomplete allocation warning triggers after dropped device without auto-redistributing', () => {
  const sample = buildSampleSnapshot();
  const engine = createCalculationEngine({
    snapshotId: 'SNP-000001',
    projects: sample.projects,
    vendors: sample.vendors,
    parts: sample.parts,
    projectBom: sample.projectBom,
    statusHistory: sample.statusHistory,
    runRates: sample.runRates,
    marketShares: sample.marketShares,
    asps: sample.asps,
  });

  // In 2026-Q2 all three RCD parts are eligible: 40% + 40% + 20% = 100%
  const q2 = engine.computeDemandGroupQuarter('PRJ-000001', 'RCD', '2026-Q2');
  assert.equal(q2.hasIncompleteAllocationWarning, false);
  assert.ok(Math.abs(q2.allocatedShareSum - 1.0) < 1e-6);

  // In 2026-Q3 BOM-000014 (20%) is Dropped => 40% + 40% = 80% warning, NOT auto-redistributed
  const q3 = engine.computeDemandGroupQuarter('PRJ-000001', 'RCD', '2026-Q3');
  assert.equal(q3.hasIncompleteAllocationWarning, true);
  assert.ok(Math.abs(q3.allocatedShareSum - 0.8) < 1e-6);
  const bom1Elig = evaluateBomEligibility(
    sample.projectBom.find((b) => b.BOMID === 'BOM-000001')!,
    '2026-Q3',
    sample.statusHistory,
  );
  assert.equal(bom1Elig.eligible, true);
  const d1 = engine.computeDeviceQuarter('BOM-000001', '2026-Q3');
  assert.equal(d1.effectiveMarketShare, 0.4);
});

test('Weighted ASP uses SOM volume weights and differs from simple average', () => {
  const sample = buildSampleSnapshot();
  const engine = createCalculationEngine({
    snapshotId: 'SNP-000001',
    projects: sample.projects,
    vendors: sample.vendors,
    parts: sample.parts,
    projectBom: sample.projectBom,
    statusHistory: sample.statusHistory,
    runRates: sample.runRates,
    marketShares: sample.marketShares,
    asps: sample.asps,
  });

  const qs = ['2026-Q2', '2027-Q4'];
  const wtd = engine.computeWeightedAspForPart('PRT-000001', qs);
  const simpleAvg =
    ((engine.getAspRecord('PRT-000001', '2026-Q2')?.ASPUSD ?? 0) +
      (engine.getAspRecord('PRT-000001', '2027-Q4')?.ASPUSD ?? 0)) /
    2;
  assert.ok(wtd.weightedAspUsd !== null);
  assert.ok(Math.abs((wtd.weightedAspUsd ?? 0) - simpleAvg) > 0.05);
});

test('Strict blank vs zero distinction and TAM deduplication + QtyPerModule conflict flag', () => {
  const sample = buildSampleSnapshot();
  const engine = createCalculationEngine({
    snapshotId: 'SNP-000001',
    projects: sample.projects,
    vendors: sample.vendors,
    parts: sample.parts,
    projectBom: sample.projectBom,
    statusHistory: sample.statusHistory,
    runRates: sample.runRates,
    marketShares: sample.marketShares,
    asps: sample.asps,
  });

  // PRJ-000005: 2026-Q1 is blank (null), 2026-Q2 is explicit 0
  assert.equal(engine.getRunRateRecord('PRJ-000005', '2026-Q1')?.RunRateMu ?? null, null);
  assert.equal(engine.getRunRateRecord('PRJ-000005', '2026-Q2')?.RunRateMu, 0);

  // Conflict detection when QtyPerModule disagrees inside same DemandGroup
  const conflictBom = sample.projectBom.map((b) =>
    b.BOMID === 'BOM-000002' ? { ...b, QtyPerModule: 2 } : b,
  );
  const conflictEngine = createCalculationEngine({
    snapshotId: 'SNP-000001',
    projects: sample.projects,
    vendors: sample.vendors,
    parts: sample.parts,
    projectBom: conflictBom,
    statusHistory: sample.statusHistory,
    runRates: sample.runRates,
    marketShares: sample.marketShares,
    asps: sample.asps,
  });
  const m = conflictEngine.computeDemandGroupQuarter('PRJ-000001', 'RCD', '2026-Q3');
  assert.equal(m.hasQtyConflict, true);
  assert.equal(m.componentTamMu, null);
});

test('DAL blocks edits to ineligible Run Rate cells and preserves DesignStatusLastUpdated on non-status edits', async () => {
  const sample = buildSampleSnapshot();
  const dal = new FunnelDataAccessLayer(new MemoryStorageAdapter(sample));

  // Beyond Project EOL edit must throw
  await assert.rejects(
    () =>
      dal.upsertRunRate({
        SnapshotID: 'SNP-000001',
        ProjectID: 'PRJ-000004',
        ProductionPeriod: '2028-Q3',
        RunRateMu: 5,
      }),
    DalValidationError,
  );

  // Updating BOM comment / Qty / same status MUST preserve DesignStatusLastUpdated
  const beforeBom = sample.projectBom.find((b) => b.BOMID === 'BOM-000001')!;
  const updatedSame = await dal.updateBomItem('BOM-000001', {
    ProjectID: beforeBom.ProjectID,
    PartID: beforeBom.PartID,
    ComponentDemandGroup: beforeBom.ComponentDemandGroup,
    QtyPerModule: beforeBom.QtyPerModule,
    DesignStatus: beforeBom.DesignStatus,
    DesignStatusEffectiveQuarter: beforeBom.DesignStatusEffectiveQuarter,
    DeviceComment: 'Updated note only',
  });
  assert.equal(updatedSame.DesignStatusLastUpdated, beforeBom.DesignStatusLastUpdated);
  assert.equal(updatedSame.DeviceComment, 'Updated note only');

  // Crossing BOM eligibility group without EffectiveQuarter must throw
  await assert.rejects(
    () =>
      dal.transitionBomDesignStatus({
        EntityType: 'BOM',
        EntityID: 'BOM-000001',
        NewStatus: 'Dropped',
        EffectiveQuarter: '',
      }),
    DalValidationError,
  );
});
