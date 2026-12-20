import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAM_PROCESS_NODE_OPTIONS,
  DEVICE_DESIGN_STATUS_OPTIONS,
  PROJECT_LIFECYCLE_OPTIONS,
  buildClonedBomInputs,
  deriveProjectMpEolFromRunRates,
  formatDramProcessNodeDisplay,
  formatEntityId,
  formatKstDate,
  formatQuarterDisplay,
  generateProjectName,
  isValidQuarter,
  normalizeDramProcessNode,
  normalizeQuarter,
  parseEntityIdNumber,
  shiftQuarter,
  sortProjectsForAdjacency,
  validateBomInput,
  validatePartInput,
  validateProjectInput,
  validateVendorInput,
} from './businessRules';
import type { PartRecord, ProjectBomRecord, ProjectRecord, VendorRecord } from '../db/types';

test('DRAM process node options match exact canonical order and display names', () => {
  assert.deepEqual(
    DRAM_PROCESS_NODE_OPTIONS.map((o) => ({ code: o.code, label: o.label })),
    [
      { code: '1x', label: '1x (Arius)' },
      { code: '1y', label: '1y (Da Vinci)' },
      { code: '1z', label: '1z (Rigel)' },
      { code: '1a', label: '1a (Canopus)' },
      { code: '1b', label: '1b (Lucy)' },
      { code: '1c', label: '1c (Spica)' },
      { code: '1d', label: '1d (Procyon)' },
    ],
  );
  assert.equal(normalizeDramProcessNode('1b (Lucy)'), '1b');
  assert.equal(normalizeDramProcessNode('1C'), '1c');
  assert.equal(normalizeDramProcessNode(''), '');
  assert.equal(formatDramProcessNodeDisplay('1d'), '1d (Procyon)');
});

test('Project Life Cycle and Device Design Status match exact 6 options', () => {
  assert.deepEqual([...PROJECT_LIFECYCLE_OPTIONS], [
    'Identified',
    'Engineering Sampling',
    'Customer Sampling',
    'Mass Production',
    'EOL',
    'Cancelled',
  ]);
  assert.deepEqual([...DEVICE_DESIGN_STATUS_OPTIONS], [
    'Not Started',
    'Qualifying',
    'Qualified',
    'Mass Production',
    'EOL',
    'Dropped',
  ]);
});

test('generateProjectName follows exact canonical format without Platform or code names', () => {
  assert.equal(
    generateProjectName({
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '8000',
      DRAMProcessNode: '1b',
      ModuleType: 'RDIMM',
      Remark: 'Main',
    }),
    'SK hynix-DDR5-8000-1b-RDIMM-Main',
  );

  // Handles display value accidentally passed in and strips code name
  assert.equal(
    generateProjectName({
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '8000',
      DRAMProcessNode: '1b (Lucy)',
      ModuleType: 'RDIMM',
      Remark: 'Main',
    }),
    'SK hynix-DDR5-8000-1b-RDIMM-Main',
  );

  // Omits blank optional fields cleanly with no repeated or trailing hyphens
  assert.equal(
    generateProjectName({
      Customer: 'SK hynix',
      MemoryGeneration: 'LPDDR5X',
      Speed: '8533',
      DRAMProcessNode: '',
      ModuleType: 'SOCAMM2',
      Remark: '   ',
    }),
    'SK hynix-LPDDR5X-8533-SOCAMM2',
  );
});

test('formatKstDate converts UTC timestamps to Asia/Seoul YYYY-MM-DD', () => {
  // 2026-12-19 18:00 UTC is 2026-12-20 03:00 KST
  assert.equal(formatKstDate('2026-12-19T18:00:00.000Z'), '2026-12-20');
  assert.equal(formatKstDate('2026-12-19T10:00:00.000Z'), '2026-12-19');
  assert.equal(formatKstDate(''), '—');
});

test('isValidQuarter enforces canonical YYYY-Q# format', () => {
  assert.equal(isValidQuarter(''), true);
  assert.equal(isValidQuarter('2026-Q1'), true);
  assert.equal(isValidQuarter('2027-Q4'), true);
  assert.equal(isValidQuarter('2026-Q0'), false);
  assert.equal(isValidQuarter('2026-Q5'), false);
  assert.equal(isValidQuarter('Q1 2026'), false);
});

test('immutable ID formatting and parsing', () => {
  assert.equal(formatEntityId('PRJ', 1), 'PRJ-000001');
  assert.equal(formatEntityId('VND', 42), 'VND-000042');
  assert.equal(formatEntityId('PRT', 120), 'PRT-000120');
  assert.equal(formatEntityId('BOM', 7), 'BOM-000007');
  assert.equal(parseEntityIdNumber('PRJ-000015', 'PRJ'), 15);
  assert.equal(parseEntityIdNumber('INVALID', 'PRJ'), 0);
});

test('uniqueness validations reject case-insensitive duplicates', () => {
  const vendors: VendorRecord[] = [
    {
      VendorID: 'VND-000001',
      VendorName: 'Rambus',
      IsRambus: true,
      VendorComment: '',
      CreatedAt: '2026-01-01T00:00:00.000Z',
      UpdatedAt: '2026-01-01T00:00:00.000Z',
      RecordVersion: 1,
    },
  ];
  assert.equal(
    validateVendorInput({ VendorName: ' rambus ', IsRambus: false, VendorComment: '' }, vendors).valid,
    false,
  );
  assert.equal(
    validateVendorInput({ VendorName: 'Renesas', IsRambus: false, VendorComment: '' }, vendors).valid,
    true,
  );

  const parts: PartRecord[] = [
    {
      PartID: 'PRT-000001',
      VendorID: 'VND-000001',
      PartNumber: 'RB5RCD02',
      ComponentType: 'RCD',
      DeviceFamily: 'Gen5',
      PartComment: '',
      CreatedAt: '2026-01-01T00:00:00.000Z',
      UpdatedAt: '2026-01-01T00:00:00.000Z',
      RecordVersion: 1,
    },
  ];
  assert.equal(
    validatePartInput(
      {
        VendorID: 'VND-000001',
        PartNumber: 'rb5rcd02',
        ComponentType: 'RCD',
        DeviceFamily: '',
        PartComment: '',
      },
      parts,
      vendors,
    ).valid,
    false,
  );

  const projects: ProjectRecord[] = [
    {
      ProjectID: 'PRJ-000001',
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '8000',
      DRAMProcessNode: '1b',
      ModuleType: 'RDIMM',
      Platform: 'Venice',
      Remark: 'Main',
      ProjectName: 'SK hynix-DDR5-8000-1b-RDIMM-Main',
      OriginalMPStart: '2026-Q3',
      CurrentMPStart: '2026-Q3',
      OriginalEOL: '',
      CurrentEOL: '',
      LifeCycle: 'Identified',
      LifeCycleEffectiveQuarter: '',
      ProjectComment: '',
      CreatedAt: '2026-01-01T00:00:00.000Z',
      UpdatedAt: '2026-01-01T00:00:00.000Z',
      RecordVersion: 1,
    },
  ];
  const bom: ProjectBomRecord[] = [
    {
      BOMID: 'BOM-000001',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000001',
      ComponentDemandGroup: 'RCD',
      QtyPerModule: 1,
      DesignStatus: 'Qualified',
      DesignStatusEffectiveQuarter: '2026-Q2',
      DesignStatusLastUpdated: '2026-01-01T00:00:00.000Z',
      DeviceComment: 'Existing comment',
      CreatedAt: '2026-01-01T00:00:00.000Z',
      UpdatedAt: '2026-01-01T00:00:00.000Z',
      RecordVersion: 1,
    },
  ];
  assert.equal(
    validateBomInput(
      {
        ProjectID: 'PRJ-000001',
        PartID: 'PRT-000001',
        ComponentDemandGroup: 'RCD',
        QtyPerModule: 1,
        DesignStatus: 'Not Started',
        DesignStatusEffectiveQuarter: '',
        DeviceComment: '',
      },
      bom,
      projects,
      parts,
    ).valid,
    false,
  );
});

test('validateProjectInput rejects invalid quarter and non-numeric speed', () => {
  const result = validateProjectInput({
    Customer: 'SK hynix',
    MemoryGeneration: 'DDR5',
    Speed: 'fast',
    DRAMProcessNode: '1b',
    ModuleType: 'RDIMM',
    Platform: 'Venice',
    Remark: 'Main',
    OriginalMPStart: '2026Q3',
    CurrentMPStart: '',
    OriginalEOL: '',
    CurrentEOL: '',
    LifeCycle: 'Identified',
    LifeCycleEffectiveQuarter: '',
    ProjectComment: '',
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.Speed);
  assert.ok(result.errors.OriginalMPStart);
});

test('buildClonedBomInputs resets DesignStatus to Not Started and clears history fields', () => {
  const sourceBom: ProjectBomRecord[] = [
    {
      BOMID: 'BOM-000001',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000001',
      ComponentDemandGroup: 'RCD',
      QtyPerModule: 2,
      DesignStatus: 'Mass Production',
      DesignStatusEffectiveQuarter: '2026-Q1',
      DesignStatusLastUpdated: '2026-01-01T00:00:00.000Z',
      DeviceComment: 'Old note',
      CreatedAt: '2026-01-01T00:00:00.000Z',
      UpdatedAt: '2026-01-01T00:00:00.000Z',
      RecordVersion: 3,
    },
  ];
  const cloned = buildClonedBomInputs('PRJ-000002', sourceBom);
  assert.equal(cloned.length, 1);
  assert.equal(cloned[0].ProjectID, 'PRJ-000002');
  assert.equal(cloned[0].PartID, 'PRT-000001');
  assert.equal(cloned[0].QtyPerModule, 2);
  assert.equal(cloned[0].DesignStatus, 'Not Started');
  assert.equal(cloned[0].DesignStatusEffectiveQuarter, '');
  assert.equal(cloned[0].DeviceComment, '');
});

test('sortProjectsForAdjacency keeps Main/Sub and DRAM nodes visually adjacent', () => {
  const make = (id: string, node: '1b' | '1c', remark: string): ProjectRecord => ({
    ProjectID: id,
    Customer: 'SK hynix',
    MemoryGeneration: 'DDR5',
    Speed: '8000',
    DRAMProcessNode: node,
    ModuleType: 'RDIMM',
    Platform: '',
    Remark: remark,
    ProjectName: `SK hynix-DDR5-8000-${node}-RDIMM-${remark}`,
    OriginalMPStart: '',
    CurrentMPStart: '',
    OriginalEOL: '',
    CurrentEOL: '',
    LifeCycle: 'Identified',
    LifeCycleEffectiveQuarter: '',
    ProjectComment: '',
    CreatedAt: '2026-01-01T00:00:00.000Z',
    UpdatedAt: '2026-01-01T00:00:00.000Z',
    RecordVersion: 1,
  });

  const sorted = sortProjectsForAdjacency([
    make('PRJ-3', '1c', 'Main'),
    make('PRJ-2', '1b', 'Sub'),
    make('PRJ-1', '1b', 'Main'),
  ]);
  assert.deepEqual(
    sorted.map((p) => p.ProjectID),
    ['PRJ-1', 'PRJ-2', 'PRJ-3'],
  );
});

test('normalizeQuarter converts QxYY and alternate formats into canonical YYYY-Q#', () => {
  assert.equal(normalizeQuarter("Q1'22"), '2022-Q1');
  assert.equal(normalizeQuarter("Q3’25"), '2025-Q3');
  assert.equal(normalizeQuarter('Q4 2028'), '2028-Q4');
  assert.equal(normalizeQuarter('2022Q1'), '2022-Q1');
  assert.equal(normalizeQuarter('2025-Q3'), '2025-Q3');
  assert.equal(normalizeQuarter('2026/Q2'), '2026-Q2');
  assert.equal(normalizeQuarter("1Q'22"), '2022-Q1');
  assert.equal(normalizeQuarter(''), '');
  assert.equal(isValidQuarter(normalizeQuarter("Q1'22")), true);
  assert.equal(isValidQuarter(normalizeQuarter('Q5 2026')), false);
});

test('formatQuarterDisplay formats quarters as QxYY and shiftQuarter handles year rollover', () => {
  assert.equal(formatQuarterDisplay('2022-Q1'), "Q1'22");
  assert.equal(formatQuarterDisplay('2025-Q3'), "Q3'25");
  assert.equal(formatQuarterDisplay('2029-Q4'), "Q4'29");
  assert.equal(formatQuarterDisplay("Q2'27"), "Q2'27");
  assert.equal(formatQuarterDisplay(''), '');

  assert.equal(shiftQuarter('2028-Q4', 1), '2029-Q1');
  assert.equal(shiftQuarter('2026-Q1', 1), '2026-Q2');
  assert.equal(shiftQuarter('2026-Q1', -1), '2025-Q4');
});

test('deriveProjectMpEolFromRunRates uses earliest >0 quarter and quarter after last >0 quarter', () => {
  const project = {
    ProjectID: 'PRJ-000001',
    CurrentMPStart: '2024-Q1',
    CurrentEOL: '2027-Q1',
  };

  const derived = deriveProjectMpEolFromRunRates(
    project,
    [
      { SnapshotID: 'SNP-000001', ProjectID: 'PRJ-000001', ProductionPeriod: '2021-Q4', RunRateMu: 0 },
      { SnapshotID: 'SNP-000001', ProjectID: 'PRJ-000001', ProductionPeriod: '2022-Q1', RunRateMu: 0.5 },
      { SnapshotID: 'SNP-000001', ProjectID: 'PRJ-000001', ProductionPeriod: '2025-Q4', RunRateMu: 1.2 },
      { SnapshotID: 'SNP-000001', ProjectID: 'PRJ-000001', ProductionPeriod: '2026-Q1', RunRateMu: 0 },
      { SnapshotID: 'SNP-000001', ProjectID: 'PRJ-000001', ProductionPeriod: '2026-Q2', RunRateMu: null },
      // Different snapshot should be ignored when activeSnapshotId is provided
      { SnapshotID: 'SNP-000002', ProjectID: 'PRJ-000001', ProductionPeriod: '2028-Q3', RunRateMu: 9 },
    ],
    'SNP-000001',
  );
  assert.equal(derived.isDerivedFromRunRate, true);
  assert.equal(derived.mpStart, '2022-Q1');
  assert.equal(derived.lastPositiveQuarter, '2025-Q4');
  assert.equal(derived.eol, '2026-Q1');
  assert.equal(formatQuarterDisplay(derived.mpStart), "Q1'22");
  assert.equal(formatQuarterDisplay(derived.eol), "Q1'26");

  // Falls back to stored values when no positive run rate exists
  const fallback = deriveProjectMpEolFromRunRates(
    project,
    [{ SnapshotID: 'SNP-000001', ProjectID: 'PRJ-000001', ProductionPeriod: '2025-Q1', RunRateMu: 0 }],
    'SNP-000001',
  );
  assert.equal(fallback.isDerivedFromRunRate, false);
  assert.equal(fallback.mpStart, '2024-Q1');
  assert.equal(fallback.eol, '2027-Q1');
});

