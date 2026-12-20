import type {
  ActualSalesRecord,
  AppSettingRecord,
  AspRecord,
  DatabaseSnapshot,
  MarketShareRecord,
  PartRecord,
  PriceProtectionRecord,
  ProjectBomRecord,
  ProjectRecord,
  RunRateRecord,
  SnapshotRecord,
  StatusHistoryRecord,
  VendorRecord,
} from '../db/types';
import { buildDefaultReferenceData, generateProjectName } from './businessRules';
import { CALC_VERSION, generateQuarterRange, parseQuarter } from '../engine/calculations';

/**
 * Optional deterministic sample dataset strictly for UI testing.
 * Never auto-loaded into the default live database.
 * Includes Phase 1 master data plus Phase 2 Snapshot (one Current Dec-2026),
 * append-only STATUS_HISTORY, Run Rate, Market Share, and ASP records.
 */
export function buildSampleSnapshot(): DatabaseSnapshot {
  const created = '2026-10-15T01:30:00.000Z';
  const updated = '2026-12-18T06:45:00.000Z';
  const snapId = 'SNP-000001';

  const vendors: VendorRecord[] = [
    {
      VendorID: 'VND-000001',
      VendorName: 'Rambus',
      IsRambus: true,
      VendorComment: 'Primary interface chip supplier for DDR5/MRDIMM RCD, MRCD, MDB, PMIC, SPD Hub.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      VendorID: 'VND-000002',
      VendorName: 'Renesas',
      IsRambus: false,
      VendorComment: 'Alternate source for DDR5 RCD, PMIC, and SPD Hub.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      VendorID: 'VND-000003',
      VendorName: 'Montage Technology',
      IsRambus: false,
      VendorComment: 'Memory interface supplier for DDR5 server modules.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      VendorID: 'VND-000004',
      VendorName: 'MPS',
      IsRambus: false,
      VendorComment: 'Power management IC supplier for server and client modules.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      VendorID: 'VND-000005',
      VendorName: 'Infineon',
      IsRambus: false,
      VendorComment: 'PMIC and voltage regulator partner.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
  ];

  const parts: PartRecord[] = [
    {
      PartID: 'PRT-000001',
      VendorID: 'VND-000001',
      PartNumber: 'RB5RCD02-8000',
      ComponentType: 'RCD',
      DeviceFamily: 'DDR5 Gen5',
      PartComment: '8000 MT/s high-speed RCD',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000002',
      VendorID: 'VND-000001',
      PartNumber: 'RB5MRCD01-8800',
      ComponentType: 'MRCD',
      DeviceFamily: 'MRDIMM Gen1',
      PartComment: 'Multiplexed RCD for 8800 MT/s MRDIMM',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000003',
      VendorID: 'VND-000001',
      PartNumber: 'RB5MDB01-8800',
      ComponentType: 'MDB',
      DeviceFamily: 'MRDIMM Gen1',
      PartComment: 'Multiplexed data buffer (10 pcs per module)',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000004',
      VendorID: 'VND-000001',
      PartNumber: 'RB5PMIC5030',
      ComponentType: 'PMIC',
      DeviceFamily: 'Server PMIC5030',
      PartComment: 'High-efficiency server PMIC',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000005',
      VendorID: 'VND-000001',
      PartNumber: 'RB5SPD5118',
      ComponentType: 'SPD Hub',
      DeviceFamily: 'SPD5118',
      PartComment: 'I3C-capable SPD Hub',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000006',
      VendorID: 'VND-000001',
      PartNumber: 'RB5TS5111',
      ComponentType: 'TS',
      DeviceFamily: 'TS5111',
      PartComment: 'On-DIMM temperature sensor',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000007',
      VendorID: 'VND-000001',
      PartNumber: 'RB5CKD01-7200',
      ComponentType: 'CKD',
      DeviceFamily: 'Client CKD',
      PartComment: 'Clock driver for CUDIMM/CSODIMM',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000008',
      VendorID: 'VND-000002',
      PartNumber: 'RRG5RCD02-8000',
      ComponentType: 'RCD',
      DeviceFamily: 'DDR5 Gen5',
      PartComment: 'Second-source 8000 MT/s RCD',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000009',
      VendorID: 'VND-000003',
      PartNumber: 'M88DDR5RCD04',
      ComponentType: 'RCD',
      DeviceFamily: 'DDR5 Gen4',
      PartComment: '6400 MT/s RCD',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000010',
      VendorID: 'VND-000004',
      PartNumber: 'MP5479-C',
      ComponentType: 'PMIC',
      DeviceFamily: 'Server PMIC5030',
      PartComment: 'Dual-source server PMIC',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PartID: 'PRT-000011',
      VendorID: 'VND-000005',
      PartNumber: 'IFX-VR5100',
      ComponentType: 'VR',
      DeviceFamily: 'SOCAMM Power',
      PartComment: 'High-density voltage regulator',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
  ];

  const rawProjects: Array<Omit<ProjectRecord, 'ProjectName'>> = [
    {
      ProjectID: 'PRJ-000001',
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '8000',
      DRAMProcessNode: '1b',
      ModuleType: 'RDIMM',
      Platform: 'Venice',
      Remark: 'Main',
      OriginalMPStart: '2026-Q3',
      CurrentMPStart: '2026-Q3',
      OriginalEOL: '2029-Q2',
      CurrentEOL: '2029-Q4',
      LifeCycle: 'Customer Sampling',
      LifeCycleEffectiveQuarter: '2026-Q1',
      ProjectComment: 'Primary 1b server RDIMM lane for next-gen AMD/Intel platforms.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 2,
    },
    {
      ProjectID: 'PRJ-000002',
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '8000',
      DRAMProcessNode: '1b',
      ModuleType: 'RDIMM',
      Platform: 'Venice',
      Remark: 'Sub',
      OriginalMPStart: '2026-Q4',
      CurrentMPStart: '2026-Q4',
      OriginalEOL: '2029-Q2',
      CurrentEOL: '2029-Q4',
      LifeCycle: 'Engineering Sampling',
      LifeCycleEffectiveQuarter: '2026-Q2',
      ProjectComment: 'Sub-line SKU paired with Main 1b RDIMM.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      ProjectID: 'PRJ-000003',
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '8000',
      DRAMProcessNode: '1c',
      ModuleType: 'RDIMM',
      Platform: 'Oak Stream',
      Remark: 'Main',
      OriginalMPStart: '2027-Q1',
      CurrentMPStart: '2027-Q1',
      OriginalEOL: '2030-Q4',
      CurrentEOL: '2030-Q4',
      LifeCycle: 'Identified',
      LifeCycleEffectiveQuarter: '2026-Q4',
      ProjectComment: 'Node transition from 1b (Lucy) to 1c (Spica).',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      ProjectID: 'PRJ-000004',
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '6400',
      DRAMProcessNode: '1a',
      ModuleType: 'RDIMM',
      Platform: 'Granite Rapids',
      Remark: 'Main',
      OriginalMPStart: '2025-Q2',
      CurrentMPStart: '2025-Q2',
      OriginalEOL: '2028-Q1',
      CurrentEOL: '2028-Q2',
      LifeCycle: 'Mass Production',
      LifeCycleEffectiveQuarter: '2025-Q2',
      ProjectComment: 'Volume server DDR5 6400 RDIMM baseline (EOL inclusive at 2028-Q2).',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 3,
    },
    {
      ProjectID: 'PRJ-000005',
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '8800',
      DRAMProcessNode: '1b',
      ModuleType: 'MRDIMM',
      Platform: 'Diamond Rapids',
      Remark: 'Main',
      OriginalMPStart: '2026-Q4',
      CurrentMPStart: '2027-Q1',
      OriginalEOL: '2030-Q2',
      CurrentEOL: '2030-Q2',
      LifeCycle: 'Customer Sampling',
      LifeCycleEffectiveQuarter: '2026-Q2',
      ProjectComment: 'High-bandwidth AI server MRDIMM qualification.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 2,
    },
    {
      ProjectID: 'PRJ-000006',
      Customer: 'SK hynix',
      MemoryGeneration: 'DDR5',
      Speed: '7200',
      DRAMProcessNode: '1b',
      ModuleType: 'CUDIMM',
      Platform: 'Nova Lake',
      Remark: '',
      OriginalMPStart: '2026-Q3',
      CurrentMPStart: '2026-Q3',
      OriginalEOL: '2028-Q4',
      CurrentEOL: '2028-Q4',
      LifeCycle: 'Engineering Sampling',
      LifeCycleEffectiveQuarter: '2026-Q4',
      ProjectComment: 'Resumed in 2026-Q4 after brief pause in 2026-Q2–Q3; review restored forecasts.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 3,
    },
    {
      ProjectID: 'PRJ-000007',
      Customer: 'SK hynix',
      MemoryGeneration: 'LPDDR5X',
      Speed: '8533',
      DRAMProcessNode: '1c',
      ModuleType: 'SOCAMM2',
      Platform: 'Rubin',
      Remark: 'Main',
      OriginalMPStart: '2027-Q2',
      CurrentMPStart: '2027-Q2',
      OriginalEOL: '2030-Q4',
      CurrentEOL: '2030-Q4',
      LifeCycle: 'Identified',
      LifeCycleEffectiveQuarter: '2026-Q4',
      ProjectComment: 'AI accelerator modular LPDDR5X program.',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
  ];

  const projects: ProjectRecord[] = rawProjects.map((p) => ({
    ...p,
    ProjectName: generateProjectName(p),
  }));

  const projectBom: ProjectBomRecord[] = [
    // PRJ-000001 (DDR5-8000-1b-RDIMM-Main)
    {
      BOMID: 'BOM-000001',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000001',
      ComponentDemandGroup: 'RCD',
      QtyPerModule: 1,
      DesignStatus: 'Qualified',
      DesignStatusEffectiveQuarter: '2026-Q2',
      DesignStatusLastUpdated: updated,
      DeviceComment: 'Primary RCD POR (40% share)',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 2,
    },
    {
      BOMID: 'BOM-000002',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000008',
      ComponentDemandGroup: 'RCD',
      QtyPerModule: 1,
      DesignStatus: 'Qualifying',
      DesignStatusEffectiveQuarter: '2026-Q2',
      DesignStatusLastUpdated: updated,
      DeviceComment: 'Alternate RCD qual in progress (40% share)',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      BOMID: 'BOM-000014',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000009',
      ComponentDemandGroup: 'RCD',
      QtyPerModule: 1,
      DesignStatus: 'Dropped',
      DesignStatusEffectiveQuarter: '2026-Q3',
      DesignStatusLastUpdated: updated,
      DeviceComment: 'Dropped from 2026-Q3 (was 20% share; remaining RCD sums to 80% warning)',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 2,
    },
    {
      BOMID: 'BOM-000003',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000004',
      ComponentDemandGroup: 'PMIC',
      QtyPerModule: 1,
      DesignStatus: 'Qualified',
      DesignStatusEffectiveQuarter: '2026-Q2',
      DesignStatusLastUpdated: updated,
      DeviceComment: 'Primary server PMIC',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      BOMID: 'BOM-000004',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000010',
      ComponentDemandGroup: 'PMIC',
      QtyPerModule: 1,
      DesignStatus: 'Not Started',
      DesignStatusEffectiveQuarter: '',
      DesignStatusLastUpdated: created,
      DeviceComment: 'Backup candidate',
      CreatedAt: created,
      UpdatedAt: created,
      RecordVersion: 1,
    },
    {
      BOMID: 'BOM-000005',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000005',
      ComponentDemandGroup: 'SPD Hub',
      QtyPerModule: 1,
      DesignStatus: 'Mass Production',
      DesignStatusEffectiveQuarter: '2026-Q1',
      DesignStatusLastUpdated: updated,
      DeviceComment: 'Shared across DDR5 platforms',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      BOMID: 'BOM-000006',
      ProjectID: 'PRJ-000001',
      PartID: 'PRT-000006',
      ComponentDemandGroup: 'TS',
      QtyPerModule: 2,
      DesignStatus: 'Mass Production',
      DesignStatusEffectiveQuarter: '2026-Q1',
      DesignStatusLastUpdated: updated,
      DeviceComment: '2 temperature sensors per DIMM',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    // PRJ-000004 (DDR5-6400-1a-RDIMM-Main)
    {
      BOMID: 'BOM-000007',
      ProjectID: 'PRJ-000004',
      PartID: 'PRT-000009',
      ComponentDemandGroup: 'RCD',
      QtyPerModule: 1,
      DesignStatus: 'Mass Production',
      DesignStatusEffectiveQuarter: '2025-Q2',
      DesignStatusLastUpdated: updated,
      DeviceComment: 'High-volume incumbent',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      BOMID: 'BOM-000008',
      ProjectID: 'PRJ-000004',
      PartID: 'PRT-000004',
      ComponentDemandGroup: 'PMIC',
      QtyPerModule: 1,
      DesignStatus: 'Mass Production',
      DesignStatusEffectiveQuarter: '2025-Q2',
      DesignStatusLastUpdated: updated,
      DeviceComment: '',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    // PRJ-000005 (DDR5-8800-1b-MRDIMM-Main)
    {
      BOMID: 'BOM-000009',
      ProjectID: 'PRJ-000005',
      PartID: 'PRT-000002',
      ComponentDemandGroup: 'MRCD',
      QtyPerModule: 1,
      DesignStatus: 'Qualifying',
      DesignStatusEffectiveQuarter: '2026-Q3',
      DesignStatusLastUpdated: updated,
      DeviceComment: 'Key MRDIMM socket',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      BOMID: 'BOM-000010',
      ProjectID: 'PRJ-000005',
      PartID: 'PRT-000003',
      ComponentDemandGroup: 'MDB',
      QtyPerModule: 10,
      DesignStatus: 'Qualifying',
      DesignStatusEffectiveQuarter: '2026-Q3',
      DesignStatusLastUpdated: updated,
      DeviceComment: '10 data buffers per MRDIMM',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      BOMID: 'BOM-000011',
      ProjectID: 'PRJ-000005',
      PartID: 'PRT-000004',
      ComponentDemandGroup: 'PMIC',
      QtyPerModule: 2,
      DesignStatus: 'Qualified',
      DesignStatusEffectiveQuarter: '2026-Q2',
      DesignStatusLastUpdated: updated,
      DeviceComment: '',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    // PRJ-000006 (DDR5-7200-1b-CUDIMM)
    {
      BOMID: 'BOM-000012',
      ProjectID: 'PRJ-000006',
      PartID: 'PRT-000007',
      ComponentDemandGroup: 'CKD',
      QtyPerModule: 1,
      DesignStatus: 'Qualifying',
      DesignStatusEffectiveQuarter: '2026-Q2',
      DesignStatusLastUpdated: updated,
      DeviceComment: 'Client CKD qualification',
      CreatedAt: created,
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    // PRJ-000007 (LPDDR5X-8533-1c-SOCAMM2-Main)
    {
      BOMID: 'BOM-000013',
      ProjectID: 'PRJ-000007',
      PartID: 'PRT-000011',
      ComponentDemandGroup: 'VR',
      QtyPerModule: 1,
      DesignStatus: 'Not Started',
      DesignStatusEffectiveQuarter: '',
      DesignStatusLastUpdated: created,
      DeviceComment: 'Power architecture study',
      CreatedAt: created,
      UpdatedAt: created,
      RecordVersion: 1,
    },
  ];

  // Append-only STATUS_HISTORY baseline + transitions
  let hstSeq = 0;
  const statusHistory: StatusHistoryRecord[] = [];
  const pushHistory = (
    entry: Omit<StatusHistoryRecord, 'HistoryID' | 'RecordedSequence' | 'OperationID'>,
  ) => {
    hstSeq += 1;
    statusHistory.push({
      ...entry,
      HistoryID: `HST-${String(hstSeq).padStart(6, '0')}`,
      RecordedSequence: hstSeq,
      OperationID: `OP-SAMPLE-${String(hstSeq).padStart(3, '0')}`,
    });
  };

  for (const prj of projects) {
    if (prj.ProjectID === 'PRJ-000006') {
      pushHistory({
        EntityType: 'Project',
        EntityID: prj.ProjectID,
        RecordType: 'Created',
        PreviousStatus: '',
        NewStatus: 'Engineering Sampling',
        EffectiveQuarter: '2026-Q1',
        RecordedAt: created,
        SupersedesHistoryID: '',
        StateJSON: JSON.stringify({ Comment: 'Initial client CUDIMM kick-off' }),
      });
      pushHistory({
        EntityType: 'Project',
        EntityID: prj.ProjectID,
        RecordType: 'Transition',
        PreviousStatus: 'Engineering Sampling',
        NewStatus: 'Cancelled',
        EffectiveQuarter: '2026-Q2',
        RecordedAt: '2026-04-10T02:00:00.000Z',
        SupersedesHistoryID: '',
        StateJSON: JSON.stringify({ Comment: 'Temporary OEM pause' }),
      });
      pushHistory({
        EntityType: 'Project',
        EntityID: prj.ProjectID,
        RecordType: 'Transition',
        PreviousStatus: 'Cancelled',
        NewStatus: 'Engineering Sampling',
        EffectiveQuarter: '2026-Q4',
        RecordedAt: updated,
        SupersedesHistoryID: '',
        StateJSON: JSON.stringify({ Comment: 'Program resumed for 2027 ramp; review Run Rate.' }),
      });
    } else {
      pushHistory({
        EntityType: 'Project',
        EntityID: prj.ProjectID,
        RecordType: 'Created',
        PreviousStatus: '',
        NewStatus: prj.LifeCycle,
        EffectiveQuarter: prj.LifeCycleEffectiveQuarter || prj.CurrentMPStart || '',
        RecordedAt: created,
        SupersedesHistoryID: '',
        StateJSON: JSON.stringify({ ProjectName: prj.ProjectName, CurrentEOL: prj.CurrentEOL }),
      });
    }
  }

  for (const bom of projectBom) {
    if (bom.BOMID === 'BOM-000014') {
      pushHistory({
        EntityType: 'BOM',
        EntityID: bom.BOMID,
        RecordType: 'Created',
        PreviousStatus: '',
        NewStatus: 'Qualifying',
        EffectiveQuarter: '2026-Q2',
        RecordedAt: created,
        SupersedesHistoryID: '',
        StateJSON: JSON.stringify({ Comment: 'Added as 3rd-source RCD candidate (20%)' }),
      });
      pushHistory({
        EntityType: 'BOM',
        EntityID: bom.BOMID,
        RecordType: 'Transition',
        PreviousStatus: 'Qualifying',
        NewStatus: 'Dropped',
        EffectiveQuarter: '2026-Q3',
        RecordedAt: updated,
        SupersedesHistoryID: '',
        StateJSON: JSON.stringify({
          Comment: 'Dropped from 2026-Q3; 20% share NOT auto-redistributed.',
        }),
      });
    } else {
      pushHistory({
        EntityType: 'BOM',
        EntityID: bom.BOMID,
        RecordType: 'Created',
        PreviousStatus: '',
        NewStatus: bom.DesignStatus,
        EffectiveQuarter: bom.DesignStatusEffectiveQuarter,
        RecordedAt: created,
        SupersedesHistoryID: '',
        StateJSON: JSON.stringify({
          ProjectID: bom.ProjectID,
          PartID: bom.PartID,
          QtyPerModule: bom.QtyPerModule,
        }),
      });
    }
  }

  // Single Current snapshot (Dec-2026) — NO fake closed historical snapshots
  const snapshots: SnapshotRecord[] = [
    {
      SnapshotID: snapId,
      SnapshotName: 'Dec-2026',
      SnapshotMonth: '2026-12',
      SnapshotStatus: 'Current',
      CreatedAt: '2026-12-01T00:00:00.000Z',
      ClosedAt: '',
      CalcVersion: CALC_VERSION,
      StatusHistorySequence: hstSeq,
      FrozenRevisionID: '',
      RecordVersion: 1,
    },
  ];

  const sampleQuarters = generateQuarterRange('2026-Q1', '2028-Q4');

  // Run Rate data (Mu) — includes positive, explicit 0, blank/omitted, and protected stored values
  let rrCount = 0;
  const runRates: RunRateRecord[] = [];
  const addRr = (
    projectId: string,
    period: string,
    mu: number | null,
    source: string,
    comment = '',
  ) => {
    const pq = parseQuarter(period);
    if (!pq) return;
    rrCount += 1;
    runRates.push({
      RunRateID: `RR-${String(rrCount).padStart(6, '0')}`,
      SnapshotID: snapId,
      ProjectID: projectId,
      ProductionYear: pq.year,
      ProductionQuarter: pq.quarter,
      ProductionPeriod: pq.period,
      RunRateMu: mu,
      Source: source,
      Comment: comment,
      UpdatedAt: updated,
      RecordVersion: 1,
    });
  };

  // PRJ-000001 ramp
  const prj1Rr: Record<string, number> = {
    '2026-Q1': 0.2,
    '2026-Q2': 0.8,
    '2026-Q3': 2.5,
    '2026-Q4': 4.0,
    '2027-Q1': 5.5,
    '2027-Q2': 6.8,
    '2027-Q3': 7.5,
    '2027-Q4': 8.0,
    '2028-Q1': 7.2,
    '2028-Q2': 6.5,
    '2028-Q3': 5.8,
    '2028-Q4': 5.0,
  };
  for (const [q, val] of Object.entries(prj1Rr)) {
    addRr('PRJ-000001', q, val, 'SK hynix Account Plan', q === '2026-Q3' ? 'MP ramp start' : '');
  }

  // PRJ-000002 sub line
  const prj2Rr: Record<string, number> = {
    '2026-Q4': 0.6,
    '2027-Q1': 1.2,
    '2027-Q2': 1.8,
    '2027-Q3': 2.1,
    '2027-Q4': 2.4,
    '2028-Q1': 2.2,
    '2028-Q2': 2.0,
    '2028-Q3': 1.8,
    '2028-Q4': 1.5,
  };
  for (const [q, val] of Object.entries(prj2Rr)) {
    addRr('PRJ-000002', q, val, 'Customer Guidance');
  }

  // PRJ-000004 (CurrentEOL = 2028-Q2; store 2028-Q3/Q4 values to confirm read-only N/A protection)
  const prj4Rr: Record<string, number> = {
    '2026-Q1': 12.0,
    '2026-Q2': 11.5,
    '2026-Q3': 10.2,
    '2026-Q4': 9.0,
    '2027-Q1': 7.4,
    '2027-Q2': 6.0,
    '2027-Q3': 4.5,
    '2027-Q4': 3.2,
    '2028-Q1': 2.0,
    '2028-Q2': 1.1,
    '2028-Q3': 0.4, // Beyond Project EOL -> preserved & shown as gray N/A
    '2028-Q4': 0.2, // Beyond Project EOL -> preserved & shown as gray N/A
  };
  for (const [q, val] of Object.entries(prj4Rr)) {
    addRr('PRJ-000004', q, val, 'Historical Backlog');
  }

  // PRJ-000005 MRDIMM: demonstrate blank (2026-Q1 omitted) vs explicit 0 (2026-Q2)
  addRr('PRJ-000005', '2026-Q2', 0, 'Customer Guidance', 'Confirmed zero shipments pre-MP');
  addRr('PRJ-000005', '2026-Q3', 0.3, 'FAE Estimate');
  addRr('PRJ-000005', '2026-Q4', 0.9, 'FAE Estimate');
  addRr('PRJ-000005', '2027-Q1', 2.0, 'SK hynix Account Plan');
  addRr('PRJ-000005', '2027-Q2', 3.4, 'SK hynix Account Plan');
  addRr('PRJ-000005', '2027-Q3', 4.6, 'SK hynix Account Plan');
  addRr('PRJ-000005', '2027-Q4', 5.8, 'SK hynix Account Plan');
  addRr('PRJ-000005', '2028-Q1', 6.4, 'SK hynix Account Plan');
  addRr('PRJ-000005', '2028-Q2', 6.8, 'SK hynix Account Plan');
  addRr('PRJ-000005', '2028-Q3', 7.2, 'SK hynix Account Plan');
  addRr('PRJ-000005', '2028-Q4', 7.5, 'SK hynix Account Plan');

  // PRJ-000006 CUDIMM: Cancelled 2026-Q2..Q3, resumed 2026-Q4 (amber review warning on restored values)
  addRr('PRJ-000006', '2026-Q1', 0.1, 'Initial Forecast');
  addRr('PRJ-000006', '2026-Q2', 0.5, 'Prior Forecast', 'Preserved while Cancelled');
  addRr('PRJ-000006', '2026-Q3', 1.0, 'Prior Forecast', 'Preserved while Cancelled');
  addRr('PRJ-000006', '2026-Q4', 1.4, 'Prior Forecast', 'Restored after resume — please verify');
  addRr('PRJ-000006', '2027-Q1', 2.2, 'Prior Forecast', 'Restored after resume — please verify');
  addRr('PRJ-000006', '2027-Q2', 2.8, 'Prior Forecast', 'Restored after resume — please verify');

  // Market Share data (decimal 0.00-1.00 internally)
  let msCount = 0;
  const marketShares: MarketShareRecord[] = [];
  const addMs = (bomId: string, period: string, share: number | null, comment = '') => {
    const pq = parseQuarter(period);
    if (!pq) return;
    msCount += 1;
    marketShares.push({
      MarketShareID: `MS-${String(msCount).padStart(6, '0')}`,
      SnapshotID: snapId,
      BOMID: bomId,
      ProductionYear: pq.year,
      ProductionQuarter: pq.quarter,
      ProductionPeriod: pq.period,
      MarketShare: share,
      Comment: comment,
      UpdatedAt: updated,
      RecordVersion: 1,
    });
  };

  for (const q of sampleQuarters) {
    // PRJ-000001 RCD: 40% + 40% + 20% (Dropped at 2026-Q3 => 80% warning from 2026-Q3 onward!)
    if (q >= '2026-Q2') {
      addMs('BOM-000001', q, 0.4, 'Rambus primary allocation');
      addMs('BOM-000002', q, 0.4, 'Renesas 2nd source');
      addMs('BOM-000014', q, 0.2, q >= '2026-Q3' ? 'Preserved after Dropped' : '3rd source');
    }
    // PRJ-000001 PMIC: Rambus 100% from 2026-Q2
    if (q >= '2026-Q2') {
      addMs('BOM-000003', q, 1.0);
    }
    // PRJ-000001 SPD Hub & TS: Rambus 100%
    addMs('BOM-000005', q, 1.0);
    addMs('BOM-000006', q, 1.0);

    // PRJ-000004 (EOL inclusive 2028-Q2): Montage RCD 100%, Rambus PMIC 100%
    addMs('BOM-000007', q, 1.0);
    addMs('BOM-000008', q, 1.0);

    // PRJ-000005 MRDIMM
    if (q >= '2026-Q3') {
      addMs('BOM-000009', q, 0.65, 'Rambus lead share');
      addMs('BOM-000010', q, 0.6);
    }
    if (q >= '2026-Q2') {
      addMs('BOM-000011', q, 0.7);
    }

    // PRJ-000006 CUDIMM CKD
    if (q >= '2026-Q2') {
      addMs('BOM-000012', q, 0.5);
    }
  }

  // Global ASP data (USD/unit) — slight quarterly erosion so Weighted ASP != simple average
  let aspCount = 0;
  const asps: AspRecord[] = [];
  const baseAsps: Record<string, { start: number; step: number }> = {
    'PRT-000001': { start: 3.85, step: -0.06 }, // Rambus DDR5 8000 RCD
    'PRT-000002': { start: 5.9, step: -0.09 },  // Rambus MRCD
    'PRT-000003': { start: 2.35, step: -0.04 }, // Rambus MDB (10x per module)
    'PRT-000004': { start: 2.6, step: -0.05 },  // Rambus PMIC5030
    'PRT-000005': { start: 0.78, step: -0.01 }, // Rambus SPD Hub
    'PRT-000006': { start: 0.42, step: -0.005 }, // Rambus TS
    'PRT-000007': { start: 1.95, step: -0.03 }, // Rambus CKD
    'PRT-000008': { start: 3.65, step: -0.06 }, // Renesas RCD
    'PRT-000009': { start: 2.75, step: -0.05 }, // Montage RCD
    'PRT-000010': { start: 2.4, step: -0.04 },  // MPS PMIC
    'PRT-000011': { start: 3.2, step: -0.05 },  // Infineon VR
  };

  sampleQuarters.forEach((q, idx) => {
    const pq = parseQuarter(q);
    if (!pq) return;
    for (const [partId, cfg] of Object.entries(baseAsps)) {
      aspCount += 1;
      const val = Math.max(0.25, Number((cfg.start + cfg.step * idx).toFixed(3)));
      asps.push({
        ASPID: `ASP-${String(aspCount).padStart(6, '0')}`,
        SnapshotID: snapId,
        PartID: partId,
        ProductionYear: pq.year,
        ProductionQuarter: pq.quarter,
        ProductionPeriod: pq.period,
        ASPUSD: val,
        Comment: idx === 0 ? '2026 baseline pricing' : '',
        UpdatedAt: updated,
        RecordVersion: 1,
      });
    }
  });

  // Phase 4: Actual Sales (Rambus parts, independent from snapshots)
  // Covers 2026-Q1..2026-Q4 for realistic Actual vs Funnel comparison, incl. Direct+Disti split & Incomplete/Actual-Only cases
  let actCount = 0;
  const actualSales: ActualSalesRecord[] = [];
  const addAct = (
    partId: string,
    period: string,
    directMu: number | null,
    distiMu: number | null,
    baseAsp: number | null,
    distiMargin = 0.03,
    comment = '',
  ) => {
    const pq = parseQuarter(period);
    if (!pq) return;
    actCount += 1;
    actualSales.push({
      ActualSalesID: `ACT-${String(actCount).padStart(6, '0')}`,
      PartID: partId,
      ProductionYear: pq.year,
      ProductionQuarter: pq.quarter,
      ProductionPeriod: pq.period,
      DirectUnitsMu: directMu,
      DistiUnitsMu: distiMu,
      BaseASPUSD: baseAsp,
      DistiMargin: distiMargin,
      Comment: comment,
      UpdatedAt: updated,
      RecordVersion: 1,
    });
  };

  // PRT-000001: Rambus DDR5 8000 RCD
  addAct('PRT-000001', '2026-Q2', 0.25, 0.08, 3.82, 0.03, 'Early ramp mix via direct + disti');
  addAct('PRT-000001', '2026-Q3', 0.78, 0.26, 3.74, 0.03, 'Matched Q3 actuals');
  addAct('PRT-000001', '2026-Q4', 1.28, 0.38, 3.68, 0.03, 'Strong hyperscaler pull-in');

  // PRT-000002: Rambus MRCD (Actual Only in 2026-Q2 before BOM eligibility 2026-Q3)
  addAct('PRT-000002', '2026-Q2', 0.04, 0, 5.95, 0.03, 'Engineering sample billed shipment (Actual Only)');
  addAct('PRT-000002', '2026-Q3', 0.14, 0.05, 5.82, 0.03);
  addAct('PRT-000002', '2026-Q4', 0.42, 0.12, 5.71, 0.03);

  // PRT-000003: Rambus MDB (10x per module)
  addAct('PRT-000003', '2026-Q3', 1.35, 0.4, 2.31, 0.03);
  addAct('PRT-000003', '2026-Q4', 3.9, 1.2, 2.27, 0.03);

  // PRT-000004: Rambus PMIC5030 (major volume driver)
  addAct('PRT-000004', '2026-Q1', 9.2, 2.6, 2.62, 0.03, 'Q1 server PMIC volume');
  addAct('PRT-000004', '2026-Q2', 9.4, 2.8, 2.57, 0.03);
  addAct('PRT-000004', '2026-Q3', 10.1, 3.2, 2.51, 0.03);
  addAct('PRT-000004', '2026-Q4', 11.4, 3.5, 2.47, 0.03);

  // PRT-000005: Rambus SPD Hub
  addAct('PRT-000005', '2026-Q1', 0.18, 0.04, 0.79, 0.03);
  addAct('PRT-000005', '2026-Q2', 0.6, 0.18, 0.77, 0.03);
  addAct('PRT-000005', '2026-Q3', 1.9, 0.55, 0.76, 0.03);
  addAct('PRT-000005', '2026-Q4', 3.1, 0.85, 0.75, 0.03);

  // PRT-000006: Rambus TS (2x per DIMM; 2026-Q4 left missing BaseASP to demonstrate Incomplete state)
  addAct('PRT-000006', '2026-Q1', 0.3, 0.09, 0.42, 0.03);
  addAct('PRT-000006', '2026-Q2', 1.2, 0.35, 0.415, 0.03);
  addAct('PRT-000006', '2026-Q3', 3.7, 1.1, 0.41, 0.03);
  addAct('PRT-000006', '2026-Q4', 6.1, 1.7, null, 0.03, 'Base ASP pending final Q4 close');

  // PRT-000007: Rambus CKD (2026-Q2..Q3 Actual Only while CUDIMM project paused)
  addAct('PRT-000007', '2026-Q4', 0.52, 0.15, 1.91, 0.03, 'Post-resume CKD shipments');

  // Phase 4: Account-level Price Protection (6-decimal precision, explicit zero, and PP-only quarter example)
  const priceProtection: PriceProtectionRecord[] = [
    {
      PriceProtectionID: 'PP-000001',
      ProductionYear: 2025,
      ProductionQuarter: 4,
      ProductionPeriod: '2025-Q4',
      PPAdjustment: -0.0125,
      Comment: 'PP-only prior-year rebate settlement (no 2025-Q4 actual sales loaded)',
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PriceProtectionID: 'PP-000002',
      ProductionYear: 2026,
      ProductionQuarter: 1,
      ProductionPeriod: '2026-Q1',
      PPAdjustment: -0.019437,
      Comment: 'Q1 contractual distributor price protection credit',
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PriceProtectionID: 'PP-000003',
      ProductionYear: 2026,
      ProductionQuarter: 2,
      ProductionPeriod: '2026-Q2',
      PPAdjustment: 0,
      Comment: 'Explicit zero — confirmed no PP claim for Q2',
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PriceProtectionID: 'PP-000004',
      ProductionYear: 2026,
      ProductionQuarter: 3,
      ProductionPeriod: '2026-Q3',
      PPAdjustment: -0.041256,
      Comment: 'Q3 PMIC/RCD inventory price adjustment',
      UpdatedAt: updated,
      RecordVersion: 1,
    },
    {
      PriceProtectionID: 'PP-000005',
      ProductionYear: 2026,
      ProductionQuarter: 4,
      ProductionPeriod: '2026-Q4',
      PPAdjustment: 0.008125,
      Comment: 'Q4 true-up reversal credit',
      UpdatedAt: updated,
      RecordVersion: 1,
    },
  ];

  // Phase 4: APP_SETTINGS metadata
  const appSettings: AppSettingRecord[] = [
    {
      Key: 'SchemaVersion',
      Value: '4',
      Description: 'SK hynix Funnel Manager V2.0 database schema version',
      UpdatedAt: updated,
    },
    {
      Key: 'DefaultDistiMargin',
      Value: '0.03',
      Description: 'Default distributor margin (decimal fraction, 0.03 = 3%)',
      UpdatedAt: updated,
    },
    {
      Key: 'DisplayTimezone',
      Value: 'Asia/Seoul',
      Description: 'UI display timezone for stored UTC timestamps',
      UpdatedAt: updated,
    },
  ];

  return {
    projects,
    vendors,
    parts,
    projectBom,
    referenceData: buildDefaultReferenceData(),
    statusHistory,
    snapshots,
    runRates,
    marketShares,
    asps,
    frozenSnapshots: [],
    actualSales,
    priceProtection,
    appSettings,
    counters: {
      PRJ: 7,
      VND: 5,
      PRT: 11,
      BOM: 14,
      HST: hstSeq,
      SNP: 1,
      RR: rrCount,
      MS: msCount,
      ASP: aspCount,
      SEQ: hstSeq,
      FRZ: 0,
      ACT: actCount,
      PP: priceProtection.length,
    },
  };
}
