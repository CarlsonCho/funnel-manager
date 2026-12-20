import * as XLSX from 'xlsx';
import {
  ACTUAL_SALES_HEADERS,
  APP_SETTINGS_HEADERS,
  ASP_HEADERS,
  DATABASE_NAME,
  FROZEN_SNAPSHOT_HEADERS,
  MARKET_SHARE_HEADERS,
  PART_HEADERS,
  PRICE_PROTECTION_HEADERS,
  PROJECT_BOM_HEADERS,
  PROJECT_HEADERS,
  REFERENCE_DATA_HEADERS,
  RUN_RATE_HEADERS,
  SNAPSHOT_HEADERS,
  STATUS_HISTORY_HEADERS,
  VENDOR_HEADERS,
  WORKSHEET_NAMES,
  type ActualSalesRecord,
  type AppSettingRecord,
  type AspRecord,
  type DatabaseSnapshot,
  type FrozenSnapshotRecord,
  type ImportSummary,
  type MarketShareRecord,
  type PartRecord,
  type PriceProtectionRecord,
  type ProjectBomRecord,
  type ProjectRecord,
  type ReferenceCategory,
  type ReferenceDataRecord,
  type RunRateRecord,
  type SnapshotRecord,
  type SnapshotStatus,
  type StatusHistoryEntityType,
  type StatusHistoryRecord,
  type StatusHistoryRecordType,
  type VendorRecord,
} from '../db/types';
import {
  buildDefaultReferenceData,
  generateProjectName,
  getUtcNowIso,
  isValidDeviceDesignStatus,
  isValidProjectLifeCycle,
  isValidQuarter,
  normalizeDramProcessNode,
  normalizeQuarter,
  normalizeTextKey,
  parseEntityIdNumber,
} from './businessRules';
import {
  CALC_VERSION,
  evaluateBomEligibility,
  evaluateProjectEligibility,
  parseQuarter,
} from '../engine/calculations';
import { DEFAULT_DISTI_MARGIN, roundPp6 } from '../engine/actuals';

function toBoolean(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  const str = String(raw ?? '').trim().toLowerCase();
  return str === 'true' || str === 'yes' || str === '1' || str === 'y';
}

function toStringVal(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

function toNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (str === '') return null;
  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

function toNumberVal(raw: unknown, fallback = 1): number {
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function normalizeHeaderKey(key: string): string {
  return key
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_\-/]+/g, '');
}

/**
 * Looks up a cell value by checking canonical and alias header names
 * (exact match first, then case/whitespace/underscore-insensitive match).
 */
function getRowValueByAliases(
  row: Record<string, unknown>,
  aliases: readonly string[],
): unknown {
  for (const alias of aliases) {
    if (alias in row && row[alias] !== undefined && row[alias] !== null && String(row[alias]).trim() !== '') {
      return row[alias];
    }
  }
  const normalizedMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    normalizedMap.set(normalizeHeaderKey(k), v);
  }
  for (const alias of aliases) {
    const val = normalizedMap.get(normalizeHeaderKey(alias));
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return '';
}

function hasRowValue(row: Record<string, unknown>, key: string): boolean {
  if (key in row && row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
    return true;
  }
  const target = normalizeHeaderKey(key);
  for (const [k, v] of Object.entries(row)) {
    if (normalizeHeaderKey(k) === target && v !== undefined && v !== null && String(v).trim() !== '') {
      return true;
    }
  }
  return false;
}

function makeColumnWidths(headers: readonly string[], rows: Record<string, unknown>[]): XLSX.ColInfo[] {
  return headers.map((header) => {
    let maxLen = header.length;
    for (const row of rows.slice(0, 200)) {
      const len = String(row[header] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 42) };
  });
}

export function buildRawDatabaseWorkbook(snapshot: DatabaseSnapshot): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: DATABASE_NAME,
    Subject: 'SK hynix Funnel Manager V2.0 - Full Raw Database Export',
    CreatedDate: new Date(),
  };

  const projectById = new Map(snapshot.projects.map((p) => [p.ProjectID, p]));
  const bomById = new Map(snapshot.projectBom.map((b) => [b.BOMID, b]));

  // 1. PROJECTS
  const projectRows = snapshot.projects.map((p) => ({
    ProjectID: p.ProjectID,
    Customer: p.Customer,
    MemoryGeneration: p.MemoryGeneration,
    Speed: p.Speed,
    DRAMProcessNode: p.DRAMProcessNode,
    ModuleType: p.ModuleType,
    Platform: p.Platform,
    Remark: p.Remark,
    ProjectName: generateProjectName(p),
    OriginalMPStart: p.OriginalMPStart,
    CurrentMPStart: p.CurrentMPStart,
    OriginalEOL: p.OriginalEOL,
    CurrentEOL: p.CurrentEOL,
    LifeCycle: p.LifeCycle,
    LifeCycleEffectiveQuarter: p.LifeCycleEffectiveQuarter,
    ProjectComment: p.ProjectComment,
    CreatedAt: p.CreatedAt,
    UpdatedAt: p.UpdatedAt,
    RecordVersion: p.RecordVersion,
  }));
  const projectsWs = XLSX.utils.json_to_sheet(projectRows, { header: [...PROJECT_HEADERS] });
  projectsWs['!cols'] = makeColumnWidths(PROJECT_HEADERS, projectRows);
  XLSX.utils.book_append_sheet(wb, projectsWs, WORKSHEET_NAMES.PROJECTS);

  // 2. VENDORS
  const vendorRows = snapshot.vendors.map((v) => ({
    VendorID: v.VendorID,
    VendorName: v.VendorName,
    IsRambus: v.IsRambus,
    VendorComment: v.VendorComment,
    CreatedAt: v.CreatedAt,
    UpdatedAt: v.UpdatedAt,
    RecordVersion: v.RecordVersion,
  }));
  const vendorsWs = XLSX.utils.json_to_sheet(vendorRows, { header: [...VENDOR_HEADERS] });
  vendorsWs['!cols'] = makeColumnWidths(VENDOR_HEADERS, vendorRows);
  XLSX.utils.book_append_sheet(wb, vendorsWs, WORKSHEET_NAMES.VENDORS);

  // 3. PARTS
  const partRows = snapshot.parts.map((pt) => ({
    PartID: pt.PartID,
    VendorID: pt.VendorID,
    PartNumber: pt.PartNumber,
    ComponentType: pt.ComponentType,
    DeviceFamily: pt.DeviceFamily,
    PartComment: pt.PartComment,
    CreatedAt: pt.CreatedAt,
    UpdatedAt: pt.UpdatedAt,
    RecordVersion: pt.RecordVersion,
  }));
  const partsWs = XLSX.utils.json_to_sheet(partRows, { header: [...PART_HEADERS] });
  partsWs['!cols'] = makeColumnWidths(PART_HEADERS, partRows);
  XLSX.utils.book_append_sheet(wb, partsWs, WORKSHEET_NAMES.PARTS);

  // 4. PROJECT_BOM
  const bomRows = snapshot.projectBom.map((b) => ({
    BOMID: b.BOMID,
    ProjectID: b.ProjectID,
    PartID: b.PartID,
    ComponentDemandGroup: b.ComponentDemandGroup,
    QtyPerModule: b.QtyPerModule,
    DesignStatus: b.DesignStatus,
    DesignStatusEffectiveQuarter: b.DesignStatusEffectiveQuarter,
    DesignStatusLastUpdated: b.DesignStatusLastUpdated,
    DeviceComment: b.DeviceComment,
    CreatedAt: b.CreatedAt,
    UpdatedAt: b.UpdatedAt,
    RecordVersion: b.RecordVersion,
  }));
  const bomWs = XLSX.utils.json_to_sheet(bomRows, { header: [...PROJECT_BOM_HEADERS] });
  bomWs['!cols'] = makeColumnWidths(PROJECT_BOM_HEADERS, bomRows);
  XLSX.utils.book_append_sheet(wb, bomWs, WORKSHEET_NAMES.PROJECT_BOM);

  // 5. REFERENCE_DATA
  const refRows = snapshot.referenceData.map((r) => ({
    Category: r.Category,
    Code: r.Code,
    DisplayLabel: r.DisplayLabel,
    SortOrder: r.SortOrder,
  }));
  const refWs = XLSX.utils.json_to_sheet(refRows, { header: [...REFERENCE_DATA_HEADERS] });
  refWs['!cols'] = makeColumnWidths(REFERENCE_DATA_HEADERS, refRows);
  XLSX.utils.book_append_sheet(wb, refWs, WORKSHEET_NAMES.REFERENCE_DATA);

  // 6. STATUS_HISTORY
  const histRows = (snapshot.statusHistory ?? []).map((h) => ({
    HistoryID: h.HistoryID,
    EntityType: h.EntityType,
    EntityID: h.EntityID,
    RecordType: h.RecordType,
    PreviousStatus: h.PreviousStatus,
    NewStatus: h.NewStatus,
    EffectiveQuarter: h.EffectiveQuarter,
    RecordedAt: h.RecordedAt,
    RecordedSequence: h.RecordedSequence,
    SupersedesHistoryID: h.SupersedesHistoryID,
    StateJSON: h.StateJSON,
    OperationID: h.OperationID,
  }));
  const histWs = XLSX.utils.json_to_sheet(histRows, { header: [...STATUS_HISTORY_HEADERS] });
  histWs['!cols'] = makeColumnWidths(STATUS_HISTORY_HEADERS, histRows);
  XLSX.utils.book_append_sheet(wb, histWs, WORKSHEET_NAMES.STATUS_HISTORY);

  // 7. SNAPSHOTS
  const snapRows = (snapshot.snapshots ?? []).map((s) => ({
    SnapshotID: s.SnapshotID,
    SnapshotName: s.SnapshotName,
    SnapshotMonth: s.SnapshotMonth,
    SnapshotStatus: s.SnapshotStatus,
    CreatedAt: s.CreatedAt,
    ClosedAt: s.ClosedAt,
    CalcVersion: s.CalcVersion,
    StatusHistorySequence: s.StatusHistorySequence,
    FrozenRevisionID: s.FrozenRevisionID,
    RecordVersion: s.RecordVersion,
  }));
  const snapWs = XLSX.utils.json_to_sheet(snapRows, { header: [...SNAPSHOT_HEADERS] });
  snapWs['!cols'] = makeColumnWidths(SNAPSHOT_HEADERS, snapRows);
  XLSX.utils.book_append_sheet(wb, snapWs, WORKSHEET_NAMES.SNAPSHOTS);

  // 8. RUN_RATE (blank numeric cell for non-eligible periods + IsEligible flag)
  const rrRows = (snapshot.runRates ?? []).map((r) => {
    const prj = projectById.get(r.ProjectID);
    const elig = prj
      ? evaluateProjectEligibility(prj, r.ProductionPeriod, snapshot.statusHistory)
      : { eligible: true, reason: '' };
    return {
      RunRateID: r.RunRateID,
      SnapshotID: r.SnapshotID,
      ProjectID: r.ProjectID,
      ProductionYear: r.ProductionYear,
      ProductionQuarter: r.ProductionQuarter,
      ProductionPeriod: r.ProductionPeriod,
      RunRateMu: !elig.eligible || r.RunRateMu === null ? '' : r.RunRateMu,
      Source: r.Source,
      Comment: r.Comment,
      UpdatedAt: r.UpdatedAt,
      RecordVersion: r.RecordVersion,
      IsEligible: elig.eligible,
      EligibilityNote: elig.eligible ? 'Eligible' : elig.reason,
    };
  });
  const rrExportHeaders = [...RUN_RATE_HEADERS, 'IsEligible', 'EligibilityNote'] as const;
  const rrWs = XLSX.utils.json_to_sheet(rrRows, { header: [...rrExportHeaders] });
  rrWs['!cols'] = makeColumnWidths(rrExportHeaders, rrRows);
  XLSX.utils.book_append_sheet(wb, rrWs, WORKSHEET_NAMES.RUN_RATE);

  // 9. MARKET_SHARE (blank numeric cell for non-eligible periods + IsEligible flag)
  const msRows = (snapshot.marketShares ?? []).map((m) => {
    const bom = bomById.get(m.BOMID);
    const prj = bom ? projectById.get(bom.ProjectID) : undefined;
    const prjElig = prj
      ? evaluateProjectEligibility(prj, m.ProductionPeriod, snapshot.statusHistory)
      : { eligible: true, reason: '' };
    const bomElig = bom
      ? evaluateBomEligibility(bom, m.ProductionPeriod, snapshot.statusHistory)
      : { eligible: true, reason: '' };
    const eligible = prjElig.eligible && bomElig.eligible;
    const note = eligible
      ? 'Eligible'
      : !prjElig.eligible
        ? prjElig.reason
        : bomElig.reason;
    return {
      MarketShareID: m.MarketShareID,
      SnapshotID: m.SnapshotID,
      BOMID: m.BOMID,
      ProductionYear: m.ProductionYear,
      ProductionQuarter: m.ProductionQuarter,
      ProductionPeriod: m.ProductionPeriod,
      MarketShare: !eligible || m.MarketShare === null ? '' : m.MarketShare,
      Comment: m.Comment,
      UpdatedAt: m.UpdatedAt,
      RecordVersion: m.RecordVersion,
      IsEligible: eligible,
      EligibilityNote: note,
    };
  });
  const msExportHeaders = [...MARKET_SHARE_HEADERS, 'IsEligible', 'EligibilityNote'] as const;
  const msWs = XLSX.utils.json_to_sheet(msRows, { header: [...msExportHeaders] });
  msWs['!cols'] = makeColumnWidths(msExportHeaders, msRows);
  XLSX.utils.book_append_sheet(wb, msWs, WORKSHEET_NAMES.MARKET_SHARE);

  // 10. ASP
  const aspRows = (snapshot.asps ?? []).map((a) => ({
    ASPID: a.ASPID,
    SnapshotID: a.SnapshotID,
    PartID: a.PartID,
    ProductionYear: a.ProductionYear,
    ProductionQuarter: a.ProductionQuarter,
    ProductionPeriod: a.ProductionPeriod,
    ASPUSD: a.ASPUSD === null ? '' : a.ASPUSD,
    Comment: a.Comment,
    UpdatedAt: a.UpdatedAt,
    RecordVersion: a.RecordVersion,
  }));
  const aspWs = XLSX.utils.json_to_sheet(aspRows, { header: [...ASP_HEADERS] });
  aspWs['!cols'] = makeColumnWidths(ASP_HEADERS, aspRows);
  XLSX.utils.book_append_sheet(wb, aspWs, WORKSHEET_NAMES.ASP);

  // 11. FROZEN_SNAPSHOTS (immutable closed snapshot revisions)
  const frzRows = (snapshot.frozenSnapshots ?? []).map((f) => ({
    FrozenRevisionID: f.FrozenRevisionID,
    SnapshotID: f.SnapshotID,
    SnapshotMonth: f.SnapshotMonth,
    ClosedAt: f.ClosedAt,
    CalcVersion: f.CalcVersion,
    StatusHistorySequence: f.StatusHistorySequence,
    PayloadJSON: f.PayloadJSON,
  }));
  const frzWs = XLSX.utils.json_to_sheet(frzRows, { header: [...FROZEN_SNAPSHOT_HEADERS] });
  frzWs['!cols'] = makeColumnWidths(FROZEN_SNAPSHOT_HEADERS, frzRows);
  XLSX.utils.book_append_sheet(wb, frzWs, WORKSHEET_NAMES.FROZEN_SNAPSHOTS);

  // 12. ACTUAL_SALES (numeric cells, preserve blank vs 0)
  const actRows = (snapshot.actualSales ?? []).map((a) => ({
    ActualSalesID: a.ActualSalesID,
    PartID: a.PartID,
    ProductionYear: a.ProductionYear,
    ProductionQuarter: a.ProductionQuarter,
    ProductionPeriod: a.ProductionPeriod,
    DirectUnitsMu: a.DirectUnitsMu === null ? '' : a.DirectUnitsMu,
    DistiUnitsMu: a.DistiUnitsMu === null ? '' : a.DistiUnitsMu,
    BaseASPUSD: a.BaseASPUSD === null ? '' : a.BaseASPUSD,
    DistiMargin: a.DistiMargin,
    Comment: a.Comment,
    UpdatedAt: a.UpdatedAt,
    RecordVersion: a.RecordVersion,
  }));
  const actWs = XLSX.utils.json_to_sheet(actRows, { header: [...ACTUAL_SALES_HEADERS] });
  actWs['!cols'] = makeColumnWidths(ACTUAL_SALES_HEADERS, actRows);
  XLSX.utils.book_append_sheet(wb, actWs, WORKSHEET_NAMES.ACTUAL_SALES);

  // 13. PRICE_PROTECTION (full 6-decimal numeric precision)
  const ppRows = (snapshot.priceProtection ?? []).map((p) => ({
    PriceProtectionID: p.PriceProtectionID,
    ProductionYear: p.ProductionYear,
    ProductionQuarter: p.ProductionQuarter,
    ProductionPeriod: p.ProductionPeriod,
    PPAdjustment: roundPp6(p.PPAdjustment),
    Comment: p.Comment,
    UpdatedAt: p.UpdatedAt,
    RecordVersion: p.RecordVersion,
  }));
  const ppWs = XLSX.utils.json_to_sheet(ppRows, { header: [...PRICE_PROTECTION_HEADERS] });
  // Ensure 6-decimal Excel number format on PPAdjustment column (col E)
  ppRows.forEach((_, idx) => {
    const ref = XLSX.utils.encode_cell({ r: idx + 1, c: 4 });
    const cell = ppWs[ref];
    if (cell && cell.t === 'n') {
      cell.z = '0.000000';
    }
  });
  ppWs['!cols'] = makeColumnWidths(PRICE_PROTECTION_HEADERS, ppRows);
  XLSX.utils.book_append_sheet(wb, ppWs, WORKSHEET_NAMES.PRICE_PROTECTION);

  // 14. APP_SETTINGS
  const settingRows = (snapshot.appSettings ?? []).map((s) => ({
    Key: s.Key,
    Value: s.Value,
    Description: s.Description,
    UpdatedAt: s.UpdatedAt,
  }));
  const setWs = XLSX.utils.json_to_sheet(settingRows, { header: [...APP_SETTINGS_HEADERS] });
  setWs['!cols'] = makeColumnWidths(APP_SETTINGS_HEADERS, settingRows);
  XLSX.utils.book_append_sheet(wb, setWs, WORKSHEET_NAMES.APP_SETTINGS);

  return wb;
}

export function exportDatabaseToXlsx(snapshot: DatabaseSnapshot): void {
  const wb = buildRawDatabaseWorkbook(snapshot);
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${DATABASE_NAME}_${dateStamp}.xlsx`);
}

export interface CurrentViewExportPayload {
  fileLabel: string;
  sheetName: string;
  metadataRows: Array<[string, string]>;
  headers: string[];
  rows: Array<Array<string | number | null | undefined>>;
}

/**
 * Exports the currently rendered table view (active filters, quarter range,
 * expanded/collapsed rows, visible columns, and literal "N/A" display values).
 */
export function buildCurrentViewWorkbook(payload: CurrentViewExportPayload): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const safeSheet = payload.sheetName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Current_View';
  const aoa: Array<Array<string | number>> = [];

  for (const [k, v] of payload.metadataRows) {
    aoa.push([k, v]);
  }
  if (payload.metadataRows.length > 0) {
    aoa.push([]);
  }
  aoa.push(payload.headers);
  for (const r of payload.rows) {
    aoa.push(
      r.map((cell) => {
        if (cell === null || cell === undefined) return '';
        return cell;
      }),
    );
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = payload.headers.map((h, idx) => {
    let maxLen = h.length;
    for (const r of payload.rows.slice(0, 200)) {
      const len = String(r[idx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 44) };
  });
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  return wb;
}

export function exportCurrentViewToXlsx(payload: CurrentViewExportPayload): void {
  const wb = buildCurrentViewWorkbook(payload);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const safeName = payload.fileLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `SKH_View_${safeName}_${dateStamp}.xlsx`);
}

function detectCsvWorksheet(headers: string[]): keyof typeof WORKSHEET_NAMES | null {
  const set = new Set(headers.map((h) => h.trim()));
  if (set.has('ProjectID') && set.has('ModuleType')) return 'PROJECTS';
  if (set.has('VendorID') && set.has('VendorName')) return 'VENDORS';
  if (set.has('PartID') && set.has('PartNumber')) return 'PARTS';
  if (set.has('BOMID') && set.has('QtyPerModule')) return 'PROJECT_BOM';
  if (set.has('Category') && set.has('Code')) return 'REFERENCE_DATA';
  if (set.has('HistoryID') && set.has('RecordedSequence')) return 'STATUS_HISTORY';
  if (set.has('SnapshotID') && set.has('SnapshotStatus')) return 'SNAPSHOTS';
  if (set.has('RunRateID') && set.has('RunRateMu')) return 'RUN_RATE';
  if (set.has('MarketShareID') && set.has('MarketShare')) return 'MARKET_SHARE';
  if (set.has('ASPID') && set.has('ASPUSD')) return 'ASP';
  if (set.has('FrozenRevisionID') && set.has('PayloadJSON')) return 'FROZEN_SNAPSHOTS';
  if (set.has('ActualSalesID') && set.has('DirectUnitsMu')) return 'ACTUAL_SALES';
  if (set.has('PriceProtectionID') && set.has('PPAdjustment')) return 'PRICE_PROTECTION';
  if (set.has('Key') && set.has('Value') && set.has('Description')) return 'APP_SETTINGS';
  return null;
}

export async function parseAndImportFile(
  file: File,
  currentSnapshot: DatabaseSnapshot,
  mode: 'merge' | 'replace',
): Promise<{ snapshot: DatabaseSnapshot; summary: ImportSummary }> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const isCsv = file.name.toLowerCase().endsWith('.csv');
  const sheetsToRead = new Map<string, Record<string, unknown>[]>();

  if (isCsv) {
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('CSV file contains no readable sheet.');
    }
    const ws = workbook.Sheets[firstSheetName];
    const matrix = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });
    const headerRow = (matrix[0] ?? []).map((h) => String(h ?? '').trim());
    const detected = detectCsvWorksheet(headerRow);
    if (!detected) {
      throw new Error(
        'Could not detect worksheet type from CSV headers. Expected Phase 1 or Phase 2 standardized headers.',
      );
    }
    sheetsToRead.set(
      detected,
      XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' }),
    );
  } else {
    for (const sheetName of workbook.SheetNames) {
      const normalized = sheetName.trim().toUpperCase();
      if (normalized in WORKSHEET_NAMES) {
        const ws = workbook.Sheets[sheetName];
        sheetsToRead.set(
          normalized,
          XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' }),
        );
      }
    }
  }

  if (sheetsToRead.size === 0) {
    throw new Error(
      'No matching worksheets found. Expected standardized tabs (PROJECTS, VENDORS, PARTS, PROJECT_BOM, REFERENCE_DATA, STATUS_HISTORY, SNAPSHOTS, RUN_RATE, MARKET_SHARE, ASP).',
    );
  }

  const now = getUtcNowIso();
  const summary: ImportSummary = {
    mode,
    projectsAdded: 0,
    projectsUpdated: 0,
    vendorsAdded: 0,
    vendorsUpdated: 0,
    partsAdded: 0,
    partsUpdated: 0,
    bomAdded: 0,
    bomUpdated: 0,
    referenceAdded: 0,
    statusHistoryAdded: 0,
    snapshotsAdded: 0,
    snapshotsUpdated: 0,
    runRatesAdded: 0,
    runRatesUpdated: 0,
    marketSharesAdded: 0,
    marketSharesUpdated: 0,
    aspsAdded: 0,
    aspsUpdated: 0,
    frozenSnapshotsAdded: 0,
    actualSalesAdded: 0,
    actualSalesUpdated: 0,
    priceProtectionAdded: 0,
    priceProtectionUpdated: 0,
    appSettingsAdded: 0,
    appSettingsUpdated: 0,
    warnings: [],
    errors: [],
  };

  const nextProjects =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.PROJECTS)
      ? []
      : [...currentSnapshot.projects];
  const nextVendors =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.VENDORS)
      ? []
      : [...currentSnapshot.vendors];
  const nextParts =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.PARTS)
      ? []
      : [...currentSnapshot.parts];
  const nextBom =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.PROJECT_BOM)
      ? []
      : [...currentSnapshot.projectBom];
  const nextRef =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.REFERENCE_DATA)
      ? buildDefaultReferenceData()
      : [...currentSnapshot.referenceData];
  const nextHistory =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.STATUS_HISTORY)
      ? []
      : [...(currentSnapshot.statusHistory ?? [])];
  const nextSnapshots =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.SNAPSHOTS)
      ? []
      : [...(currentSnapshot.snapshots ?? [])];
  const nextRunRates =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.RUN_RATE)
      ? []
      : [...(currentSnapshot.runRates ?? [])];
  const nextMarketShares =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.MARKET_SHARE)
      ? []
      : [...(currentSnapshot.marketShares ?? [])];
  const nextAsps =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.ASP)
      ? []
      : [...(currentSnapshot.asps ?? [])];
  const nextFrozen =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.FROZEN_SNAPSHOTS)
      ? []
      : [...(currentSnapshot.frozenSnapshots ?? [])];
  const nextActualSales =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.ACTUAL_SALES)
      ? []
      : [...(currentSnapshot.actualSales ?? [])];
  const nextPriceProtection =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.PRICE_PROTECTION)
      ? []
      : [...(currentSnapshot.priceProtection ?? [])];
  const nextAppSettings =
    mode === 'replace' && sheetsToRead.has(WORKSHEET_NAMES.APP_SETTINGS)
      ? []
      : [...(currentSnapshot.appSettings ?? [])];

  let {
    PRJ: maxPrj,
    VND: maxVnd,
    PRT: maxPrt,
    BOM: maxBom,
    HST: maxHst,
    SNP: maxSnp,
    RR: maxRr,
    MS: maxMs,
    ASP: maxAsp,
    SEQ: maxSeq,
    FRZ: maxFrz,
    ACT: maxAct,
    PP: maxPp,
  } = currentSnapshot.counters;

  // 1. VENDORS
  (sheetsToRead.get(WORKSHEET_NAMES.VENDORS) ?? []).forEach((row, index) => {
    const vendorName = toStringVal(row.VendorName);
    if (!vendorName) {
      summary.warnings.push(`VENDORS row ${index + 2}: skipped blank VendorName.`);
      return;
    }
    let vendorId = toStringVal(row.VendorID);
    const existingById = vendorId ? nextVendors.findIndex((v) => v.VendorID === vendorId) : -1;
    const existingByName = nextVendors.findIndex(
      (v) => normalizeTextKey(v.VendorName) === normalizeTextKey(vendorName),
    );
    const targetIdx = existingById >= 0 ? existingById : existingByName;
    if (!vendorId) {
      if (targetIdx >= 0) vendorId = nextVendors[targetIdx].VendorID;
      else {
        maxVnd += 1;
        vendorId = `VND-${String(maxVnd).padStart(6, '0')}`;
      }
    } else {
      maxVnd = Math.max(maxVnd, parseEntityIdNumber(vendorId, 'VND'));
    }

    const rawIsRambus = hasRowValue(row, 'IsRambus')
      ? toBoolean(getRowValueByAliases(row, ['IsRambus']))
      : normalizeTextKey(vendorName) === 'rambus';

    const rec: VendorRecord = {
      VendorID: vendorId,
      VendorName: vendorName,
      IsRambus: rawIsRambus,
      VendorComment: toStringVal(row.VendorComment),
      CreatedAt: toStringVal(row.CreatedAt) || now,
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (targetIdx >= 0) {
      nextVendors[targetIdx] = { ...rec, VendorID: nextVendors[targetIdx].VendorID };
      summary.vendorsUpdated += 1;
    } else {
      nextVendors.push(rec);
      summary.vendorsAdded += 1;
    }
  });

  // 2. PARTS
  const validVendorIds = new Set(nextVendors.map((v) => v.VendorID));
  (sheetsToRead.get(WORKSHEET_NAMES.PARTS) ?? []).forEach((row, index) => {
    const vendorId = toStringVal(row.VendorID);
    const partNumber = toStringVal(row.PartNumber);
    const componentType = toStringVal(row.ComponentType);
    if (!vendorId || !partNumber || !componentType) {
      summary.warnings.push(`PARTS row ${index + 2}: skipped missing VendorID/PartNumber/ComponentType.`);
      return;
    }
    if (!validVendorIds.has(vendorId)) {
      summary.errors.push(`PARTS row ${index + 2}: VendorID "${vendorId}" does not exist.`);
      return;
    }
    let partId = toStringVal(row.PartID);
    const existingById = partId ? nextParts.findIndex((p) => p.PartID === partId) : -1;
    const existingByKey = nextParts.findIndex(
      (p) =>
        p.VendorID === vendorId &&
        normalizeTextKey(p.PartNumber) === normalizeTextKey(partNumber),
    );
    const targetIdx = existingById >= 0 ? existingById : existingByKey;
    if (!partId) {
      if (targetIdx >= 0) partId = nextParts[targetIdx].PartID;
      else {
        maxPrt += 1;
        partId = `PRT-${String(maxPrt).padStart(6, '0')}`;
      }
    } else {
      maxPrt = Math.max(maxPrt, parseEntityIdNumber(partId, 'PRT'));
    }

    const rec: PartRecord = {
      PartID: partId,
      VendorID: vendorId,
      PartNumber: partNumber,
      ComponentType: componentType,
      DeviceFamily: toStringVal(row.DeviceFamily),
      PartComment: toStringVal(row.PartComment),
      CreatedAt: toStringVal(row.CreatedAt) || now,
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (targetIdx >= 0) {
      nextParts[targetIdx] = { ...rec, PartID: nextParts[targetIdx].PartID };
      summary.partsUpdated += 1;
    } else {
      nextParts.push(rec);
      summary.partsAdded += 1;
    }
  });

  // 3. PROJECTS
  (sheetsToRead.get(WORKSHEET_NAMES.PROJECTS) ?? []).forEach((row, index) => {
    const customer = toStringVal(row.Customer) || 'SK hynix';
    const memoryGeneration = toStringVal(row.MemoryGeneration);
    const speed = toStringVal(row.Speed);
    const moduleType = toStringVal(row.ModuleType);
    if (!memoryGeneration || !speed || !moduleType) {
      summary.warnings.push(`PROJECTS row ${index + 2}: skipped missing required field.`);
      return;
    }
    const rawNode = toStringVal(row.DRAMProcessNode);
    const node = normalizeDramProcessNode(rawNode);
    const rawLc = toStringVal(row.LifeCycle) || 'Identified';
    const lifeCycle = isValidProjectLifeCycle(rawLc) ? rawLc : 'Identified';

    const sanitizeQuarter = (val: unknown): string => {
      const q = normalizeQuarter(toStringVal(val));
      return q && isValidQuarter(q) ? q : '';
    };

    let projectId = toStringVal(row.ProjectID);
    const existingIdx = projectId ? nextProjects.findIndex((p) => p.ProjectID === projectId) : -1;
    if (!projectId) {
      maxPrj += 1;
      projectId = `PRJ-${String(maxPrj).padStart(6, '0')}`;
    } else {
      maxPrj = Math.max(maxPrj, parseEntityIdNumber(projectId, 'PRJ'));
    }
    const remark = toStringVal(row.Remark);
    const rec: ProjectRecord = {
      ProjectID: projectId,
      Customer: customer,
      MemoryGeneration: memoryGeneration,
      Speed: speed,
      DRAMProcessNode: node,
      ModuleType: moduleType,
      Platform: toStringVal(row.Platform),
      Remark: remark,
      ProjectName: generateProjectName({
        Customer: customer,
        MemoryGeneration: memoryGeneration,
        Speed: speed,
        DRAMProcessNode: node,
        ModuleType: moduleType,
        Remark: remark,
      }),
      OriginalMPStart: sanitizeQuarter(
        getRowValueByAliases(row, [
          'OriginalMPStart',
          'OriginalMPStartQuarter',
          'OrigMPStart',
          'OrigMPStartQuarter',
        ]),
      ),
      CurrentMPStart: sanitizeQuarter(
        getRowValueByAliases(row, [
          'CurrentMPStart',
          'MPStartQuarter',
          'CurrentMPStartQuarter',
          'MPStart',
        ]),
      ),
      OriginalEOL: sanitizeQuarter(
        getRowValueByAliases(row, [
          'OriginalEOL',
          'OriginalEOLQuarter',
          'OrigEOL',
          'OrigEOLQuarter',
        ]),
      ),
      CurrentEOL: sanitizeQuarter(
        getRowValueByAliases(row, [
          'CurrentEOL',
          'CurrentEOLQuarter',
          'EOLQuarter',
          'EOL',
        ]),
      ),
      LifeCycle: lifeCycle,
      LifeCycleEffectiveQuarter: sanitizeQuarter(
        getRowValueByAliases(row, [
          'LifeCycleEffectiveQuarter',
          'LifeCycleEffQuarter',
          'LCEffectiveQuarter',
        ]),
      ),
      ProjectComment: toStringVal(row.ProjectComment),
      CreatedAt: toStringVal(row.CreatedAt) || now,
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (existingIdx >= 0) {
      nextProjects[existingIdx] = rec;
      summary.projectsUpdated += 1;
    } else {
      nextProjects.push(rec);
      summary.projectsAdded += 1;
    }
  });

  // 4. PROJECT_BOM
  const validProjectIds = new Set(nextProjects.map((p) => p.ProjectID));
  const validPartIds = new Set(nextParts.map((p) => p.PartID));
  (sheetsToRead.get(WORKSHEET_NAMES.PROJECT_BOM) ?? []).forEach((row, index) => {
    const projectId = toStringVal(row.ProjectID);
    const partId = toStringVal(row.PartID);
    if (!validProjectIds.has(projectId) || !validPartIds.has(partId)) {
      summary.errors.push(`PROJECT_BOM row ${index + 2}: missing FK (${projectId} / ${partId}).`);
      return;
    }
    const rawStatus = toStringVal(row.DesignStatus) || 'Not Started';
    const designStatus = isValidDeviceDesignStatus(rawStatus) ? rawStatus : 'Not Started';
    const rawQ = normalizeQuarter(toStringVal(row.DesignStatusEffectiveQuarter));
    const effQ = rawQ && isValidQuarter(rawQ) ? rawQ : '';

    let bomId = toStringVal(row.BOMID);
    const existingById = bomId ? nextBom.findIndex((b) => b.BOMID === bomId) : -1;
    const existingByKey = nextBom.findIndex(
      (b) => b.ProjectID === projectId && b.PartID === partId,
    );
    const targetIdx = existingById >= 0 ? existingById : existingByKey;
    if (!bomId) {
      if (targetIdx >= 0) bomId = nextBom[targetIdx].BOMID;
      else {
        maxBom += 1;
        bomId = `BOM-${String(maxBom).padStart(6, '0')}`;
      }
    } else {
      maxBom = Math.max(maxBom, parseEntityIdNumber(bomId, 'BOM'));
    }

    const rec: ProjectBomRecord = {
      BOMID: bomId,
      ProjectID: projectId,
      PartID: partId,
      ComponentDemandGroup: toStringVal(row.ComponentDemandGroup),
      QtyPerModule: toNumberVal(row.QtyPerModule, 1),
      DesignStatus: designStatus,
      DesignStatusEffectiveQuarter: effQ,
      DesignStatusLastUpdated: toStringVal(row.DesignStatusLastUpdated) || now,
      DeviceComment: toStringVal(row.DeviceComment),
      CreatedAt: toStringVal(row.CreatedAt) || now,
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (targetIdx >= 0) {
      nextBom[targetIdx] = { ...rec, BOMID: nextBom[targetIdx].BOMID };
      summary.bomUpdated += 1;
    } else {
      nextBom.push(rec);
      summary.bomAdded += 1;
    }
  });

  // 5. REFERENCE_DATA
  const validCategories = new Set<ReferenceCategory>([
    'MemoryGeneration',
    'ModuleType',
    'ComponentType',
    'DRAMProcessNode',
  ]);
  (sheetsToRead.get(WORKSHEET_NAMES.REFERENCE_DATA) ?? []).forEach((row) => {
    const category = toStringVal(row.Category) as ReferenceCategory;
    const code = toStringVal(row.Code);
    if (!validCategories.has(category) || !code || category === 'DRAMProcessNode') return;
    if (
      !nextRef.some(
        (r) => r.Category === category && r.Code.toLowerCase() === code.toLowerCase(),
      )
    ) {
      nextRef.push({
        id: `${category}::${code}`,
        Category: category,
        Code: code,
        DisplayLabel: toStringVal(row.DisplayLabel) || code,
        SortOrder: Number(row.SortOrder) || nextRef.length + 1,
      });
      summary.referenceAdded += 1;
    }
  });

  // 6. STATUS_HISTORY (append-only)
  const existingHistIds = new Set(nextHistory.map((h) => h.HistoryID));
  (sheetsToRead.get(WORKSHEET_NAMES.STATUS_HISTORY) ?? []).forEach((row) => {
    const entityType = toStringVal(row.EntityType) as StatusHistoryEntityType;
    const entityId = toStringVal(row.EntityID);
    const newStatus = toStringVal(row.NewStatus);
    if ((entityType !== 'Project' && entityType !== 'BOM') || !entityId || !newStatus) return;

    let histId = toStringVal(row.HistoryID);
    if (histId && existingHistIds.has(histId)) return; // Append-only: never overwrite
    if (!histId) {
      maxHst += 1;
      histId = `HST-${String(maxHst).padStart(6, '0')}`;
    } else {
      maxHst = Math.max(maxHst, parseEntityIdNumber(histId, 'HST'));
    }

    const seq = Number(row.RecordedSequence) || ++maxSeq;
    maxSeq = Math.max(maxSeq, seq);
    const recType = (toStringVal(row.RecordType) || 'Transition') as StatusHistoryRecordType;

    const rec: StatusHistoryRecord = {
      HistoryID: histId,
      EntityType: entityType,
      EntityID: entityId,
      RecordType: recType,
      PreviousStatus: toStringVal(row.PreviousStatus),
      NewStatus: newStatus,
      EffectiveQuarter: normalizeQuarter(toStringVal(row.EffectiveQuarter)),
      RecordedAt: toStringVal(row.RecordedAt) || now,
      RecordedSequence: seq,
      SupersedesHistoryID: toStringVal(row.SupersedesHistoryID),
      StateJSON: toStringVal(row.StateJSON) || '{}',
      OperationID: toStringVal(row.OperationID),
    };
    nextHistory.push(rec);
    existingHistIds.add(histId);
    summary.statusHistoryAdded += 1;
  });

  // 7. SNAPSHOTS
  (sheetsToRead.get(WORKSHEET_NAMES.SNAPSHOTS) ?? []).forEach((row) => {
    const snapName = toStringVal(row.SnapshotName);
    const snapMonth = toStringVal(row.SnapshotMonth);
    if (!snapName && !snapMonth) return;
    let snapId = toStringVal(row.SnapshotID);
    const existingIdx = snapId ? nextSnapshots.findIndex((s) => s.SnapshotID === snapId) : -1;
    if (!snapId) {
      maxSnp += 1;
      snapId = `SNP-${String(maxSnp).padStart(6, '0')}`;
    } else {
      maxSnp = Math.max(maxSnp, parseEntityIdNumber(snapId, 'SNP'));
    }
    const statusRaw = toStringVal(row.SnapshotStatus);
    const snapStatus: SnapshotStatus = statusRaw === 'Closed' ? 'Closed' : 'Current';

    const rec: SnapshotRecord = {
      SnapshotID: snapId,
      SnapshotName: snapName || snapMonth,
      SnapshotMonth: snapMonth,
      SnapshotStatus: snapStatus,
      CreatedAt: toStringVal(row.CreatedAt) || now,
      ClosedAt: toStringVal(row.ClosedAt),
      CalcVersion: toStringVal(row.CalcVersion) || CALC_VERSION,
      StatusHistorySequence: Number(row.StatusHistorySequence) || 0,
      FrozenRevisionID: toStringVal(row.FrozenRevisionID),
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (existingIdx >= 0) {
      nextSnapshots[existingIdx] = rec;
      summary.snapshotsUpdated += 1;
    } else {
      nextSnapshots.push(rec);
      summary.snapshotsAdded += 1;
    }
  });

  const validSnapIds = new Set(nextSnapshots.map((s) => s.SnapshotID));
  const validBomIds = new Set(nextBom.map((b) => b.BOMID));

  // 8. RUN_RATE
  (sheetsToRead.get(WORKSHEET_NAMES.RUN_RATE) ?? []).forEach((row, index) => {
    const snapshotId = toStringVal(row.SnapshotID);
    const projectId = toStringVal(row.ProjectID);
    const parsedQ = parseQuarter(normalizeQuarter(toStringVal(row.ProductionPeriod)));
    if (!snapshotId || !projectId || !parsedQ) {
      summary.warnings.push(`RUN_RATE row ${index + 2}: skipped invalid key fields.`);
      return;
    }
    if (!validSnapIds.has(snapshotId) || !validProjectIds.has(projectId)) {
      summary.errors.push(`RUN_RATE row ${index + 2}: missing FK (${snapshotId} / ${projectId}).`);
      return;
    }
    const targetIdx = nextRunRates.findIndex(
      (r) =>
        r.SnapshotID === snapshotId &&
        r.ProjectID === projectId &&
        r.ProductionPeriod === parsedQ.period,
    );
    let rrId = toStringVal(row.RunRateID);
    if (!rrId) {
      if (targetIdx >= 0) rrId = nextRunRates[targetIdx].RunRateID;
      else {
        maxRr += 1;
        rrId = `RR-${String(maxRr).padStart(6, '0')}`;
      }
    } else {
      maxRr = Math.max(maxRr, parseEntityIdNumber(rrId, 'RR'));
    }

    const rec: RunRateRecord = {
      RunRateID: rrId,
      SnapshotID: snapshotId,
      ProjectID: projectId,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      RunRateMu: toNullableNumber(row.RunRateMu),
      Source: toStringVal(row.Source),
      Comment: toStringVal(row.Comment),
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (targetIdx >= 0) {
      nextRunRates[targetIdx] = { ...rec, RunRateID: nextRunRates[targetIdx].RunRateID };
      summary.runRatesUpdated += 1;
    } else {
      nextRunRates.push(rec);
      summary.runRatesAdded += 1;
    }
  });

  // 9. MARKET_SHARE
  (sheetsToRead.get(WORKSHEET_NAMES.MARKET_SHARE) ?? []).forEach((row, index) => {
    const snapshotId = toStringVal(row.SnapshotID);
    const bomId = toStringVal(row.BOMID);
    const parsedQ = parseQuarter(normalizeQuarter(toStringVal(row.ProductionPeriod)));
    if (!snapshotId || !bomId || !parsedQ) {
      summary.warnings.push(`MARKET_SHARE row ${index + 2}: skipped invalid key fields.`);
      return;
    }
    if (!validSnapIds.has(snapshotId) || !validBomIds.has(bomId)) {
      summary.errors.push(`MARKET_SHARE row ${index + 2}: missing FK (${snapshotId} / ${bomId}).`);
      return;
    }
    const msVal = toNullableNumber(row.MarketShare);
    if (msVal !== null && (msVal < 0 || msVal > 1)) {
      summary.errors.push(`MARKET_SHARE row ${index + 2}: MarketShare must be decimal 0.00–1.00 (got ${msVal}).`);
      return;
    }

    const targetIdx = nextMarketShares.findIndex(
      (m) =>
        m.SnapshotID === snapshotId &&
        m.BOMID === bomId &&
        m.ProductionPeriod === parsedQ.period,
    );
    let msId = toStringVal(row.MarketShareID);
    if (!msId) {
      if (targetIdx >= 0) msId = nextMarketShares[targetIdx].MarketShareID;
      else {
        maxMs += 1;
        msId = `MS-${String(maxMs).padStart(6, '0')}`;
      }
    } else {
      maxMs = Math.max(maxMs, parseEntityIdNumber(msId, 'MS'));
    }

    const rec: MarketShareRecord = {
      MarketShareID: msId,
      SnapshotID: snapshotId,
      BOMID: bomId,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      MarketShare: msVal,
      Comment: toStringVal(row.Comment),
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (targetIdx >= 0) {
      nextMarketShares[targetIdx] = {
        ...rec,
        MarketShareID: nextMarketShares[targetIdx].MarketShareID,
      };
      summary.marketSharesUpdated += 1;
    } else {
      nextMarketShares.push(rec);
      summary.marketSharesAdded += 1;
    }
  });

  // 10. ASP
  (sheetsToRead.get(WORKSHEET_NAMES.ASP) ?? []).forEach((row, index) => {
    const snapshotId = toStringVal(row.SnapshotID);
    const partId = toStringVal(row.PartID);
    const parsedQ = parseQuarter(normalizeQuarter(toStringVal(row.ProductionPeriod)));
    if (!snapshotId || !partId || !parsedQ) {
      summary.warnings.push(`ASP row ${index + 2}: skipped invalid key fields.`);
      return;
    }
    if (!validSnapIds.has(snapshotId) || !validPartIds.has(partId)) {
      summary.errors.push(`ASP row ${index + 2}: missing FK (${snapshotId} / ${partId}).`);
      return;
    }
    const targetIdx = nextAsps.findIndex(
      (a) =>
        a.SnapshotID === snapshotId &&
        a.PartID === partId &&
        a.ProductionPeriod === parsedQ.period,
    );
    let aspId = toStringVal(row.ASPID);
    if (!aspId) {
      if (targetIdx >= 0) aspId = nextAsps[targetIdx].ASPID;
      else {
        maxAsp += 1;
        aspId = `ASP-${String(maxAsp).padStart(6, '0')}`;
      }
    } else {
      maxAsp = Math.max(maxAsp, parseEntityIdNumber(aspId, 'ASP'));
    }

    const rec: AspRecord = {
      ASPID: aspId,
      SnapshotID: snapshotId,
      PartID: partId,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      ASPUSD: toNullableNumber(row.ASPUSD),
      Comment: toStringVal(row.Comment),
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (targetIdx >= 0) {
      nextAsps[targetIdx] = { ...rec, ASPID: nextAsps[targetIdx].ASPID };
      summary.aspsUpdated += 1;
    } else {
      nextAsps.push(rec);
      summary.aspsAdded += 1;
    }
  });

  // 11. FROZEN_SNAPSHOTS (immutable; never overwrite existing revision IDs)
  const existingFrozenIds = new Set(nextFrozen.map((f) => f.FrozenRevisionID));
  (sheetsToRead.get(WORKSHEET_NAMES.FROZEN_SNAPSHOTS) ?? []).forEach((row) => {
    const revId = toStringVal(row.FrozenRevisionID);
    const snapId = toStringVal(row.SnapshotID);
    const payload = toStringVal(row.PayloadJSON);
    if (!revId || !snapId || !payload) return;
    if (existingFrozenIds.has(revId)) return;
    maxFrz = Math.max(maxFrz, parseEntityIdNumber(revId, 'FRZ'));
    const rec: FrozenSnapshotRecord = {
      FrozenRevisionID: revId,
      SnapshotID: snapId,
      SnapshotMonth: toStringVal(row.SnapshotMonth),
      ClosedAt: toStringVal(row.ClosedAt) || now,
      CalcVersion: toStringVal(row.CalcVersion) || CALC_VERSION,
      StatusHistorySequence: Number(row.StatusHistorySequence) || 0,
      PayloadJSON: payload,
    };
    nextFrozen.push(rec);
    existingFrozenIds.add(revId);
    summary.frozenSnapshotsAdded += 1;
  });

  // 12. ACTUAL_SALES (independent from snapshots)
  (sheetsToRead.get(WORKSHEET_NAMES.ACTUAL_SALES) ?? []).forEach((row, index) => {
    const partId = toStringVal(row.PartID);
    const parsedQ = parseQuarter(normalizeQuarter(toStringVal(row.ProductionPeriod)));
    if (!partId || !parsedQ) {
      summary.warnings.push(`ACTUAL_SALES row ${index + 2}: skipped invalid key fields.`);
      return;
    }
    if (!validPartIds.has(partId)) {
      summary.errors.push(`ACTUAL_SALES row ${index + 2}: PartID "${partId}" does not exist.`);
      return;
    }
    const marginRaw = toNullableNumber(row.DistiMargin);
    const distiMargin =
      marginRaw !== null && marginRaw >= 0 && marginRaw <= 1 ? marginRaw : DEFAULT_DISTI_MARGIN;

    const targetIdx = nextActualSales.findIndex(
      (a) => a.PartID === partId && a.ProductionPeriod === parsedQ.period,
    );
    let actId = toStringVal(row.ActualSalesID);
    if (!actId) {
      if (targetIdx >= 0) actId = nextActualSales[targetIdx].ActualSalesID;
      else {
        maxAct += 1;
        actId = `ACT-${String(maxAct).padStart(6, '0')}`;
      }
    } else {
      maxAct = Math.max(maxAct, parseEntityIdNumber(actId, 'ACT'));
    }

    const rec: ActualSalesRecord = {
      ActualSalesID: actId,
      PartID: partId,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      DirectUnitsMu: toNullableNumber(row.DirectUnitsMu),
      DistiUnitsMu: toNullableNumber(row.DistiUnitsMu),
      BaseASPUSD: toNullableNumber(row.BaseASPUSD),
      DistiMargin: distiMargin,
      Comment: toStringVal(row.Comment),
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (targetIdx >= 0) {
      nextActualSales[targetIdx] = { ...rec, ActualSalesID: nextActualSales[targetIdx].ActualSalesID };
      summary.actualSalesUpdated += 1;
    } else {
      nextActualSales.push(rec);
      summary.actualSalesAdded += 1;
    }
  });

  // 13. PRICE_PROTECTION (account-level, unique ProductionPeriod, 6-decimal precision)
  (sheetsToRead.get(WORKSHEET_NAMES.PRICE_PROTECTION) ?? []).forEach((row, index) => {
    const parsedQ = parseQuarter(normalizeQuarter(toStringVal(row.ProductionPeriod)));
    const adjRaw = toNullableNumber(row.PPAdjustment);
    if (!parsedQ || adjRaw === null) {
      summary.warnings.push(`PRICE_PROTECTION row ${index + 2}: skipped invalid quarter or PPAdjustment.`);
      return;
    }
    const targetIdx = nextPriceProtection.findIndex(
      (p) => p.ProductionPeriod === parsedQ.period,
    );
    let ppId = toStringVal(row.PriceProtectionID);
    if (!ppId) {
      if (targetIdx >= 0) ppId = nextPriceProtection[targetIdx].PriceProtectionID;
      else {
        maxPp += 1;
        ppId = `PP-${String(maxPp).padStart(6, '0')}`;
      }
    } else {
      maxPp = Math.max(maxPp, parseEntityIdNumber(ppId, 'PP'));
    }

    const rec: PriceProtectionRecord = {
      PriceProtectionID: ppId,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      PPAdjustment: roundPp6(adjRaw),
      Comment: toStringVal(row.Comment),
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
      RecordVersion: Math.max(1, Number(row.RecordVersion) || 1),
    };
    if (targetIdx >= 0) {
      nextPriceProtection[targetIdx] = {
        ...rec,
        PriceProtectionID: nextPriceProtection[targetIdx].PriceProtectionID,
      };
      summary.priceProtectionUpdated += 1;
    } else {
      nextPriceProtection.push(rec);
      summary.priceProtectionAdded += 1;
    }
  });

  // 14. APP_SETTINGS
  (sheetsToRead.get(WORKSHEET_NAMES.APP_SETTINGS) ?? []).forEach((row) => {
    const key = toStringVal(row.Key);
    if (!key) return;
    const targetIdx = nextAppSettings.findIndex((s) => s.Key === key);
    const rec: AppSettingRecord = {
      Key: key,
      Value: toStringVal(row.Value),
      Description: toStringVal(row.Description),
      UpdatedAt: toStringVal(row.UpdatedAt) || now,
    };
    if (targetIdx >= 0) {
      nextAppSettings[targetIdx] = rec;
      summary.appSettingsUpdated += 1;
    } else {
      nextAppSettings.push(rec);
      summary.appSettingsAdded += 1;
    }
  });

  return {
    snapshot: {
      projects: nextProjects,
      vendors: nextVendors,
      parts: nextParts,
      projectBom: nextBom,
      referenceData: nextRef,
      statusHistory: nextHistory,
      snapshots: nextSnapshots,
      runRates: nextRunRates,
      marketShares: nextMarketShares,
      asps: nextAsps,
      frozenSnapshots: nextFrozen,
      actualSales: nextActualSales,
      priceProtection: nextPriceProtection,
      appSettings: nextAppSettings,
      counters: {
        PRJ: maxPrj,
        VND: maxVnd,
        PRT: maxPrt,
        BOM: maxBom,
        HST: maxHst,
        SNP: maxSnp,
        RR: maxRr,
        MS: maxMs,
        ASP: maxAsp,
        SEQ: maxSeq,
        FRZ: maxFrz,
        ACT: maxAct,
        PP: maxPp,
      },
    },
    summary,
  };
}
