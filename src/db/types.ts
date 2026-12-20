export const DATABASE_NAME = 'SKH_Funnel_Manager_V2_Database';
export const DATABASE_SCHEMA_VERSION = 4;

export const WORKSHEET_NAMES = {
  PROJECTS: 'PROJECTS',
  VENDORS: 'VENDORS',
  PARTS: 'PARTS',
  PROJECT_BOM: 'PROJECT_BOM',
  REFERENCE_DATA: 'REFERENCE_DATA',
  STATUS_HISTORY: 'STATUS_HISTORY',
  SNAPSHOTS: 'SNAPSHOTS',
  RUN_RATE: 'RUN_RATE',
  MARKET_SHARE: 'MARKET_SHARE',
  ASP: 'ASP',
  FROZEN_SNAPSHOTS: 'FROZEN_SNAPSHOTS',
  ACTUAL_SALES: 'ACTUAL_SALES',
  PRICE_PROTECTION: 'PRICE_PROTECTION',
  APP_SETTINGS: 'APP_SETTINGS',
} as const;

export type WorksheetName = (typeof WORKSHEET_NAMES)[keyof typeof WORKSHEET_NAMES];

export const PROJECT_HEADERS = [
  'ProjectID',
  'Customer',
  'MemoryGeneration',
  'Speed',
  'DRAMProcessNode',
  'ModuleType',
  'Platform',
  'Remark',
  'ProjectName',
  'OriginalMPStart',
  'CurrentMPStart',
  'OriginalEOL',
  'CurrentEOL',
  'LifeCycle',
  'LifeCycleEffectiveQuarter',
  'ProjectComment',
  'CreatedAt',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const VENDOR_HEADERS = [
  'VendorID',
  'VendorName',
  'IsRambus',
  'VendorComment',
  'CreatedAt',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const PART_HEADERS = [
  'PartID',
  'VendorID',
  'PartNumber',
  'ComponentType',
  'DeviceFamily',
  'PartComment',
  'CreatedAt',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const PROJECT_BOM_HEADERS = [
  'BOMID',
  'ProjectID',
  'PartID',
  'ComponentDemandGroup',
  'QtyPerModule',
  'DesignStatus',
  'DesignStatusEffectiveQuarter',
  'DesignStatusLastUpdated',
  'DeviceComment',
  'CreatedAt',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const REFERENCE_DATA_HEADERS = [
  'Category',
  'Code',
  'DisplayLabel',
  'SortOrder',
] as const;

export const STATUS_HISTORY_HEADERS = [
  'HistoryID',
  'EntityType',
  'EntityID',
  'RecordType',
  'PreviousStatus',
  'NewStatus',
  'EffectiveQuarter',
  'RecordedAt',
  'RecordedSequence',
  'SupersedesHistoryID',
  'StateJSON',
  'OperationID',
] as const;

export const SNAPSHOT_HEADERS = [
  'SnapshotID',
  'SnapshotName',
  'SnapshotMonth',
  'SnapshotStatus',
  'CreatedAt',
  'ClosedAt',
  'CalcVersion',
  'StatusHistorySequence',
  'FrozenRevisionID',
  'RecordVersion',
] as const;

export const RUN_RATE_HEADERS = [
  'RunRateID',
  'SnapshotID',
  'ProjectID',
  'ProductionYear',
  'ProductionQuarter',
  'ProductionPeriod',
  'RunRateMu',
  'Source',
  'Comment',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const MARKET_SHARE_HEADERS = [
  'MarketShareID',
  'SnapshotID',
  'BOMID',
  'ProductionYear',
  'ProductionQuarter',
  'ProductionPeriod',
  'MarketShare',
  'Comment',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const ASP_HEADERS = [
  'ASPID',
  'SnapshotID',
  'PartID',
  'ProductionYear',
  'ProductionQuarter',
  'ProductionPeriod',
  'ASPUSD',
  'Comment',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const FROZEN_SNAPSHOT_HEADERS = [
  'FrozenRevisionID',
  'SnapshotID',
  'SnapshotMonth',
  'ClosedAt',
  'CalcVersion',
  'StatusHistorySequence',
  'PayloadJSON',
] as const;

export const ACTUAL_SALES_HEADERS = [
  'ActualSalesID',
  'PartID',
  'ProductionYear',
  'ProductionQuarter',
  'ProductionPeriod',
  'DirectUnitsMu',
  'DistiUnitsMu',
  'BaseASPUSD',
  'DistiMargin',
  'Comment',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const PRICE_PROTECTION_HEADERS = [
  'PriceProtectionID',
  'ProductionYear',
  'ProductionQuarter',
  'ProductionPeriod',
  'PPAdjustment',
  'Comment',
  'UpdatedAt',
  'RecordVersion',
] as const;

export const APP_SETTINGS_HEADERS = [
  'Key',
  'Value',
  'Description',
  'UpdatedAt',
] as const;

export type ProjectLifeCycle =
  | 'Identified'
  | 'Engineering Sampling'
  | 'Customer Sampling'
  | 'Mass Production'
  | 'EOL'
  | 'Cancelled';

export type DeviceDesignStatus =
  | 'Not Started'
  | 'Qualifying'
  | 'Qualified'
  | 'Mass Production'
  | 'EOL'
  | 'Dropped';

export type DramProcessNodeCode = '1x' | '1y' | '1z' | '1a' | '1b' | '1c' | '1d' | '';

export type ReferenceCategory =
  | 'MemoryGeneration'
  | 'ModuleType'
  | 'ComponentType'
  | 'DRAMProcessNode';

export type StatusHistoryEntityType = 'Project' | 'BOM';
export type StatusHistoryRecordType = 'Created' | 'Transition' | 'Checkpoint' | 'Correction';
export type SnapshotStatus = 'Current' | 'Closed';

export interface ProjectRecord {
  ProjectID: string;
  Customer: string;
  MemoryGeneration: string;
  Speed: string;
  DRAMProcessNode: DramProcessNodeCode;
  ModuleType: string;
  Platform: string;
  Remark: string;
  ProjectName: string;
  OriginalMPStart: string;
  CurrentMPStart: string;
  OriginalEOL: string;
  CurrentEOL: string;
  LifeCycle: ProjectLifeCycle;
  LifeCycleEffectiveQuarter: string;
  ProjectComment: string;
  CreatedAt: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface VendorRecord {
  VendorID: string;
  VendorName: string;
  IsRambus: boolean;
  VendorComment: string;
  CreatedAt: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface PartRecord {
  PartID: string;
  VendorID: string;
  PartNumber: string;
  ComponentType: string;
  DeviceFamily: string;
  PartComment: string;
  CreatedAt: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface ProjectBomRecord {
  BOMID: string;
  ProjectID: string;
  PartID: string;
  ComponentDemandGroup: string;
  QtyPerModule: number;
  DesignStatus: DeviceDesignStatus;
  DesignStatusEffectiveQuarter: string;
  DesignStatusLastUpdated: string;
  DeviceComment: string;
  CreatedAt: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface ReferenceDataRecord {
  id: string;
  Category: ReferenceCategory;
  Code: string;
  DisplayLabel: string;
  SortOrder: number;
}

export interface StatusHistoryRecord {
  HistoryID: string;
  EntityType: StatusHistoryEntityType;
  EntityID: string;
  RecordType: StatusHistoryRecordType;
  PreviousStatus: string;
  NewStatus: string;
  EffectiveQuarter: string;
  RecordedAt: string;
  RecordedSequence: number;
  SupersedesHistoryID: string;
  StateJSON: string;
  OperationID: string;
}

export interface SnapshotRecord {
  SnapshotID: string;
  SnapshotName: string;
  SnapshotMonth: string;
  SnapshotStatus: SnapshotStatus;
  CreatedAt: string;
  ClosedAt: string;
  CalcVersion: string;
  StatusHistorySequence: number;
  FrozenRevisionID: string;
  RecordVersion: number;
}

export interface RunRateRecord {
  RunRateID: string;
  SnapshotID: string;
  ProjectID: string;
  ProductionYear: number;
  ProductionQuarter: number;
  ProductionPeriod: string;
  RunRateMu: number | null;
  Source: string;
  Comment: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface MarketShareRecord {
  MarketShareID: string;
  SnapshotID: string;
  BOMID: string;
  ProductionYear: number;
  ProductionQuarter: number;
  ProductionPeriod: string;
  MarketShare: number | null;
  Comment: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface AspRecord {
  ASPID: string;
  SnapshotID: string;
  PartID: string;
  ProductionYear: number;
  ProductionQuarter: number;
  ProductionPeriod: string;
  ASPUSD: number | null;
  Comment: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface FrozenSnapshotPayload {
  projects: ProjectRecord[];
  vendors: VendorRecord[];
  parts: PartRecord[];
  projectBom: ProjectBomRecord[];
  statusHistory: StatusHistoryRecord[];
  runRates: RunRateRecord[];
  marketShares: MarketShareRecord[];
  asps: AspRecord[];
}

export interface FrozenSnapshotRecord {
  FrozenRevisionID: string;
  SnapshotID: string;
  SnapshotMonth: string;
  ClosedAt: string;
  CalcVersion: string;
  StatusHistorySequence: number;
  PayloadJSON: string;
}

export interface ActualSalesRecord {
  ActualSalesID: string;
  PartID: string;
  ProductionYear: number;
  ProductionQuarter: number;
  ProductionPeriod: string;
  DirectUnitsMu: number | null;
  DistiUnitsMu: number | null;
  BaseASPUSD: number | null;
  DistiMargin: number;
  Comment: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface PriceProtectionRecord {
  PriceProtectionID: string;
  ProductionYear: number;
  ProductionQuarter: number;
  ProductionPeriod: string;
  /** USD millions (+/- or explicit 0), stored with up to 6 decimal places */
  PPAdjustment: number;
  Comment: string;
  UpdatedAt: string;
  RecordVersion: number;
}

export interface AppSettingRecord {
  Key: string;
  Value: string;
  Description: string;
  UpdatedAt: string;
}

export interface IdCounters {
  PRJ: number;
  VND: number;
  PRT: number;
  BOM: number;
  HST: number;
  SNP: number;
  RR: number;
  MS: number;
  ASP: number;
  SEQ: number;
  FRZ: number;
  ACT: number;
  PP: number;
}

export interface DatabaseSnapshot {
  projects: ProjectRecord[];
  vendors: VendorRecord[];
  parts: PartRecord[];
  projectBom: ProjectBomRecord[];
  referenceData: ReferenceDataRecord[];
  statusHistory: StatusHistoryRecord[];
  snapshots: SnapshotRecord[];
  runRates: RunRateRecord[];
  marketShares: MarketShareRecord[];
  asps: AspRecord[];
  frozenSnapshots: FrozenSnapshotRecord[];
  actualSales: ActualSalesRecord[];
  priceProtection: PriceProtectionRecord[];
  appSettings: AppSettingRecord[];
  counters: IdCounters;
}

export interface ProjectInput {
  Customer: string;
  MemoryGeneration: string;
  Speed: string;
  DRAMProcessNode: DramProcessNodeCode;
  ModuleType: string;
  Platform: string;
  Remark: string;
  OriginalMPStart: string;
  CurrentMPStart: string;
  OriginalEOL: string;
  CurrentEOL: string;
  LifeCycle: ProjectLifeCycle;
  LifeCycleEffectiveQuarter: string;
  ProjectComment: string;
}

export interface VendorInput {
  VendorName: string;
  IsRambus: boolean;
  VendorComment: string;
}

export interface PartInput {
  VendorID: string;
  PartNumber: string;
  ComponentType: string;
  DeviceFamily: string;
  PartComment: string;
}

export interface ProjectBomInput {
  ProjectID: string;
  PartID: string;
  ComponentDemandGroup: string;
  QtyPerModule: number;
  DesignStatus: DeviceDesignStatus;
  DesignStatusEffectiveQuarter: string;
  DeviceComment: string;
}

export interface StatusTransitionInput {
  EntityType: StatusHistoryEntityType;
  EntityID: string;
  NewStatus: string;
  EffectiveQuarter: string;
  RecordType?: StatusHistoryRecordType;
  SupersedesHistoryID?: string;
  Comment?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export interface ImportSummary {
  mode: 'merge' | 'replace';
  projectsAdded: number;
  projectsUpdated: number;
  vendorsAdded: number;
  vendorsUpdated: number;
  partsAdded: number;
  partsUpdated: number;
  bomAdded: number;
  bomUpdated: number;
  referenceAdded: number;
  statusHistoryAdded: number;
  snapshotsAdded: number;
  snapshotsUpdated: number;
  runRatesAdded: number;
  runRatesUpdated: number;
  marketSharesAdded: number;
  marketSharesUpdated: number;
  aspsAdded: number;
  aspsUpdated: number;
  frozenSnapshotsAdded: number;
  actualSalesAdded: number;
  actualSalesUpdated: number;
  priceProtectionAdded: number;
  priceProtectionUpdated: number;
  appSettingsAdded: number;
  appSettingsUpdated: number;
  warnings: string[];
  errors: string[];
}
