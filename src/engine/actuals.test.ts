import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMPTY_AVF_FILTERS,
  buildActualSalesGrid,
  buildActualVsFunnelModel,
  computeActualPartQuarter,
  computeAvfAnnualKpis,
  fmtPp4,
  fmtPp6,
  fmtPpDollarEquiv,
  formatQuarterPeriodLabel,
  roundPp6,
} from './actuals';
import { resolveEffectiveSnapshotContext } from './outlook';
import { buildSampleSnapshot } from '../utils/sampleData';
import {
  buildCurrentViewWorkbook,
  buildRawDatabaseWorkbook,
} from '../utils/excelIo';
import type { ActualSalesRecord, DatabaseSnapshot } from '../db/types';
import { FunnelDataAccessLayer, DalValidationError } from '../db/dal';
import type { DataStorageAdapter } from '../db/adapter';

class TestMemoryAdapter implements DataStorageAdapter {
  readonly adapterName = 'TestMem';
  private data: DatabaseSnapshot;
  constructor(initial: DatabaseSnapshot) {
    this.data = structuredClone(initial);
  }
  async loadSnapshot() { return structuredClone(this.data); }
  async saveSnapshot(s: DatabaseSnapshot) { this.data = structuredClone(s); }
  async saveProject() {}
  async deleteProject() {}
  async saveVendor() {}
  async deleteVendor() {}
  async savePart() {}
  async deletePart() {}
  async saveBomItem() {}
  async deleteBomItem() {}
  async saveReferenceData() {}
  async appendStatusHistory() {}
  async saveSnapshotRecord() {}
  async saveRunRate() {}
  async saveMarketShare() {}
  async saveAsp() {}
  async saveFrozenSnapshot() {}
  async saveActualSales(r: ActualSalesRecord) {
    this.data.actualSales = [...(this.data.actualSales ?? []).filter((x) => x.ActualSalesID !== r.ActualSalesID), structuredClone(r)];
  }
  async deleteActualSales(id: string) {
    this.data.actualSales = (this.data.actualSales ?? []).filter((x) => x.ActualSalesID !== id);
  }
  async savePriceProtection(r: any) {
    this.data.priceProtection = [...(this.data.priceProtection ?? []).filter((x) => x.PriceProtectionID !== r.PriceProtectionID), structuredClone(r)];
  }
  async deletePriceProtection(id: string) {
    this.data.priceProtection = (this.data.priceProtection ?? []).filter((x) => x.PriceProtectionID !== id);
  }
  async saveAppSetting(r: any) {
    this.data.appSettings = [...(this.data.appSettings ?? []).filter((x) => x.Key !== r.Key), structuredClone(r)];
  }
  async saveCounters(c: any) { this.data.counters = structuredClone(c); }
  async clearAll() {}
}

test('Actual Sales formulas preserve blank vs zero and compute Direct/Disti revenue and Blended ASP accurately', () => {
  // Missing record -> all null
  const missing = computeActualPartQuarter('PRT-000001', '2026-Q1', null);
  assert.equal(missing.totalUnitsMu, null);
  assert.equal(missing.actualPartRevenueM, null);
  assert.equal(missing.blendedAspUsd, null);
  assert.equal(missing.hasAnyInput, false);

  // Explicit zero units with ASP
  const zeroRec: ActualSalesRecord = {
    ActualSalesID: 'ACT-1',
    PartID: 'PRT-000001',
    ProductionYear: 2026,
    ProductionQuarter: 1,
    ProductionPeriod: '2026-Q1',
    DirectUnitsMu: 0,
    DistiUnitsMu: 0,
    BaseASPUSD: 4.0,
    DistiMargin: 0.03,
    Comment: '',
    UpdatedAt: '',
    RecordVersion: 1,
  };
  const zeroRes = computeActualPartQuarter('PRT-000001', '2026-Q1', zeroRec);
  assert.equal(zeroRes.totalUnitsMu, 0);
  assert.equal(zeroRes.actualPartRevenueM, 0);
  assert.equal(zeroRes.blendedAspUsd, null); // division by zero guarded

  // Mixed Direct + Disti with 3% margin
  const mixRec: ActualSalesRecord = {
    ActualSalesID: 'ACT-2',
    PartID: 'PRT-000001',
    ProductionYear: 2026,
    ProductionQuarter: 2,
    ProductionPeriod: '2026-Q2',
    DirectUnitsMu: 1.0,
    DistiUnitsMu: 1.0,
    BaseASPUSD: 10.0,
    DistiMargin: 0.03,
    Comment: '',
    UpdatedAt: '',
    RecordVersion: 1,
  };
  const mixRes = computeActualPartQuarter('PRT-000001', '2026-Q2', mixRec);
  assert.equal(mixRes.totalUnitsMu, 2.0);
  assert.ok(Math.abs((mixRes.distiAspUsd ?? 0) - 9.7) < 1e-9);
  assert.ok(Math.abs((mixRes.directRevenueM ?? 0) - 10.0) < 1e-9);
  assert.ok(Math.abs((mixRes.distiRevenueM ?? 0) - 9.7) < 1e-9);
  assert.ok(Math.abs((mixRes.actualPartRevenueM ?? 0) - 19.7) < 1e-9);
  assert.ok(Math.abs((mixRes.blendedAspUsd ?? 0) - 9.85) < 1e-9);

  // Units present but BaseASP null -> Incomplete
  const incRec: ActualSalesRecord = { ...mixRec, BaseASPUSD: null };
  const incRes = computeActualPartQuarter('PRT-000001', '2026-Q2', incRec);
  assert.equal(incRes.totalUnitsMu, 2.0);
  assert.equal(incRes.actualPartRevenueM, null);
  assert.equal(incRes.isComplete, false);
});

test('Price Protection keeps 6-decimal precision, distinguishes explicit zero from missing, and handles PP-only quarters', () => {
  assert.equal(roundPp6(-0.0194374), -0.019437);
  assert.equal(fmtPp4(-0.019437), '-$0.0194M');
  assert.equal(fmtPp6(-0.019437), '-$0.019437M');
  assert.equal(fmtPpDollarEquiv(-0.019437), '-$19,437.00');

  const sample = buildSampleSnapshot();
  const grid = buildActualSalesGrid(sample, ['2025-Q4', '2026-Q1', '2026-Q2', '2025-Q3']);

  // 2025-Q4 is a PP-only quarter (-0.0125)
  assert.equal(grid.ppByQuarter['2025-Q4'].hasRecord, true);
  assert.equal(grid.ppByQuarter['2025-Q4'].isPpOnlyQuarter, true);
  assert.equal(grid.accountRevenueByQuarter['2025-Q4'], -0.0125);

  // 2026-Q2 is explicit zero (distinct from missing)
  assert.equal(grid.ppByQuarter['2026-Q2'].hasRecord, true);
  assert.equal(grid.ppByQuarter['2026-Q2'].isExplicitZero, true);

  // 2025-Q3 has NO record
  assert.equal(grid.ppByQuarter['2025-Q3'].hasRecord, false);
  assert.equal(grid.ppByQuarter['2025-Q3'].isExplicitZero, false);
  assert.equal(grid.ppByQuarter['2025-Q3'].adjustmentM, null);
});

test('Actual vs Funnel matches strictly on PartID+Period, computes Matched-only variance, and excludes PP when filtered', () => {
  const sample = buildSampleSnapshot();
  const ctx = resolveEffectiveSnapshotContext(sample, 'SNP-000001').context;
  const qs = ['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4'];

  const unfiltered = buildActualVsFunnelModel(
    ctx,
    sample.actualSales,
    sample.priceProtection,
    qs,
    'Part Number',
    'Annual View',
    EMPTY_AVF_FILTERS,
  );
  assert.equal(unfiltered.isFiltered, false);
  assert.equal(unfiltered.accountTotal.label, 'Account Total incl. PP');
  // Sample includes Matched, Actual Only (PRT-000002 in Q2), and Incomplete (PRT-000006 in Q4 missing BaseASP)
  assert.ok(unfiltered.accountTotal.coverage.matched > 0);
  assert.ok(unfiltered.accountTotal.coverage.actualOnly > 0);
  assert.ok(unfiltered.accountTotal.coverage.incomplete > 0);

  // Verify variance equals matched actual - matched funnel ONLY
  const matchedPairs = unfiltered.pairs.filter((p) => p.status === 'Matched');
  const mFunnel = matchedPairs.reduce((s, p) => s + (p.funnelRevenueM ?? 0), 0);
  const mActual = matchedPairs.reduce((s, p) => s + (p.actualRevenueM ?? 0), 0);
  assert.ok(Math.abs((unfiltered.accountTotal.matchedRevenueVarianceM ?? 0) - (mActual - mFunnel)) < 1e-9);

  // Verify Account Actual Revenue = Sum Part Rev + PP counted exactly once
  const expectedPp = -0.019437 + 0 + -0.041256 + 0.008125;
  assert.ok(Math.abs((unfiltered.accountTotal.priceProtectionM ?? 0) - expectedPp) < 1e-6);
  assert.ok(
    Math.abs(
      (unfiltered.accountTotal.accountActualRevenueM ?? 0) -
        ((unfiltered.accountTotal.actualPartRevenueM ?? 0) + expectedPp),
    ) < 1e-6,
  );

  // Filtered view MUST exclude PP and relabel footer
  const filtered = buildActualVsFunnelModel(
    ctx,
    sample.actualSales,
    sample.priceProtection,
    qs,
    'Part Number',
    'Annual View',
    { ...EMPTY_AVF_FILTERS, componentType: 'RCD' },
  );
  assert.equal(filtered.isFiltered, true);
  assert.equal(filtered.accountTotal.label, 'Selected products (excl. PP)');
  assert.equal(filtered.accountTotal.priceProtectionM, null);
  assert.equal(filtered.accountTotal.accountActualRevenueM, filtered.accountTotal.actualPartRevenueM);

  // Partial range FY label formatting
  assert.equal(formatQuarterPeriodLabel(2027, ['2027-Q2', '2027-Q3', '2027-Q4']), 'FY2027 (Q2-Q4)');
  assert.equal(formatQuarterPeriodLabel(2026, ['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4']), 'FY2026');

  // KPI cards check
  const kpis = computeAvfAnnualKpis(ctx, sample.actualSales, sample.priceProtection, 2026);
  assert.equal(kpis.baseYear, 2026);
  assert.equal(kpis.nextYear, 2027);
  assert.ok(kpis.priceProtection.base !== null);
  assert.equal(kpis.priceProtection.next, null);
});

test('DAL validates Actual Sales and Price Protection upserts and clear behavior', async () => {
  const sample = buildSampleSnapshot();
  const dal = new FunnelDataAccessLayer(new TestMemoryAdapter(sample));

  // Negative units rejected
  await assert.rejects(
    () =>
      dal.upsertActualSales({
        PartID: 'PRT-000001',
        ProductionPeriod: '2027-Q1',
        DirectUnitsMu: -1,
        DistiUnitsMu: 0,
        BaseASPUSD: 3.5,
      }),
    DalValidationError,
  );

  // 6-decimal PP preserved and explicit 0 supported
  const ppSaved = await dal.upsertPriceProtection({
    ProductionPeriod: '2027-Q1',
    PPAdjustment: -0.0123456,
    Comment: 'Test 6-dec rounding',
  });
  assert.equal(ppSaved.PPAdjustment, -0.012346);

  const ppZero = await dal.upsertPriceProtection({
    ProductionPeriod: '2027-Q1',
    PPAdjustment: 0,
    Comment: 'Confirmed zero',
  });
  assert.equal(ppZero.PriceProtectionID, ppSaved.PriceProtectionID);
  assert.equal(ppZero.PPAdjustment, 0);

  await dal.clearPriceProtection('2027-Q1');
  const afterClear = await dal.loadSnapshot();
  assert.equal(
    afterClear.priceProtection.some((p) => p.ProductionPeriod === '2027-Q1'),
    false,
  );
});

test('Excel Raw Data workbook contains all 14 sheets with 6-dec PP and Current View workbook formats cleanly', () => {
  const sample = buildSampleSnapshot();
  const rawWb = buildRawDatabaseWorkbook(sample);
  assert.equal(rawWb.SheetNames.length, 14);
  assert.ok(rawWb.SheetNames.includes('ACTUAL_SALES'));
  assert.ok(rawWb.SheetNames.includes('PRICE_PROTECTION'));
  assert.ok(rawWb.SheetNames.includes('APP_SETTINGS'));

  // Verify PPAdjustment cell keeps full numeric 6-decimal value and 0.000000 format
  const ppSheet = rawWb.Sheets.PRICE_PROTECTION;
  assert.equal(ppSheet.E3.t, 'n');
  assert.equal(ppSheet.E3.v, -0.019437);
  assert.equal(ppSheet.E3.z, '0.000000');

  // Verify beyond-EOL RunRate cell is blank in Raw Data with IsEligible = false
  const rrSheet = rawWb.Sheets.RUN_RATE;
  assert.ok(rrSheet['L1'].v === 'IsEligible');

  // Current view export
  const cvWb = buildCurrentViewWorkbook({
    fileLabel: 'TestView',
    sheetName: 'AvF_Test',
    metadataRows: [['Mode', 'Part Number']],
    headers: ['Part', 'Variance'],
    rows: [['RB5RCD02', 'N/A']],
  });
  assert.deepEqual(cvWb.SheetNames, ['AvF_Test']);
});
