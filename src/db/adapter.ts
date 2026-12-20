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
} from './types';

/**
 * Storage adapter contract so the active IndexedDB adapter can later be
 * swapped to a Google Sheets API adapter without touching UI components.
 */
export interface DataStorageAdapter {
  readonly adapterName: string;
  loadSnapshot(): Promise<DatabaseSnapshot>;
  saveSnapshot(snapshot: DatabaseSnapshot): Promise<void>;
  saveProject(record: ProjectRecord): Promise<void>;
  deleteProject(projectId: string): Promise<void>;
  saveVendor(record: VendorRecord): Promise<void>;
  deleteVendor(vendorId: string): Promise<void>;
  savePart(record: PartRecord): Promise<void>;
  deletePart(partId: string): Promise<void>;
  saveBomItem(record: ProjectBomRecord): Promise<void>;
  deleteBomItem(bomId: string): Promise<void>;
  saveReferenceData(records: ReferenceDataRecord[]): Promise<void>;
  appendStatusHistory(record: StatusHistoryRecord): Promise<void>;
  saveSnapshotRecord(record: SnapshotRecord): Promise<void>;
  saveRunRate(record: RunRateRecord): Promise<void>;
  saveMarketShare(record: MarketShareRecord): Promise<void>;
  saveAsp(record: AspRecord): Promise<void>;
  saveFrozenSnapshot(record: FrozenSnapshotRecord): Promise<void>;
  saveActualSales(record: ActualSalesRecord): Promise<void>;
  deleteActualSales(actualSalesId: string): Promise<void>;
  savePriceProtection(record: PriceProtectionRecord): Promise<void>;
  deletePriceProtection(priceProtectionId: string): Promise<void>;
  saveAppSetting(record: AppSettingRecord): Promise<void>;
  saveCounters(counters: IdCounters): Promise<void>;
  clearAll(): Promise<void>;
}
