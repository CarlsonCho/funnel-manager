import type { DataStorageAdapter } from './adapter';
import {
  DATABASE_NAME,
  DATABASE_SCHEMA_VERSION,
  WORKSHEET_NAMES,
  type ActualSalesRecord,
  type AppSettingRecord,
  type AspRecord,
  type DatabaseSnapshot,
  type FrozenSnapshotRecord,
  type IdCounters,
  type MarketShareRecord,
  type PartRecord,
  type PriceProtectionRecord,
  type ProjectBomRecord,
  type ProjectRecord,
  type ReferenceDataRecord,
  type RunRateRecord,
  type SnapshotRecord,
  type StatusHistoryRecord,
  type VendorRecord,
} from './types';
import { buildDefaultReferenceData } from '../utils/businessRules';

const META_STORE = 'META';
const COUNTERS_KEY = 'id_counters';

export const DEFAULT_COUNTERS: IdCounters = {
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
};

const ALL_DATA_STORES = [
  WORKSHEET_NAMES.PROJECTS,
  WORKSHEET_NAMES.VENDORS,
  WORKSHEET_NAMES.PARTS,
  WORKSHEET_NAMES.PROJECT_BOM,
  WORKSHEET_NAMES.REFERENCE_DATA,
  WORKSHEET_NAMES.STATUS_HISTORY,
  WORKSHEET_NAMES.SNAPSHOTS,
  WORKSHEET_NAMES.RUN_RATE,
  WORKSHEET_NAMES.MARKET_SHARE,
  WORKSHEET_NAMES.ASP,
  WORKSHEET_NAMES.FROZEN_SNAPSHOTS,
  WORKSHEET_NAMES.ACTUAL_SALES,
  WORKSHEET_NAMES.PRICE_PROTECTION,
  WORKSHEET_NAMES.APP_SETTINGS,
] as const;

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class IndexedDbStorageAdapter implements DataStorageAdapter {
  readonly adapterName = 'IndexedDB (Local Browser Adapter)';
  private dbPromise: Promise<IDBDatabase> | null = null;
  private memoryFallback: DatabaseSnapshot | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_SCHEMA_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          // Phase 1 stores (preserved during v1 -> v2 upgrade)
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.PROJECTS)) {
            db.createObjectStore(WORKSHEET_NAMES.PROJECTS, { keyPath: 'ProjectID' });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.VENDORS)) {
            db.createObjectStore(WORKSHEET_NAMES.VENDORS, { keyPath: 'VendorID' });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.PARTS)) {
            db.createObjectStore(WORKSHEET_NAMES.PARTS, { keyPath: 'PartID' });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.PROJECT_BOM)) {
            db.createObjectStore(WORKSHEET_NAMES.PROJECT_BOM, { keyPath: 'BOMID' });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.REFERENCE_DATA)) {
            db.createObjectStore(WORKSHEET_NAMES.REFERENCE_DATA, { keyPath: 'id' });
          }
          // Phase 2 stores
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.STATUS_HISTORY)) {
            db.createObjectStore(WORKSHEET_NAMES.STATUS_HISTORY, { keyPath: 'HistoryID' });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.SNAPSHOTS)) {
            db.createObjectStore(WORKSHEET_NAMES.SNAPSHOTS, { keyPath: 'SnapshotID' });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.RUN_RATE)) {
            db.createObjectStore(WORKSHEET_NAMES.RUN_RATE, { keyPath: 'RunRateID' });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.MARKET_SHARE)) {
            db.createObjectStore(WORKSHEET_NAMES.MARKET_SHARE, { keyPath: 'MarketShareID' });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.ASP)) {
            db.createObjectStore(WORKSHEET_NAMES.ASP, { keyPath: 'ASPID' });
          }
          // Phase 3 store
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.FROZEN_SNAPSHOTS)) {
            db.createObjectStore(WORKSHEET_NAMES.FROZEN_SNAPSHOTS, {
              keyPath: 'FrozenRevisionID',
            });
          }
          // Phase 4 stores
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.ACTUAL_SALES)) {
            db.createObjectStore(WORKSHEET_NAMES.ACTUAL_SALES, {
              keyPath: 'ActualSalesID',
            });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.PRICE_PROTECTION)) {
            db.createObjectStore(WORKSHEET_NAMES.PRICE_PROTECTION, {
              keyPath: 'PriceProtectionID',
            });
          }
          if (!db.objectStoreNames.contains(WORKSHEET_NAMES.APP_SETTINGS)) {
            db.createObjectStore(WORKSHEET_NAMES.APP_SETTINGS, {
              keyPath: 'Key',
            });
          }
          if (!db.objectStoreNames.contains(META_STORE)) {
            db.createObjectStore(META_STORE, { keyPath: 'key' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
      });
    }
    return this.dbPromise;
  }

  private getFallbackSnapshot(): DatabaseSnapshot {
    if (!this.memoryFallback) {
      this.memoryFallback = {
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
        counters: { ...DEFAULT_COUNTERS },
      };
    }
    return this.memoryFallback;
  }

  async loadSnapshot(): Promise<DatabaseSnapshot> {
    try {
      const db = await this.getDb();
      const tx = db.transaction([...ALL_DATA_STORES, META_STORE], 'readonly');
      const [
        projects,
        vendors,
        parts,
        projectBom,
        referenceData,
        statusHistory,
        snapshots,
        runRates,
        marketShares,
        asps,
        frozenSnapshots,
        actualSales,
        priceProtection,
        appSettings,
        counterEntry,
      ] = await Promise.all([
        requestToPromise(
          tx.objectStore(WORKSHEET_NAMES.PROJECTS).getAll() as IDBRequest<ProjectRecord[]>,
        ),
        requestToPromise(
          tx.objectStore(WORKSHEET_NAMES.VENDORS).getAll() as IDBRequest<VendorRecord[]>,
        ),
        requestToPromise(
          tx.objectStore(WORKSHEET_NAMES.PARTS).getAll() as IDBRequest<PartRecord[]>,
        ),
        requestToPromise(
          tx.objectStore(WORKSHEET_NAMES.PROJECT_BOM).getAll() as IDBRequest<ProjectBomRecord[]>,
        ),
        requestToPromise(
          tx
            .objectStore(WORKSHEET_NAMES.REFERENCE_DATA)
            .getAll() as IDBRequest<ReferenceDataRecord[]>,
        ),
        requestToPromise(
          tx
            .objectStore(WORKSHEET_NAMES.STATUS_HISTORY)
            .getAll() as IDBRequest<StatusHistoryRecord[]>,
        ),
        requestToPromise(
          tx.objectStore(WORKSHEET_NAMES.SNAPSHOTS).getAll() as IDBRequest<SnapshotRecord[]>,
        ),
        requestToPromise(
          tx.objectStore(WORKSHEET_NAMES.RUN_RATE).getAll() as IDBRequest<RunRateRecord[]>,
        ),
        requestToPromise(
          tx
            .objectStore(WORKSHEET_NAMES.MARKET_SHARE)
            .getAll() as IDBRequest<MarketShareRecord[]>,
        ),
        requestToPromise(
          tx.objectStore(WORKSHEET_NAMES.ASP).getAll() as IDBRequest<AspRecord[]>,
        ),
        requestToPromise(
          tx
            .objectStore(WORKSHEET_NAMES.FROZEN_SNAPSHOTS)
            .getAll() as IDBRequest<FrozenSnapshotRecord[]>,
        ),
        requestToPromise(
          tx
            .objectStore(WORKSHEET_NAMES.ACTUAL_SALES)
            .getAll() as IDBRequest<ActualSalesRecord[]>,
        ),
        requestToPromise(
          tx
            .objectStore(WORKSHEET_NAMES.PRICE_PROTECTION)
            .getAll() as IDBRequest<PriceProtectionRecord[]>,
        ),
        requestToPromise(
          tx
            .objectStore(WORKSHEET_NAMES.APP_SETTINGS)
            .getAll() as IDBRequest<AppSettingRecord[]>,
        ),
        requestToPromise(
          tx.objectStore(META_STORE).get(COUNTERS_KEY) as IDBRequest<
            { key: string; value: Partial<IdCounters> } | undefined
          >,
        ),
      ]);

      const resolvedRefData =
        referenceData.length > 0 ? referenceData : buildDefaultReferenceData();

      if (referenceData.length === 0) {
        await this.saveReferenceData(resolvedRefData);
      }

      return {
        projects,
        vendors,
        parts,
        projectBom,
        referenceData: resolvedRefData,
        statusHistory,
        snapshots,
        runRates,
        marketShares,
        asps,
        frozenSnapshots,
        actualSales,
        priceProtection,
        appSettings,
        counters: counterEntry?.value
          ? { ...DEFAULT_COUNTERS, ...counterEntry.value }
          : { ...DEFAULT_COUNTERS },
      };
    } catch {
      return structuredClone(this.getFallbackSnapshot());
    }
  }

  async saveSnapshot(snapshot: DatabaseSnapshot): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction([...ALL_DATA_STORES, META_STORE], 'readwrite');
      const stores = {
        projects: tx.objectStore(WORKSHEET_NAMES.PROJECTS),
        vendors: tx.objectStore(WORKSHEET_NAMES.VENDORS),
        parts: tx.objectStore(WORKSHEET_NAMES.PARTS),
        bom: tx.objectStore(WORKSHEET_NAMES.PROJECT_BOM),
        ref: tx.objectStore(WORKSHEET_NAMES.REFERENCE_DATA),
        history: tx.objectStore(WORKSHEET_NAMES.STATUS_HISTORY),
        snapshots: tx.objectStore(WORKSHEET_NAMES.SNAPSHOTS),
        runRates: tx.objectStore(WORKSHEET_NAMES.RUN_RATE),
        marketShares: tx.objectStore(WORKSHEET_NAMES.MARKET_SHARE),
        asps: tx.objectStore(WORKSHEET_NAMES.ASP),
        frozenSnapshots: tx.objectStore(WORKSHEET_NAMES.FROZEN_SNAPSHOTS),
        actualSales: tx.objectStore(WORKSHEET_NAMES.ACTUAL_SALES),
        priceProtection: tx.objectStore(WORKSHEET_NAMES.PRICE_PROTECTION),
        appSettings: tx.objectStore(WORKSHEET_NAMES.APP_SETTINGS),
        meta: tx.objectStore(META_STORE),
      };

      Object.values(stores).forEach((s) => {
        if (s !== stores.meta) s.clear();
      });

      for (const rec of snapshot.projects) stores.projects.put(rec);
      for (const rec of snapshot.vendors) stores.vendors.put(rec);
      for (const rec of snapshot.parts) stores.parts.put(rec);
      for (const rec of snapshot.projectBom) stores.bom.put(rec);
      for (const rec of snapshot.referenceData) stores.ref.put(rec);
      for (const rec of snapshot.statusHistory) stores.history.put(rec);
      for (const rec of snapshot.snapshots) stores.snapshots.put(rec);
      for (const rec of snapshot.runRates) stores.runRates.put(rec);
      for (const rec of snapshot.marketShares) stores.marketShares.put(rec);
      for (const rec of snapshot.asps) stores.asps.put(rec);
      for (const rec of snapshot.frozenSnapshots ?? []) stores.frozenSnapshots.put(rec);
      for (const rec of snapshot.actualSales ?? []) stores.actualSales.put(rec);
      for (const rec of snapshot.priceProtection ?? []) stores.priceProtection.put(rec);
      for (const rec of snapshot.appSettings ?? []) stores.appSettings.put(rec);
      stores.meta.put({ key: COUNTERS_KEY, value: { ...DEFAULT_COUNTERS, ...snapshot.counters } });

      await txDone(tx);
    } catch {
      this.memoryFallback = structuredClone(snapshot);
    }
  }

  private async putOne(storeName: string, record: unknown): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(record);
    await txDone(tx);
  }

  private async deleteOne(storeName: string, key: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    await txDone(tx);
  }

  async saveProject(record: ProjectRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.PROJECTS, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.projects.findIndex((p) => p.ProjectID === record.ProjectID);
      if (idx >= 0) fb.projects[idx] = record;
      else fb.projects.push(record);
    }
  }

  async deleteProject(projectId: string): Promise<void> {
    try {
      await this.deleteOne(WORKSHEET_NAMES.PROJECTS, projectId);
    } catch {
      const fb = this.getFallbackSnapshot();
      fb.projects = fb.projects.filter((p) => p.ProjectID !== projectId);
    }
  }

  async saveVendor(record: VendorRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.VENDORS, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.vendors.findIndex((v) => v.VendorID === record.VendorID);
      if (idx >= 0) fb.vendors[idx] = record;
      else fb.vendors.push(record);
    }
  }

  async deleteVendor(vendorId: string): Promise<void> {
    try {
      await this.deleteOne(WORKSHEET_NAMES.VENDORS, vendorId);
    } catch {
      const fb = this.getFallbackSnapshot();
      fb.vendors = fb.vendors.filter((v) => v.VendorID !== vendorId);
    }
  }

  async savePart(record: PartRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.PARTS, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.parts.findIndex((p) => p.PartID === record.PartID);
      if (idx >= 0) fb.parts[idx] = record;
      else fb.parts.push(record);
    }
  }

  async deletePart(partId: string): Promise<void> {
    try {
      await this.deleteOne(WORKSHEET_NAMES.PARTS, partId);
    } catch {
      const fb = this.getFallbackSnapshot();
      fb.parts = fb.parts.filter((p) => p.PartID !== partId);
    }
  }

  async saveBomItem(record: ProjectBomRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.PROJECT_BOM, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.projectBom.findIndex((b) => b.BOMID === record.BOMID);
      if (idx >= 0) fb.projectBom[idx] = record;
      else fb.projectBom.push(record);
    }
  }

  async deleteBomItem(bomId: string): Promise<void> {
    try {
      await this.deleteOne(WORKSHEET_NAMES.PROJECT_BOM, bomId);
    } catch {
      const fb = this.getFallbackSnapshot();
      fb.projectBom = fb.projectBom.filter((b) => b.BOMID !== bomId);
    }
  }

  async saveReferenceData(records: ReferenceDataRecord[]): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(WORKSHEET_NAMES.REFERENCE_DATA, 'readwrite');
      const store = tx.objectStore(WORKSHEET_NAMES.REFERENCE_DATA);
      store.clear();
      for (const rec of records) store.put(rec);
      await txDone(tx);
    } catch {
      this.getFallbackSnapshot().referenceData = structuredClone(records);
    }
  }

  async appendStatusHistory(record: StatusHistoryRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.STATUS_HISTORY, record);
    } catch {
      this.getFallbackSnapshot().statusHistory.push(record);
    }
  }

  async saveSnapshotRecord(record: SnapshotRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.SNAPSHOTS, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.snapshots.findIndex((s) => s.SnapshotID === record.SnapshotID);
      if (idx >= 0) fb.snapshots[idx] = record;
      else fb.snapshots.push(record);
    }
  }

  async saveRunRate(record: RunRateRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.RUN_RATE, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.runRates.findIndex((r) => r.RunRateID === record.RunRateID);
      if (idx >= 0) fb.runRates[idx] = record;
      else fb.runRates.push(record);
    }
  }

  async saveMarketShare(record: MarketShareRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.MARKET_SHARE, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.marketShares.findIndex((m) => m.MarketShareID === record.MarketShareID);
      if (idx >= 0) fb.marketShares[idx] = record;
      else fb.marketShares.push(record);
    }
  }

  async saveAsp(record: AspRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.ASP, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.asps.findIndex((a) => a.ASPID === record.ASPID);
      if (idx >= 0) fb.asps[idx] = record;
      else fb.asps.push(record);
    }
  }

  async saveFrozenSnapshot(record: FrozenSnapshotRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.FROZEN_SNAPSHOTS, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.frozenSnapshots.findIndex(
        (f) => f.FrozenRevisionID === record.FrozenRevisionID,
      );
      if (idx >= 0) fb.frozenSnapshots[idx] = record;
      else fb.frozenSnapshots.push(record);
    }
  }

  async saveActualSales(record: ActualSalesRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.ACTUAL_SALES, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.actualSales.findIndex((a) => a.ActualSalesID === record.ActualSalesID);
      if (idx >= 0) fb.actualSales[idx] = record;
      else fb.actualSales.push(record);
    }
  }

  async deleteActualSales(actualSalesId: string): Promise<void> {
    try {
      await this.deleteOne(WORKSHEET_NAMES.ACTUAL_SALES, actualSalesId);
    } catch {
      const fb = this.getFallbackSnapshot();
      fb.actualSales = fb.actualSales.filter((a) => a.ActualSalesID !== actualSalesId);
    }
  }

  async savePriceProtection(record: PriceProtectionRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.PRICE_PROTECTION, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.priceProtection.findIndex(
        (p) => p.PriceProtectionID === record.PriceProtectionID,
      );
      if (idx >= 0) fb.priceProtection[idx] = record;
      else fb.priceProtection.push(record);
    }
  }

  async deletePriceProtection(priceProtectionId: string): Promise<void> {
    try {
      await this.deleteOne(WORKSHEET_NAMES.PRICE_PROTECTION, priceProtectionId);
    } catch {
      const fb = this.getFallbackSnapshot();
      fb.priceProtection = fb.priceProtection.filter(
        (p) => p.PriceProtectionID !== priceProtectionId,
      );
    }
  }

  async saveAppSetting(record: AppSettingRecord): Promise<void> {
    try {
      await this.putOne(WORKSHEET_NAMES.APP_SETTINGS, record);
    } catch {
      const fb = this.getFallbackSnapshot();
      const idx = fb.appSettings.findIndex((s) => s.Key === record.Key);
      if (idx >= 0) fb.appSettings[idx] = record;
      else fb.appSettings.push(record);
    }
  }

  async saveCounters(counters: IdCounters): Promise<void> {
    try {
      await this.putOne(META_STORE, { key: COUNTERS_KEY, value: { ...DEFAULT_COUNTERS, ...counters } });
    } catch {
      this.getFallbackSnapshot().counters = { ...DEFAULT_COUNTERS, ...counters };
    }
  }

  async clearAll(): Promise<void> {
    const emptySnapshot: DatabaseSnapshot = {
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
      counters: { ...DEFAULT_COUNTERS },
    };
    await this.saveSnapshot(emptySnapshot);
  }
}
