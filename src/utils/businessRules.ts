import type {
  DeviceDesignStatus,
  DramProcessNodeCode,
  PartInput,
  PartRecord,
  ProjectBomInput,
  ProjectBomRecord,
  ProjectInput,
  ProjectLifeCycle,
  ProjectRecord,
  ReferenceDataRecord,
  RunRateRecord,
  ValidationResult,
  VendorInput,
  VendorRecord,
} from '../db/types';

export interface DramProcessNodeOption {
  code: Exclude<DramProcessNodeCode, ''>;
  codeName: string;
  label: string;
  sortOrder: number;
}

export const DRAM_PROCESS_NODE_OPTIONS: readonly DramProcessNodeOption[] = [
  { code: '1x', codeName: 'Arius', label: '1x (Arius)', sortOrder: 1 },
  { code: '1y', codeName: 'Da Vinci', label: '1y (Da Vinci)', sortOrder: 2 },
  { code: '1z', codeName: 'Rigel', label: '1z (Rigel)', sortOrder: 3 },
  { code: '1a', codeName: 'Canopus', label: '1a (Canopus)', sortOrder: 4 },
  { code: '1b', codeName: 'Lucy', label: '1b (Lucy)', sortOrder: 5 },
  { code: '1c', codeName: 'Spica', label: '1c (Spica)', sortOrder: 6 },
  { code: '1d', codeName: 'Procyon', label: '1d (Procyon)', sortOrder: 7 },
] as const;

export const DRAM_NODE_MAP = new Map<string, DramProcessNodeOption>(
  DRAM_PROCESS_NODE_OPTIONS.map((opt) => [opt.code, opt]),
);

export const DRAM_NODE_ORDER_MAP = new Map<string, number>(
  DRAM_PROCESS_NODE_OPTIONS.map((opt) => [opt.code, opt.sortOrder]),
);

export interface StatusStyleMeta {
  dotClass: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
  hex: string;
}

export const PROJECT_LIFECYCLE_OPTIONS: readonly ProjectLifeCycle[] = [
  'Identified',
  'Engineering Sampling',
  'Customer Sampling',
  'Mass Production',
  'EOL',
  'Cancelled',
] as const;

export const PROJECT_LIFECYCLE_STYLES: Record<ProjectLifeCycle, StatusStyleMeta> = {
  Identified: {
    dotClass: 'bg-slate-400',
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-100',
    borderClass: 'border-slate-200',
    hex: '#64748B',
  },
  'Engineering Sampling': {
    dotClass: 'bg-blue-500',
    textClass: 'text-blue-700',
    bgClass: 'bg-blue-50',
    borderClass: 'border-blue-200',
    hex: '#2563EB',
  },
  'Customer Sampling': {
    dotClass: 'bg-purple-500',
    textClass: 'text-purple-700',
    bgClass: 'bg-purple-50',
    borderClass: 'border-purple-200',
    hex: '#7C3AED',
  },
  'Mass Production': {
    dotClass: 'bg-emerald-600',
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
    hex: '#16A34A',
  },
  EOL: {
    dotClass: 'bg-orange-500',
    textClass: 'text-orange-700',
    bgClass: 'bg-orange-50',
    borderClass: 'border-orange-200',
    hex: '#EA580C',
  },
  Cancelled: {
    dotClass: 'bg-red-500',
    textClass: 'text-red-700',
    bgClass: 'bg-red-50',
    borderClass: 'border-red-200',
    hex: '#DC2626',
  },
};

export const DEVICE_DESIGN_STATUS_OPTIONS: readonly DeviceDesignStatus[] = [
  'Not Started',
  'Qualifying',
  'Qualified',
  'Mass Production',
  'EOL',
  'Dropped',
] as const;

export const DEVICE_DESIGN_STATUS_STYLES: Record<DeviceDesignStatus, StatusStyleMeta> = {
  'Not Started': {
    dotClass: 'bg-slate-400',
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-100',
    borderClass: 'border-slate-200',
    hex: '#64748B',
  },
  Qualifying: {
    dotClass: 'bg-blue-500',
    textClass: 'text-blue-700',
    bgClass: 'bg-blue-50',
    borderClass: 'border-blue-200',
    hex: '#2563EB',
  },
  Qualified: {
    dotClass: 'bg-lime-500',
    textClass: 'text-lime-800',
    bgClass: 'bg-lime-50',
    borderClass: 'border-lime-200',
    hex: '#65A30D',
  },
  'Mass Production': {
    dotClass: 'bg-emerald-600',
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
    hex: '#16A34A',
  },
  EOL: {
    dotClass: 'bg-orange-500',
    textClass: 'text-orange-700',
    bgClass: 'bg-orange-50',
    borderClass: 'border-orange-200',
    hex: '#EA580C',
  },
  Dropped: {
    dotClass: 'bg-red-500',
    textClass: 'text-red-700',
    bgClass: 'bg-red-50',
    borderClass: 'border-red-200',
    hex: '#DC2626',
  },
};

export const DEFAULT_MEMORY_GENERATIONS = [
  'DDR4',
  'DDR5',
  'DDR6',
  'LPDDR5',
  'LPDDR5X',
  'LPDDR6',
] as const;

export const DEFAULT_MODULE_TYPES = [
  'RDIMM',
  'LRDIMM',
  'MRDIMM',
  'UDIMM',
  'SODIMM',
  'CUDIMM',
  'CSODIMM',
  'SOCAMM',
  'SOCAMM2',
  'LPCAMM2',
] as const;

export const DEFAULT_COMPONENT_TYPES = [
  'RCD',
  'DB',
  'MRCD',
  'MDB',
  'CKD',
  'PMIC',
  'SPD Hub',
  'TS',
  'VR',
  'Other',
] as const;

export function buildDefaultReferenceData(): ReferenceDataRecord[] {
  const records: ReferenceDataRecord[] = [];
  DEFAULT_MEMORY_GENERATIONS.forEach((code, idx) => {
    records.push({
      id: `MemoryGeneration::${code}`,
      Category: 'MemoryGeneration',
      Code: code,
      DisplayLabel: code,
      SortOrder: idx + 1,
    });
  });
  DEFAULT_MODULE_TYPES.forEach((code, idx) => {
    records.push({
      id: `ModuleType::${code}`,
      Category: 'ModuleType',
      Code: code,
      DisplayLabel: code,
      SortOrder: idx + 1,
    });
  });
  DEFAULT_COMPONENT_TYPES.forEach((code, idx) => {
    records.push({
      id: `ComponentType::${code}`,
      Category: 'ComponentType',
      Code: code,
      DisplayLabel: code,
      SortOrder: idx + 1,
    });
  });
  DRAM_PROCESS_NODE_OPTIONS.forEach((opt) => {
    records.push({
      id: `DRAMProcessNode::${opt.code}`,
      Category: 'DRAMProcessNode',
      Code: opt.code,
      DisplayLabel: opt.label,
      SortOrder: opt.sortOrder,
    });
  });
  return records;
}

/**
 * Normalizes any DRAMProcessNode input (e.g. "1b (Lucy)" or "1B") to its
 * canonical stored value ("1b") or empty string if blank/unrecognized.
 */
export function normalizeDramProcessNode(raw: string | undefined | null): DramProcessNodeCode {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  // Match canonical prefix even if user imported "1b (Lucy)"
  for (const opt of DRAM_PROCESS_NODE_OPTIONS) {
    if (
      lower === opt.code ||
      lower === opt.label.toLowerCase() ||
      lower.startsWith(`${opt.code} (`) ||
      lower.startsWith(`${opt.code} `)
    ) {
      return opt.code;
    }
  }
  return '';
}

export function formatDramProcessNodeDisplay(code: string | undefined | null): string {
  if (!code) return '';
  const normalized = normalizeDramProcessNode(code);
  if (!normalized) return code;
  return DRAM_NODE_MAP.get(normalized)?.label ?? code;
}

/**
 * Auto-generates canonical ProjectName:
 * Customer - MemoryGeneration - Speed - DRAMProcessNode (stored code only, NO code name) - ModuleType - Remark
 * Excludes Platform and code names. Joins non-blank values with single hyphen, no leading/trailing/repeated hyphens.
 */
export function generateProjectName(fields: {
  Customer?: string;
  MemoryGeneration?: string;
  Speed?: string;
  DRAMProcessNode?: string;
  ModuleType?: string;
  Remark?: string;
}): string {
  const canonicalNode = normalizeDramProcessNode(fields.DRAMProcessNode);
  const parts = [
    fields.Customer,
    fields.MemoryGeneration,
    fields.Speed,
    canonicalNode,
    fields.ModuleType,
    fields.Remark,
  ]
    .map((part) => (part ?? '').trim())
    .map((part) => part.replace(/^-+|-+$/g, '').trim())
    .filter((part) => part.length > 0);

  return parts.join('-').replace(/-{2,}/g, '-');
}

export function isValidQuarter(value: string | undefined | null): boolean {
  if (!value) return true; // Optional unless required at field level
  return /^\d{4}-Q[1-4]$/.test(value.trim());
}

function expandTwoDigitYear(yearStr: string): number {
  const num = Number.parseInt(yearStr, 10);
  if (yearStr.length === 4) return num;
  return num <= 69 ? 2000 + num : 1900 + num;
}

/**
 * Normalizes common quarter notations (e.g. "2022-Q1", "2022Q1", "2022 Q1",
 * "Q1'22", "Q1 2022", "Q1-22", "1Q'22") into canonical "YYYY-Q#" format.
 */
export function normalizeQuarter(value: string | undefined | null): string {
  if (!value) return '';
  const cleaned = String(value)
    .trim()
    .toUpperCase()
    .replace(/[’‘`]/g, "'");
  if (!cleaned) return '';

  // YYYY-Q#, YYYY Q#, YYYY/Q#, YYYYQ#
  const yearFirst = /^(\d{4})[\s\-/]?Q([1-4])$/.exec(cleaned);
  if (yearFirst) {
    return `${yearFirst[1]}-Q${yearFirst[2]}`;
  }

  // Q#'YY, Q#'YYYY, Q# YY, Q# YYYY, Q#-YY, Q#-YYYY, Q#/YY, Q#/YYYY, Q#YY, Q#YYYY
  const qFirst = /^Q([1-4])[\s\-/']?(\d{2}|\d{4})$/.exec(cleaned);
  if (qFirst) {
    const year = expandTwoDigitYear(qFirst[2]);
    return `${year}-Q${qFirst[1]}`;
  }

  // #Q'YY, #Q YY, #Q-YY, #Q'YYYY, #Q YYYY, #Q-YYYY, #QYY, #QYYYY
  const numQFirst = /^([1-4])Q[\s\-/']?(\d{2}|\d{4})$/.exec(cleaned);
  if (numQFirst) {
    const year = expandTwoDigitYear(numQFirst[2]);
    return `${year}-Q${numQFirst[1]}`;
  }

  return cleaned.replace(/\s+/g, '');
}

/**
 * Formats a quarter for UI display as "Q1'22", "Q3'25", etc.
 * Preserves canonical YYYY-Q# internally for storage, sorting, and calculations.
 */
export function formatQuarterDisplay(value: string | undefined | null): string {
  if (!value) return '';
  const normalized = normalizeQuarter(value);
  const match = /^(\d{4})-Q([1-4])$/.exec(normalized);
  if (!match) return String(value).trim();
  return `Q${match[2]}'${match[1].slice(-2)}`;
}

/**
 * Shifts a canonical YYYY-Q# quarter by a signed number of quarters (handling year rollover).
 */
export function shiftQuarter(period: string, deltaQuarters: number): string {
  const normalized = normalizeQuarter(period);
  const match = /^(\d{4})-Q([1-4])$/.exec(normalized);
  if (!match) return '';
  const year = Number.parseInt(match[1], 10);
  const quarter = Number.parseInt(match[2], 10);
  const total = year * 4 + (quarter - 1) + deltaQuarters;
  const nextYear = Math.floor(total / 4);
  const nextQuarter = (((total % 4) + 4) % 4) + 1;
  return `${nextYear}-Q${nextQuarter}`;
}

export interface DerivedProjectMpEol {
  mpStart: string;
  eol: string;
  isDerivedFromRunRate: boolean;
  lastPositiveQuarter: string;
}

/**
 * Derives display MP Start and EOL from positive RUN_RATE entries (> 0):
 * - MP Start: earliest quarter with RunRateMu > 0
 * - EOL: the quarter immediately after the last quarter with RunRateMu > 0
 * Falls back to stored CurrentMPStart / CurrentEOL if no positive Run Rate exists.
 */
export function deriveProjectMpEolFromRunRates(
  project: Pick<ProjectRecord, 'ProjectID' | 'CurrentMPStart' | 'CurrentEOL'>,
  runRates: ReadonlyArray<Pick<RunRateRecord, 'SnapshotID' | 'ProjectID' | 'ProductionPeriod' | 'RunRateMu'>>,
  activeSnapshotId?: string | null,
): DerivedProjectMpEol {
  const filterBySnap = Boolean(activeSnapshotId && activeSnapshotId !== '__NONE__');
  const positivePeriods: string[] = [];

  for (const rr of runRates) {
    if (rr.ProjectID !== project.ProjectID) continue;
    if (filterBySnap && rr.SnapshotID !== activeSnapshotId) continue;
    if (rr.RunRateMu === null || !Number.isFinite(rr.RunRateMu) || rr.RunRateMu <= 0) continue;
    const norm = normalizeQuarter(rr.ProductionPeriod);
    if (/^\d{4}-Q[1-4]$/.test(norm)) {
      positivePeriods.push(norm);
    }
  }

  if (positivePeriods.length > 0) {
    positivePeriods.sort();
    const mpStart = positivePeriods[0];
    const lastPositiveQuarter = positivePeriods[positivePeriods.length - 1];
    const eol = shiftQuarter(lastPositiveQuarter, 1);
    return {
      mpStart,
      eol,
      isDerivedFromRunRate: true,
      lastPositiveQuarter,
    };
  }

  return {
    mpStart: normalizeQuarter(project.CurrentMPStart),
    eol: normalizeQuarter(project.CurrentEOL),
    isDerivedFromRunRate: false,
    lastPositiveQuarter: '',
  };
}

export type EntityIdPrefix =
  | 'PRJ'
  | 'VND'
  | 'PRT'
  | 'BOM'
  | 'HST'
  | 'SNP'
  | 'RR'
  | 'MS'
  | 'ASP'
  | 'FRZ'
  | 'ACT'
  | 'PP';

export function formatEntityId(prefix: EntityIdPrefix, seq: number): string {
  const safeSeq = Math.max(1, Math.floor(seq));
  return `${prefix}-${String(safeSeq).padStart(6, '0')}`;
}

export function parseEntityIdNumber(id: string, prefix: EntityIdPrefix): number {
  const regex = new RegExp(`^${prefix}-(\\d+)$`);
  const match = regex.exec((id ?? '').trim());
  if (!match) return 0;
  return Number.parseInt(match[1], 10) || 0;
}

export function getUtcNowIso(): string {
  return new Date().toISOString();
}

/**
 * Displays a stored UTC timestamp in Asia/Seoul (KST) as YYYY-MM-DD.
 */
export function formatKstDate(utcIso: string | undefined | null): string {
  if (!utcIso) return '—';
  const parsed = new Date(utcIso);
  if (Number.isNaN(parsed.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed);
  } catch {
    // Manual UTC+9 fallback
    const kst = new Date(parsed.getTime() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(0, 10);
  }
}

export function isValidProjectLifeCycle(value: string): value is ProjectLifeCycle {
  return (PROJECT_LIFECYCLE_OPTIONS as readonly string[]).includes(value);
}

export function isValidDeviceDesignStatus(value: string): value is DeviceDesignStatus {
  return (DEVICE_DESIGN_STATUS_OPTIONS as readonly string[]).includes(value);
}

export function normalizeTextKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validateProjectInput(input: ProjectInput): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.Customer.trim()) errors.Customer = 'Customer is required.';
  if (!input.MemoryGeneration.trim()) errors.MemoryGeneration = 'Memory generation is required.';
  if (!input.Speed.trim()) {
    errors.Speed = 'Speed (MT/s) is required.';
  } else if (!/^\d{3,6}(\.\d+)?$/.test(input.Speed.trim())) {
    errors.Speed = 'Enter speed in MT/s (numeric, e.g. 6400 or 8000).';
  }
  if (!input.ModuleType.trim()) errors.ModuleType = 'Module type is required.';
  if (input.DRAMProcessNode && !DRAM_NODE_MAP.has(input.DRAMProcessNode)) {
    errors.DRAMProcessNode = 'Select a valid DRAM process node (1x–1d) or leave blank.';
  }
  if (!isValidProjectLifeCycle(input.LifeCycle)) {
    errors.LifeCycle = 'Select a valid life cycle.';
  }

  const quarterFields: Array<keyof ProjectInput> = [
    'OriginalMPStart',
    'CurrentMPStart',
    'OriginalEOL',
    'CurrentEOL',
    'LifeCycleEffectiveQuarter',
  ];
  for (const field of quarterFields) {
    const val = String(input[field] ?? '').trim();
    if (val && !isValidQuarter(val)) {
      errors[field] = 'Use canonical YYYY-Q# format (e.g. 2026-Q3).';
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateVendorInput(
  input: VendorInput,
  existingVendors: VendorRecord[],
  editingVendorId?: string,
): ValidationResult {
  const errors: Record<string, string> = {};
  const trimmedName = input.VendorName.trim();
  if (!trimmedName) {
    errors.VendorName = 'Vendor name is required.';
  } else {
    const key = normalizeTextKey(trimmedName);
    const conflict = existingVendors.find(
      (v) => v.VendorID !== editingVendorId && normalizeTextKey(v.VendorName) === key,
    );
    if (conflict) {
      errors.VendorName = `Vendor "${conflict.VendorName}" already exists (${conflict.VendorID}).`;
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validatePartInput(
  input: PartInput,
  existingParts: PartRecord[],
  vendors: VendorRecord[],
  editingPartId?: string,
): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.VendorID.trim()) {
    errors.VendorID = 'Select a vendor.';
  } else if (!vendors.some((v) => v.VendorID === input.VendorID)) {
    errors.VendorID = 'Selected vendor does not exist.';
  }

  const trimmedPartNumber = input.PartNumber.trim();
  if (!trimmedPartNumber) {
    errors.PartNumber = 'Part number is required.';
  } else if (input.VendorID) {
    const key = normalizeTextKey(trimmedPartNumber);
    const conflict = existingParts.find(
      (p) =>
        p.PartID !== editingPartId &&
        p.VendorID === input.VendorID &&
        normalizeTextKey(p.PartNumber) === key,
    );
    if (conflict) {
      errors.PartNumber = `Part "${conflict.PartNumber}" already exists for this vendor (${conflict.PartID}).`;
    }
  }

  if (!input.ComponentType.trim()) {
    errors.ComponentType = 'Component type is required.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateBomInput(
  input: ProjectBomInput,
  existingBom: ProjectBomRecord[],
  projects: ProjectRecord[],
  parts: PartRecord[],
  editingBomId?: string,
): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.ProjectID || !projects.some((p) => p.ProjectID === input.ProjectID)) {
    errors.ProjectID = 'Valid project is required.';
  }
  if (!input.PartID || !parts.some((p) => p.PartID === input.PartID)) {
    errors.PartID = 'Select a valid part.';
  }

  if (input.ProjectID && input.PartID) {
    const conflict = existingBom.find(
      (b) =>
        b.BOMID !== editingBomId &&
        b.ProjectID === input.ProjectID &&
        b.PartID === input.PartID,
    );
    if (conflict) {
      errors.PartID = `This part is already assigned to this project (${conflict.BOMID}).`;
    }
  }

  if (!Number.isFinite(input.QtyPerModule) || input.QtyPerModule <= 0) {
    errors.QtyPerModule = 'Qty per module must be greater than 0.';
  }
  if (!isValidDeviceDesignStatus(input.DesignStatus)) {
    errors.DesignStatus = 'Select a valid design status.';
  }
  if (
    input.DesignStatusEffectiveQuarter &&
    !isValidQuarter(input.DesignStatusEffectiveQuarter)
  ) {
    errors.DesignStatusEffectiveQuarter = 'Use canonical YYYY-Q# format (e.g. 2026-Q4).';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

function remarkSortRank(remark: string): number {
  const lower = remark.trim().toLowerCase();
  if (lower === 'main') return 0;
  if (lower === 'sub') return 1;
  if (!lower) return 2;
  return 3;
}

/**
 * Default sort keeps related project variants visually adjacent:
 * Customer -> MemoryGeneration -> ModuleType -> Speed (numeric desc) -> DRAM node (order 1x..1d) -> Main/Sub Remark.
 */
export function sortProjectsForAdjacency(projects: ProjectRecord[]): ProjectRecord[] {
  return [...projects].sort((a, b) => {
    const cust = a.Customer.localeCompare(b.Customer);
    if (cust !== 0) return cust;
    const gen = a.MemoryGeneration.localeCompare(b.MemoryGeneration);
    if (gen !== 0) return gen;
    const mod = a.ModuleType.localeCompare(b.ModuleType);
    if (mod !== 0) return mod;
    const speedA = Number.parseFloat(a.Speed) || 0;
    const speedB = Number.parseFloat(b.Speed) || 0;
    if (speedA !== speedB) return speedB - speedA;
    const nodeA = DRAM_NODE_ORDER_MAP.get(a.DRAMProcessNode) ?? 99;
    const nodeB = DRAM_NODE_ORDER_MAP.get(b.DRAMProcessNode) ?? 99;
    if (nodeA !== nodeB) return nodeA - nodeB;
    const remRank = remarkSortRank(a.Remark) - remarkSortRank(b.Remark);
    if (remRank !== 0) return remRank;
    const remText = a.Remark.localeCompare(b.Remark);
    if (remText !== 0) return remText;
    return a.ProjectID.localeCompare(b.ProjectID);
  });
}

export function buildClonedProjectInput(source: ProjectRecord): ProjectInput {
  return {
    Customer: source.Customer,
    MemoryGeneration: source.MemoryGeneration,
    Speed: source.Speed,
    DRAMProcessNode: source.DRAMProcessNode,
    ModuleType: source.ModuleType,
    Platform: source.Platform,
    Remark: source.Remark,
    OriginalMPStart: source.OriginalMPStart,
    CurrentMPStart: source.CurrentMPStart,
    OriginalEOL: source.OriginalEOL,
    CurrentEOL: source.CurrentEOL,
    LifeCycle: source.LifeCycle,
    LifeCycleEffectiveQuarter: source.LifeCycleEffectiveQuarter,
    ProjectComment: source.ProjectComment,
  };
}

/**
 * Prepares BOM items when cloning a project.
 * Links to existing PartIDs, copies QtyPerModule and ComponentDemandGroup,
 * and strictly resets DesignStatus to "Not Started" with no history/effective quarter.
 */
export function buildClonedBomInputs(
  newProjectId: string,
  sourceBom: ProjectBomRecord[],
): ProjectBomInput[] {
  return sourceBom.map((item) => ({
    ProjectID: newProjectId,
    PartID: item.PartID,
    ComponentDemandGroup: item.ComponentDemandGroup,
    QtyPerModule: item.QtyPerModule,
    DesignStatus: 'Not Started',
    DesignStatusEffectiveQuarter: '',
    DeviceComment: '',
  }));
}

export function deriveDefaultDemandGroup(componentType: string): string {
  const trimmed = componentType.trim();
  if (!trimmed) return 'Other';
  return trimmed;
}

export function getQuarterOptionsAroundYear(centerYear = new Date().getFullYear()): string[] {
  const list: string[] = [];
  for (let y = centerYear - 2; y <= centerYear + 4; y++) {
    for (let q = 1; q <= 4; q++) {
      list.push(`${y}-Q${q}`);
    }
  }
  return list;
}
