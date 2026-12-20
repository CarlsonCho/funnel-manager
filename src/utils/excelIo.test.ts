import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import type { DatabaseSnapshot } from '../db/types';
import { buildDefaultReferenceData } from './businessRules';
import { parseAndImportFile } from './excelIo';

function makeEmptySnapshot(): DatabaseSnapshot {
  return {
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
    counters: {
      PRJ: 0,
      VND: 0,
      PRT: 0,
      BOM: 0,
      HST: 0,
      SNP: 0,
      RR: 0,
      MS: 0,
      ASP: 0,
      SEQ: 0,
      FRZ: 0,
      ACT: 0,
      PP: 0,
    },
  };
}

test('Excel import maps *Quarter MP/EOL columns, normalizes QxYY values, and infers IsRambus when omitted', async () => {
  const wb = XLSX.utils.book_new();

  const vendorsWs = XLSX.utils.json_to_sheet([
    { VendorID: 'VND-000001', VendorName: 'Rambus' },
    { VendorID: 'VND-000002', VendorName: 'Renesas' },
  ]);
  XLSX.utils.book_append_sheet(wb, vendorsWs, 'VENDORS');

  const projectsWs = XLSX.utils.json_to_sheet([
    {
      ProjectID: 'PRJ-000001',
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '5600',
      DRAMProcessNode: '1b',
      ModuleType: 'RDIMM',
      Remark: 'Main',
      OriginalMPStartQuarter: "Q1'22",
      MPStartQuarter: "Q2'22",
      OriginalEOLQuarter: "Q4'25",
      CurrentEOLQuarter: "Q2'26",
      LifeCycle: 'Mass Production',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, projectsWs, 'PROJECTS');

  const snapshotsWs = XLSX.utils.json_to_sheet([
    {
      SnapshotID: 'SNP-000001',
      SnapshotName: 'Dec-2026',
      SnapshotMonth: '2026-12',
      SnapshotStatus: 'Current',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, snapshotsWs, 'SNAPSHOTS');

  const runRateWs = XLSX.utils.json_to_sheet([
    {
      SnapshotID: 'SNP-000001',
      ProjectID: 'PRJ-000001',
      ProductionPeriod: "Q1'22",
      RunRateMu: 1.5,
    },
    {
      SnapshotID: 'SNP-000001',
      ProjectID: 'PRJ-000001',
      ProductionPeriod: "Q4'25",
      RunRateMu: 0.8,
    },
    {
      SnapshotID: 'SNP-000001',
      ProjectID: 'PRJ-000001',
      ProductionPeriod: "Q1'26",
      RunRateMu: 0,
    },
  ]);
  XLSX.utils.book_append_sheet(wb, runRateWs, 'RUN_RATE');

  const rawBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array;
  const copy = new Uint8Array(rawBuf);
  const file = new File([copy], 'test_import.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const { snapshot, summary } = await parseAndImportFile(file, makeEmptySnapshot(), 'replace');
  assert.equal(summary.errors.length, 0);
  assert.equal(snapshot.projects.length, 1);
  assert.equal(snapshot.projects[0].OriginalMPStart, '2022-Q1');
  assert.equal(snapshot.projects[0].CurrentMPStart, '2022-Q2');
  assert.equal(snapshot.projects[0].OriginalEOL, '2025-Q4');
  assert.equal(snapshot.projects[0].CurrentEOL, '2026-Q2');

  assert.equal(snapshot.vendors.find((v) => v.VendorID === 'VND-000001')?.IsRambus, true);
  assert.equal(snapshot.vendors.find((v) => v.VendorID === 'VND-000002')?.IsRambus, false);

  assert.equal(snapshot.runRates.length, 3);
  assert.deepEqual(
    snapshot.runRates.map((r) => r.ProductionPeriod),
    ['2022-Q1', '2025-Q4', '2026-Q1'],
  );
});
