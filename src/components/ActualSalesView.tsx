import { Fragment, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  Receipt,
  Search,
  Trash2,
} from 'lucide-react';
import type { DatabaseSnapshot } from '../db/types';
import {
  DEFAULT_DISTI_MARGIN,
  buildActualSalesGrid,
  fmtPp4,
  fmtPp6,
  fmtPpDollarEquiv,
  roundPp6,
  type ActualPartQuarterMetrics,
  type ActualSalesPartSummary,
  type PriceProtectionCellInfo,
} from '../engine/actuals';
import { ALL_CANONICAL_QUARTERS, generateQuarterRange } from '../engine/calculations';
import { exportCurrentViewToXlsx } from '../utils/excelIo';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface ActualSalesViewProps {
  snapshot: DatabaseSnapshot;
  componentTypes: string[];
  onUpsertActualSales: (params: {
    PartID: string;
    ProductionPeriod: string;
    DirectUnitsMu: number | null;
    DistiUnitsMu: number | null;
    BaseASPUSD: number | null;
    DistiMargin?: number;
    Comment?: string;
  }) => Promise<void>;
  onUpsertPriceProtection: (params: {
    ProductionPeriod: string;
    PPAdjustment: number;
    Comment?: string;
  }) => Promise<void>;
  onClearPriceProtection: (productionPeriod: string) => Promise<void>;
  onLoadSampleData: () => void;
  onNavigateToParts: () => void;
}

function fmtMu(val: number | null): string {
  if (val === null) return '—';
  return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtUsd(val: number | null, decimals = 3): string {
  if (val === null) return '—';
  return `$${val.toFixed(decimals)}`;
}

function fmtRevM(val: number | null): string {
  if (val === null) return '—';
  const sign = val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}M`;
}

function fmtPct(val: number): string {
  return `${(val * 100).toFixed(2)}%`;
}

interface ActualEditorState {
  partId: string;
  partNumber: string;
  componentType: string;
  period: string;
  directUnits: string;
  distiUnits: string;
  baseAsp: string;
  distiMarginPct: string;
  comment: string;
}

interface PpEditorState {
  period: string;
  hasExistingRecord: boolean;
  amount: string;
  comment: string;
}

interface DrillState {
  title: string;
  partNumber: string;
  period: string;
  metrics: ActualPartQuarterMetrics;
}

export function ActualSalesView({
  snapshot,
  componentTypes,
  onUpsertActualSales,
  onUpsertPriceProtection,
  onClearPriceProtection,
  onLoadSampleData,
  onNavigateToParts,
}: ActualSalesViewProps) {
  const [startQuarter, setStartQuarter] = useState('2025-Q4');
  const [endQuarter, setEndQuarter] = useState('2026-Q4');
  const [componentFilter, setComponentFilter] = useState('');
  const [search, setSearch] = useState('');

  // Independent vertical expansion per Part for Units and Revenue
  const [expandedUnits, setExpandedUnits] = useState<Set<string>>(new Set());
  const [expandedRevenue, setExpandedRevenue] = useState<Set<string>>(new Set());

  // Editors & drill-downs
  const [actualEditor, setActualEditor] = useState<ActualEditorState | null>(null);
  const [actualBusy, setActualBusy] = useState(false);
  const [actualError, setActualError] = useState<string | null>(null);

  const [ppEditor, setPpEditor] = useState<PpEditorState | null>(null);
  const [ppBusy, setPpBusy] = useState(false);
  const [ppError, setPpError] = useState<string | null>(null);
  const [confirmClearPpPeriod, setConfirmClearPpPeriod] = useState<string | null>(null);

  const [drillState, setDrillState] = useState<DrillState | null>(null);

  const quarters = useMemo(() => {
    const list = generateQuarterRange(startQuarter, endQuarter);
    return list.length > 0 ? list : generateQuarterRange('2026-Q1', '2026-Q4');
  }, [startQuarter, endQuarter]);

  const grid = useMemo(
    () =>
      buildActualSalesGrid(snapshot, quarters, {
        rambusOnly: true,
        componentType: componentFilter,
        search,
      }),
    [snapshot, quarters, componentFilter, search],
  );

  const hasRambusParts = useMemo(() => {
    const rambusIds = new Set(snapshot.vendors.filter((v) => v.IsRambus).map((v) => v.VendorID));
    return snapshot.parts.some((p) => rambusIds.has(p.VendorID));
  }, [snapshot.vendors, snapshot.parts]);

  const toggleUnits = (partId: string) => {
    setExpandedUnits((prev) => {
      const next = new Set(prev);
      if (next.has(partId)) next.delete(partId);
      else next.add(partId);
      return next;
    });
  };

  const toggleRevenue = (partId: string) => {
    setExpandedRevenue((prev) => {
      const next = new Set(prev);
      if (next.has(partId)) next.delete(partId);
      else next.add(partId);
      return next;
    });
  };

  const expandAll = () => {
    const allIds = new Set(grid.partRows.map((r) => r.part.PartID));
    setExpandedUnits(new Set(allIds));
    setExpandedRevenue(new Set(allIds));
  };

  const collapseAll = () => {
    setExpandedUnits(new Set());
    setExpandedRevenue(new Set());
  };

  const openActualEditor = (row: ActualSalesPartSummary, period: string) => {
    const m = row.byQuarter[period];
    setActualError(null);
    setActualEditor({
      partId: row.part.PartID,
      partNumber: row.part.PartNumber,
      componentType: row.part.ComponentType,
      period,
      directUnits: m?.directUnitsMu !== null && m?.directUnitsMu !== undefined ? String(m.directUnitsMu) : '',
      distiUnits: m?.distiUnitsMu !== null && m?.distiUnitsMu !== undefined ? String(m.distiUnitsMu) : '',
      baseAsp: m?.baseAspUsd !== null && m?.baseAspUsd !== undefined ? String(m.baseAspUsd) : '',
      distiMarginPct: String(Number(((m?.distiMargin ?? DEFAULT_DISTI_MARGIN) * 100).toFixed(4))),
      comment: m?.record?.Comment ?? '',
    });
  };

  const saveActualEditor = async () => {
    if (!actualEditor) return;
    setActualError(null);
    const parseOptNum = (raw: string, label: string): number | null => {
      const t = raw.trim();
      if (t === '') return null;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`${label} must be blank or a non-negative number.`);
      }
      return n;
    };

    try {
      const directUnits = parseOptNum(actualEditor.directUnits, 'Direct Units');
      const distiUnits = parseOptNum(actualEditor.distiUnits, 'Disti Units');
      const baseAsp = parseOptNum(actualEditor.baseAsp, 'Base ASP');
      const marginPct = Number(actualEditor.distiMarginPct.trim());
      if (!Number.isFinite(marginPct) || marginPct < 0 || marginPct > 100) {
        throw new Error('Disti Margin (%) must be between 0 and 100.');
      }

      setActualBusy(true);
      await onUpsertActualSales({
        PartID: actualEditor.partId,
        ProductionPeriod: actualEditor.period,
        DirectUnitsMu: directUnits,
        DistiUnitsMu: distiUnits,
        BaseASPUSD: baseAsp,
        DistiMargin: marginPct / 100,
        Comment: actualEditor.comment,
      });
      setActualEditor(null);
    } catch (err) {
      setActualError(err instanceof Error ? err.message : 'Unable to save actual sales.');
    } finally {
      setActualBusy(false);
    }
  };

  const openPpEditor = (cell: PriceProtectionCellInfo) => {
    setPpError(null);
    setPpEditor({
      period: cell.period,
      hasExistingRecord: cell.hasRecord,
      amount: cell.hasRecord && cell.adjustmentM !== null ? cell.adjustmentM.toFixed(6) : '',
      comment: cell.record?.Comment ?? '',
    });
  };

  const savePpEditor = async () => {
    if (!ppEditor) return;
    setPpError(null);
    const trimmed = ppEditor.amount.trim();
    if (trimmed === '') {
      setPpError('Enter a numeric adjustment (e.g. -0.019437 or 0), or use Clear Record.');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setPpError('Enter a valid number in USD millions (up to 6 decimal places).');
      return;
    }
    try {
      setPpBusy(true);
      await onUpsertPriceProtection({
        ProductionPeriod: ppEditor.period,
        PPAdjustment: roundPp6(parsed),
        Comment: ppEditor.comment,
      });
      setPpEditor(null);
    } catch (err) {
      setPpError(err instanceof Error ? err.message : 'Unable to save Price Protection.');
    } finally {
      setPpBusy(false);
    }
  };

  const parsedPpPreview = useMemo(() => {
    if (!ppEditor) return null;
    const t = ppEditor.amount.trim();
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) ? roundPp6(n) : null;
  }, [ppEditor]);

  const handleExportCurrentView = () => {
    const headers = ['Part / Account Line', 'Metric', ...quarters, 'Range Total'];
    const rows: Array<Array<string | number | null>> = [];

    for (const partRow of grid.partRows) {
      const pid = partRow.part.PartID;
      const unitsExp = expandedUnits.has(pid);
      const revExp = expandedRevenue.has(pid);

      rows.push([
        partRow.part.PartNumber,
        'Total Units (Mu)',
        ...quarters.map((q) => (partRow.byQuarter[q]?.totalUnitsMu !== null ? Number(partRow.byQuarter[q].totalUnitsMu!.toFixed(4)) : '—')),
        partRow.totalUnitsMu !== null ? Number(partRow.totalUnitsMu.toFixed(4)) : '—',
      ]);
      if (unitsExp) {
        rows.push([
          partRow.part.PartNumber,
          '  Direct Units (Mu)',
          ...quarters.map((q) => (partRow.byQuarter[q]?.directUnitsMu !== null ? partRow.byQuarter[q].directUnitsMu : '—')),
          partRow.totalDirectUnitsMu !== null ? partRow.totalDirectUnitsMu : '—',
        ]);
        rows.push([
          partRow.part.PartNumber,
          '  Disti Units (Mu)',
          ...quarters.map((q) => (partRow.byQuarter[q]?.distiUnitsMu !== null ? partRow.byQuarter[q].distiUnitsMu : '—')),
          partRow.totalDistiUnitsMu !== null ? partRow.totalDistiUnitsMu : '—',
        ]);
      }

      rows.push([
        partRow.part.PartNumber,
        'Base ASP ($)',
        ...quarters.map((q) => (partRow.byQuarter[q]?.baseAspUsd !== null ? partRow.byQuarter[q].baseAspUsd : '—')),
        partRow.weightedBaseAspUsd !== null ? Number(partRow.weightedBaseAspUsd.toFixed(3)) : 'N/A',
      ]);

      rows.push([
        partRow.part.PartNumber,
        'Revenue ($M)',
        ...quarters.map((q) => (partRow.byQuarter[q]?.actualPartRevenueM !== null ? Number(partRow.byQuarter[q].actualPartRevenueM!.toFixed(4)) : '—')),
        partRow.totalRevenueM !== null ? Number(partRow.totalRevenueM.toFixed(4)) : '—',
      ]);
      if (revExp) {
        rows.push([
          partRow.part.PartNumber,
          '  Direct Revenue ($M)',
          ...quarters.map((q) => (partRow.byQuarter[q]?.directRevenueM !== null ? Number(partRow.byQuarter[q].directRevenueM!.toFixed(4)) : '—')),
          partRow.totalDirectRevenueM !== null ? Number(partRow.totalDirectRevenueM.toFixed(4)) : '—',
        ]);
        rows.push([
          partRow.part.PartNumber,
          '  Disti ASP ($)',
          ...quarters.map((q) => (partRow.byQuarter[q]?.distiAspUsd !== null ? Number(partRow.byQuarter[q].distiAspUsd!.toFixed(4)) : '—')),
          '—',
        ]);
        rows.push([
          partRow.part.PartNumber,
          '  Disti Margin (%)',
          ...quarters.map((q) => Number(((partRow.byQuarter[q]?.distiMargin ?? DEFAULT_DISTI_MARGIN) * 100).toFixed(2))),
          '—',
        ]);
        rows.push([
          partRow.part.PartNumber,
          '  Disti Revenue ($M)',
          ...quarters.map((q) => (partRow.byQuarter[q]?.distiRevenueM !== null ? Number(partRow.byQuarter[q].distiRevenueM!.toFixed(4)) : '—')),
          partRow.totalDistiRevenueM !== null ? Number(partRow.totalDistiRevenueM.toFixed(4)) : '—',
        ]);
        rows.push([
          partRow.part.PartNumber,
          '  Blended ASP ($)',
          ...quarters.map((q) => (partRow.byQuarter[q]?.blendedAspUsd !== null ? Number(partRow.byQuarter[q].blendedAspUsd!.toFixed(4)) : 'N/A')),
          partRow.weightedBlendedAspUsd !== null ? Number(partRow.weightedBlendedAspUsd.toFixed(4)) : 'N/A',
        ]);
      }
    }

    rows.push([
      'ACCOUNT TOTAL',
      'Sum Rambus Part Revenue ($M, excl. PP)',
      ...quarters.map((q) => (grid.partRevenueByQuarter[q] !== null ? Number(grid.partRevenueByQuarter[q]!.toFixed(4)) : '—')),
      grid.totalPartRevenueM !== null ? Number(grid.totalPartRevenueM.toFixed(4)) : '—',
    ]);
    rows.push([
      'ACCOUNT LEVEL',
      'Price Protection ($M, 6-dec exact)',
      ...quarters.map((q) => {
        const cell = grid.ppByQuarter[q];
        return cell?.hasRecord && cell.adjustmentM !== null ? roundPp6(cell.adjustmentM) : '—';
      }),
      grid.totalPpAdjustmentM !== null ? roundPp6(grid.totalPpAdjustmentM) : '—',
    ]);
    rows.push([
      'ACCOUNT TOTAL',
      'Account Actual Revenue ($M, incl. PP)',
      ...quarters.map((q) => (grid.accountRevenueByQuarter[q] !== null ? roundPp6(grid.accountRevenueByQuarter[q]!) : '—')),
      grid.totalAccountRevenueM !== null ? roundPp6(grid.totalAccountRevenueM) : '—',
    ]);

    exportCurrentViewToXlsx({
      fileLabel: 'Actual_Sales',
      sheetName: 'Actual_Sales_View',
      metadataRows: [
        ['View', 'Actual Sales (Snapshot-Independent)'],
        ['Quarter Range', `${quarters[0]} – ${quarters[quarters.length - 1]}`],
        ['Component Type Filter', componentFilter || 'All'],
        ['Search Filter', search || 'None'],
        ['Note', 'Price Protection is account-level only and excluded from part revenues and blended ASPs.'],
      ],
      headers,
      rows,
    });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">Actual Sales</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Rambus actual shipments, Direct/Disti revenue breakdown, and account-level Price Protection (independent from forecast snapshots).
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCurrentView}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto"
        >
          <Download className="h-3.5 w-3.5 text-slate-500" />
          <span>Export Current View (.xlsx)</span>
        </button>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search part number or family..."
              aria-label="Search actual sales parts"
              className="w-56 rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by component type"
            value={componentFilter}
            onChange={(e) => setComponentFilter(e.target.value)}
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="">All Components</option>
            {componentTypes.map((ct) => (
              <option key={ct} value={ct}>{ct}</option>
            ))}
          </select>

          <span className="h-4 w-px bg-slate-200" aria-hidden="true" />

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span>Range:</span>
            <select
              aria-label="Actual sales start quarter"
              value={startQuarter}
              onChange={(e) => setStartQuarter(e.target.value)}
              className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800"
            >
              {ALL_CANONICAL_QUARTERS.map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </select>
            <span className="text-slate-400">–</span>
            <select
              aria-label="Actual sales end quarter"
              value={endQuarter}
              onChange={(e) => setEndQuarter(e.target.value)}
              className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800"
            >
              {ALL_CANONICAL_QUARTERS.map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={expandAll}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
          >
            <ChevronsUpDown className="h-3 w-3" />
            <span>Expand All</span>
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
          >
            <ChevronsDownUp className="h-3 w-3" />
            <span>Collapse All</span>
          </button>
        </div>
      </div>

      {/* Empty state */}
      {!hasRambusParts ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <Receipt className="mx-auto h-8 w-8 text-slate-300" />
          <h2 className="mt-3 text-sm font-semibold text-slate-800">No Rambus parts configured yet</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Actual Sales tracks shipments for Rambus-flagged vendor parts. Add a Rambus vendor and parts, or load the optional sample dataset.
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onNavigateToParts}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Go to Vendors &amp; Parts
            </button>
            <button
              type="button"
              onClick={onLoadSampleData}
              className="rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
            >
              Load Sample Data
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto grid-scroll">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                <tr>
                  <th className="sticky left-0 z-30 min-w-[245px] border-r border-slate-200 bg-slate-50 px-3 py-2 text-left">
                    Part Number / Metric
                  </th>
                  {quarters.map((q) => (
                    <th
                      key={q}
                      className="min-w-[96px] px-2.5 py-2 text-right font-mono text-[11px] font-semibold text-slate-700 whitespace-nowrap"
                    >
                      {q}
                    </th>
                  ))}
                  <th className="min-w-[106px] border-l border-slate-200 bg-slate-100 px-3 py-2 text-right font-semibold text-slate-800 whitespace-nowrap">
                    Range Total
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {grid.partRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={quarters.length + 2}
                      className="px-4 py-8 text-center text-xs text-slate-500"
                    >
                      No Rambus parts match the current filter.
                    </td>
                  </tr>
                ) : (
                  grid.partRows.map((row) => {
                    const pid = row.part.PartID;
                    const uOpen = expandedUnits.has(pid);
                    const rOpen = expandedRevenue.has(pid);
                    return (
                      <Fragment key={pid}>
                        {/* Part header stripe */}
                        <tr className="border-t-2 border-slate-200 bg-slate-50/70">
                          <td
                            colSpan={quarters.length + 2}
                            className="sticky left-0 z-10 px-3 py-1.5"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-slate-900">
                                {row.part.PartNumber}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {row.part.ComponentType}
                                {row.part.DeviceFamily ? ` · ${row.part.DeviceFamily}` : ''}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">
                                {row.part.PartID}
                              </span>
                            </div>
                          </td>
                        </tr>

                        {/* Row 1: Total Units (expandable -> Direct Units, Disti Units) */}
                        <tr className="bg-white hover:bg-slate-50/60">
                          <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-1.5">
                            <button
                              type="button"
                              onClick={() => toggleUnits(pid)}
                              aria-label={`Toggle unit breakdown for ${row.part.PartNumber}`}
                              className="flex w-full items-center gap-1.5 text-left text-xs font-medium text-slate-800"
                            >
                              {uOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              )}
                              <span>Total Units (Mu)</span>
                            </button>
                          </td>
                          {quarters.map((q) => {
                            const m = row.byQuarter[q];
                            return (
                              <td key={`${pid}-tu-${q}`} className="p-0 text-right">
                                <button
                                  type="button"
                                  onClick={() => openActualEditor(row, q)}
                                  title="Click to edit Direct/Disti Units, Base ASP, and Margin"
                                  className="w-full px-2.5 py-1.5 text-right font-mono text-[11px] tabular-nums text-slate-900 hover:bg-blue-50/70 whitespace-nowrap"
                                >
                                  {fmtMu(m?.totalUnitsMu ?? null)}
                                </button>
                              </td>
                            );
                          })}
                          <td className="border-l border-slate-200 bg-slate-50 px-3 py-1.5 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                            {fmtMu(row.totalUnitsMu)}
                          </td>
                        </tr>

                        {uOpen && (
                          <>
                            <tr className="bg-slate-50/30">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/90 pl-8 pr-3 py-1 text-[11px] text-slate-600">
                                Direct Units (Mu)
                              </td>
                              {quarters.map((q) => {
                                const m = row.byQuarter[q];
                                return (
                                  <td key={`${pid}-du-${q}`} className="p-0 text-right">
                                    <button
                                      type="button"
                                      onClick={() => openActualEditor(row, q)}
                                      className="w-full px-2.5 py-1 text-right font-mono text-[11px] tabular-nums text-slate-600 hover:bg-blue-50/70 whitespace-nowrap"
                                    >
                                      {fmtMu(m?.directUnitsMu ?? null)}
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="border-l border-slate-200 bg-slate-50 px-3 py-1 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
                                {fmtMu(row.totalDirectUnitsMu)}
                              </td>
                            </tr>
                            <tr className="bg-slate-50/30">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/90 pl-8 pr-3 py-1 text-[11px] text-slate-600">
                                Disti Units (Mu)
                              </td>
                              {quarters.map((q) => {
                                const m = row.byQuarter[q];
                                return (
                                  <td key={`${pid}-diu-${q}`} className="p-0 text-right">
                                    <button
                                      type="button"
                                      onClick={() => openActualEditor(row, q)}
                                      className="w-full px-2.5 py-1 text-right font-mono text-[11px] tabular-nums text-slate-600 hover:bg-blue-50/70 whitespace-nowrap"
                                    >
                                      {fmtMu(m?.distiUnitsMu ?? null)}
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="border-l border-slate-200 bg-slate-50 px-3 py-1 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
                                {fmtMu(row.totalDistiUnitsMu)}
                              </td>
                            </tr>
                          </>
                        )}

                        {/* Row 2: Base ASP (editable) */}
                        <tr className="bg-white hover:bg-slate-50/60">
                          <td className="sticky left-0 z-10 border-r border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-700">
                            Base ASP ($)
                          </td>
                          {quarters.map((q) => {
                            const m = row.byQuarter[q];
                            const missingAsp = m?.totalUnitsMu !== null && m?.baseAspUsd === null;
                            return (
                              <td key={`${pid}-asp-${q}`} className="p-0 text-right">
                                <button
                                  type="button"
                                  onClick={() => openActualEditor(row, q)}
                                  title={
                                    missingAsp
                                      ? 'Units exist but Base ASP is missing (Incomplete)'
                                      : 'Click to edit Base ASP'
                                  }
                                  className={`w-full px-2.5 py-1.5 text-right font-mono text-[11px] tabular-nums hover:bg-blue-50/70 whitespace-nowrap ${
                                    missingAsp
                                      ? 'bg-amber-50/70 font-medium text-amber-800'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {missingAsp ? 'Missing' : fmtUsd(m?.baseAspUsd ?? null, 3)}
                                </button>
                              </td>
                            );
                          })}
                          <td className="border-l border-slate-200 bg-slate-50 px-3 py-1.5 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
                            {row.weightedBaseAspUsd !== null ? fmtUsd(row.weightedBaseAspUsd, 3) : '—'}
                          </td>
                        </tr>

                        {/* Row 3: Revenue (expandable -> Direct Rev, Disti ASP, Disti Margin, Disti Rev, Blended ASP) */}
                        <tr className="bg-white hover:bg-slate-50/60">
                          <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-1.5">
                            <button
                              type="button"
                              onClick={() => toggleRevenue(pid)}
                              aria-label={`Toggle revenue breakdown for ${row.part.PartNumber}`}
                              className="flex w-full items-center gap-1.5 text-left text-xs font-semibold text-slate-900"
                            >
                              {rOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              )}
                              <span>Revenue ($M)</span>
                            </button>
                          </td>
                          {quarters.map((q) => {
                            const m = row.byQuarter[q];
                            return (
                              <td key={`${pid}-rev-${q}`} className="p-0 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    m &&
                                    m.hasAnyInput &&
                                    setDrillState({
                                      title: 'Actual Part Revenue Breakdown',
                                      partNumber: row.part.PartNumber,
                                      period: q,
                                      metrics: m,
                                    })
                                  }
                                  className={`w-full px-2.5 py-1.5 text-right font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                                    m?.hasAnyInput
                                      ? 'text-slate-900 hover:bg-blue-50/70'
                                      : 'text-slate-400 cursor-default'
                                  }`}
                                >
                                  {fmtRevM(m?.actualPartRevenueM ?? null)}
                                </button>
                              </td>
                            );
                          })}
                          <td className="border-l border-slate-200 bg-slate-50 px-3 py-1.5 text-right font-mono text-[11px] font-bold tabular-nums text-slate-900 whitespace-nowrap">
                            {fmtRevM(row.totalRevenueM)}
                          </td>
                        </tr>

                        {rOpen && (
                          <>
                            <tr className="bg-slate-50/30">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/90 pl-8 pr-3 py-1 text-[11px] text-slate-600">
                                Direct Revenue ($M)
                              </td>
                              {quarters.map((q) => {
                                const m = row.byQuarter[q];
                                return (
                                  <td key={`${pid}-drev-${q}`} className="p-0 text-right">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        m?.hasAnyInput &&
                                        setDrillState({
                                          title: 'Direct Revenue Calculation',
                                          partNumber: row.part.PartNumber,
                                          period: q,
                                          metrics: m,
                                        })
                                      }
                                      className="w-full px-2.5 py-1 text-right font-mono text-[11px] tabular-nums text-slate-600 hover:bg-blue-50/70 whitespace-nowrap"
                                    >
                                      {fmtRevM(m?.directRevenueM ?? null)}
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="border-l border-slate-200 bg-slate-50 px-3 py-1 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
                                {fmtRevM(row.totalDirectRevenueM)}
                              </td>
                            </tr>
                            <tr className="bg-slate-50/30">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/90 pl-8 pr-3 py-1 text-[11px] text-slate-600">
                                Disti ASP ($)
                              </td>
                              {quarters.map((q) => {
                                const m = row.byQuarter[q];
                                return (
                                  <td
                                    key={`${pid}-dasp-${q}`}
                                    className="px-2.5 py-1 text-right font-mono text-[11px] tabular-nums text-slate-600 whitespace-nowrap"
                                  >
                                    {fmtUsd(m?.distiAspUsd ?? null, 3)}
                                  </td>
                                );
                              })}
                              <td className="border-l border-slate-200 bg-slate-50 px-3 py-1 text-right font-mono text-[11px] text-slate-400">
                                —
                              </td>
                            </tr>
                            <tr className="bg-slate-50/30">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/90 pl-8 pr-3 py-1 text-[11px] text-slate-600">
                                Disti Margin (%)
                              </td>
                              {quarters.map((q) => {
                                const m = row.byQuarter[q];
                                return (
                                  <td key={`${pid}-dm-${q}`} className="p-0 text-right">
                                    <button
                                      type="button"
                                      onClick={() => openActualEditor(row, q)}
                                      className="w-full px-2.5 py-1 text-right font-mono text-[11px] tabular-nums text-slate-600 hover:bg-blue-50/70 whitespace-nowrap"
                                    >
                                      {m?.record ? fmtPct(m.distiMargin) : '—'}
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="border-l border-slate-200 bg-slate-50 px-3 py-1 text-right font-mono text-[11px] text-slate-400">
                                —
                              </td>
                            </tr>
                            <tr className="bg-slate-50/30">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/90 pl-8 pr-3 py-1 text-[11px] text-slate-600">
                                Disti Revenue ($M)
                              </td>
                              {quarters.map((q) => {
                                const m = row.byQuarter[q];
                                return (
                                  <td key={`${pid}-direv-${q}`} className="p-0 text-right">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        m?.hasAnyInput &&
                                        setDrillState({
                                          title: 'Disti Revenue Calculation',
                                          partNumber: row.part.PartNumber,
                                          period: q,
                                          metrics: m,
                                        })
                                      }
                                      className="w-full px-2.5 py-1 text-right font-mono text-[11px] tabular-nums text-slate-600 hover:bg-blue-50/70 whitespace-nowrap"
                                    >
                                      {fmtRevM(m?.distiRevenueM ?? null)}
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="border-l border-slate-200 bg-slate-50 px-3 py-1 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
                                {fmtRevM(row.totalDistiRevenueM)}
                              </td>
                            </tr>
                            <tr className="bg-slate-50/30">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/90 pl-8 pr-3 py-1 text-[11px] text-slate-600">
                                Blended ASP ($)
                              </td>
                              {quarters.map((q) => {
                                const m = row.byQuarter[q];
                                return (
                                  <td key={`${pid}-basp-${q}`} className="p-0 text-right">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        m?.hasAnyInput &&
                                        setDrillState({
                                          title: 'Blended ASP (excl. Price Protection)',
                                          partNumber: row.part.PartNumber,
                                          period: q,
                                          metrics: m,
                                        })
                                      }
                                      className="w-full px-2.5 py-1 text-right font-mono text-[11px] tabular-nums text-slate-600 hover:bg-blue-50/70 whitespace-nowrap"
                                    >
                                      {m?.blendedAspUsd !== null ? fmtUsd(m.blendedAspUsd, 3) : '—'}
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="border-l border-slate-200 bg-slate-50 px-3 py-1 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
                                {row.weightedBlendedAspUsd !== null
                                  ? fmtUsd(row.weightedBlendedAspUsd, 3)
                                  : '—'}
                              </td>
                            </tr>
                          </>
                        )}
                      </Fragment>
                    );
                  })
                )}

                {/* Account-level Subtotal: Sum Actual Part Revenue (excl. PP) */}
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-900">
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                    Sum Part Revenue (excl. PP)
                  </td>
                  {quarters.map((q) => (
                    <td
                      key={`sumpart-${q}`}
                      className="px-2.5 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap"
                    >
                      {fmtRevM(grid.partRevenueByQuarter[q])}
                    </td>
                  ))}
                  <td className="border-l border-slate-300 bg-slate-100 px-3 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                    {fmtRevM(grid.totalPartRevenueM)}
                  </td>
                </tr>

                {/* Account-level Price Protection Row (4 decimals in grid, 6 decimals in editor) */}
                <tr className="bg-blue-50/40">
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-blue-50/80 px-3 py-2">
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-blue-900">Price Protection</span>
                      <span className="text-[10px] text-blue-700">
                        Account-level · click cell for 6-dec editor
                      </span>
                    </div>
                  </td>
                  {quarters.map((q) => {
                    const cell = grid.ppByQuarter[q];
                    return (
                      <td key={`pp-${q}`} className="p-0 text-right">
                        <button
                          type="button"
                          onClick={() => cell && openPpEditor(cell)}
                          title={
                            cell?.hasRecord
                              ? `${fmtPp6(cell.adjustmentM)} (${fmtPpDollarEquiv(cell.adjustmentM)})${
                                  cell.isPpOnlyQuarter ? ' · PP-only quarter' : ''
                                }${cell.record?.Comment ? ` · ${cell.record.Comment}` : ''}`
                              : 'No adjustment record — click to add Price Protection'
                          }
                          className={`w-full px-2.5 py-2 text-right font-mono text-[11px] tabular-nums hover:bg-blue-100/70 whitespace-nowrap ${
                            cell?.hasRecord
                              ? cell.adjustmentM && cell.adjustmentM < 0
                                ? 'font-medium text-red-700'
                                : cell.adjustmentM && cell.adjustmentM > 0
                                  ? 'font-medium text-emerald-700'
                                  : 'text-slate-700'
                              : 'text-slate-400'
                          }`}
                        >
                          {cell?.hasRecord ? (
                            <span className="inline-flex flex-col items-end leading-tight">
                              <span>{fmtPp4(cell.adjustmentM)}</span>
                              {cell.isExplicitZero && (
                                <span className="text-[9px] font-sans text-slate-500">explicit 0</span>
                              )}
                              {cell.isPpOnlyQuarter && (
                                <span className="text-[9px] font-sans text-amber-700">PP-only</span>
                              )}
                            </span>
                          ) : (
                            '—'
                          )}
                        </button>
                      </td>
                    );
                  })}
                  <td
                    className="border-l border-slate-300 bg-blue-100/50 px-3 py-2 text-right font-mono text-[11px] font-semibold tabular-nums text-blue-950 whitespace-nowrap"
                    title={
                      grid.totalPpAdjustmentM !== null
                        ? `Exact 6-dec total: ${fmtPp6(grid.totalPpAdjustmentM)}`
                        : 'No PP records in range'
                    }
                  >
                    {grid.hasAnyPpRecordInRange ? fmtPp4(grid.totalPpAdjustmentM) : '—'}
                  </td>
                </tr>

                {/* Account Actual Revenue (incl. PP, counted once per quarter) */}
                <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-3 py-2.5 text-xs">
                    Account Actual Revenue (incl. PP)
                  </td>
                  {quarters.map((q) => (
                    <td
                      key={`acctrev-${q}`}
                      className="px-2.5 py-2.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap"
                    >
                      {fmtRevM(grid.accountRevenueByQuarter[q])}
                    </td>
                  ))}
                  <td className="border-l border-slate-300 bg-slate-200 px-3 py-2.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                    {fmtRevM(grid.totalAccountRevenueM)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 bg-slate-50/60 px-3.5 py-2 text-[11px] text-slate-500">
            Click any <span className="font-medium text-slate-700">Units / Base ASP / Margin</span> cell to edit actuals, any <span className="font-medium text-slate-700">Revenue / Blended ASP</span> cell to inspect the formula breakdown, or any <span className="font-medium text-slate-700">Price Protection</span> cell to edit the exact 6-decimal account-level adjustment.
          </div>
        </div>
      )}

      {/* Actual Sales Input Editor Modal */}
      <Modal
        open={actualEditor !== null}
        title={
          actualEditor
            ? `Edit Actual Sales · ${actualEditor.partNumber}`
            : 'Edit Actual Sales'
        }
        subtitle={
          actualEditor
            ? `${actualEditor.period} · ${actualEditor.componentType} · Leave blank for missing data, enter 0 for confirmed zero.`
            : undefined
        }
        onClose={() => !actualBusy && setActualEditor(null)}
        maxWidthClass="max-w-md"
      >
        {actualEditor && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="font-medium text-slate-700">Direct Units (Mu)</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={actualEditor.directUnits}
                  onChange={(e) =>
                    setActualEditor((prev) => (prev ? { ...prev, directUnits: e.target.value } : null))
                  }
                  placeholder="Blank"
                  className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>

              <label className="block text-xs">
                <span className="font-medium text-slate-700">Disti Units (Mu)</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={actualEditor.distiUnits}
                  onChange={(e) =>
                    setActualEditor((prev) => (prev ? { ...prev, distiUnits: e.target.value } : null))
                  }
                  placeholder="Blank"
                  className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>

              <label className="block text-xs">
                <span className="font-medium text-slate-700">Base ASP (USD)</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={actualEditor.baseAsp}
                  onChange={(e) =>
                    setActualEditor((prev) => (prev ? { ...prev, baseAsp: e.target.value } : null))
                  }
                  placeholder="Blank"
                  className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>

              <label className="block text-xs">
                <span className="font-medium text-slate-700">Disti Margin (%)</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={actualEditor.distiMarginPct}
                  onChange={(e) =>
                    setActualEditor((prev) =>
                      prev ? { ...prev, distiMarginPct: e.target.value } : null,
                    )
                  }
                  className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="font-medium text-slate-700">Comment</span>
              <textarea
                rows={2}
                value={actualEditor.comment}
                onChange={(e) =>
                  setActualEditor((prev) => (prev ? { ...prev, comment: e.target.value } : null))
                }
                placeholder="Optional note on shipment split or pricing..."
                className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            {actualError && (
              <p className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
                {actualError}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setActualEditor(null)}
                disabled={actualBusy}
                className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveActualEditor}
                disabled={actualBusy}
                className="rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-slate-300"
              >
                {actualBusy ? 'Saving...' : 'Save Actuals'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Price Protection 6-Decimal Editor Modal */}
      <Modal
        open={ppEditor !== null}
        title={ppEditor ? `Price Protection · ${ppEditor.period}` : 'Price Protection'}
        subtitle="Account-level adjustment in USD millions (up to 6 decimal places). Never allocated to individual parts."
        onClose={() => !ppBusy && setPpEditor(null)}
        maxWidthClass="max-w-md"
      >
        {ppEditor && (
          <div className="space-y-3.5">
            <label className="block text-xs">
              <span className="font-medium text-slate-700">PP Adjustment ($M, +/- or explicit 0)</span>
              <input
                type="number"
                step="0.000001"
                value={ppEditor.amount}
                onChange={(e) =>
                  setPpEditor((prev) => (prev ? { ...prev, amount: e.target.value } : null))
                }
                placeholder="-0.019437 or 0"
                className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span className="text-slate-600">Dollar-equivalent effect</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {parsedPpPreview !== null ? fmtPpDollarEquiv(parsedPpPreview) : '—'}
              </span>
            </div>

            {parsedPpPreview === 0 && (
              <p className="text-[11px] text-slate-500">
                Saving <span className="font-mono font-medium">0.000000</span> stores an explicit zero adjustment (distinct from no PP record).
              </p>
            )}

            <label className="block text-xs">
              <span className="font-medium text-slate-700">Comment</span>
              <textarea
                rows={2}
                value={ppEditor.comment}
                onChange={(e) =>
                  setPpEditor((prev) => (prev ? { ...prev, comment: e.target.value } : null))
                }
                placeholder="Reason for contractual price protection adjustment..."
                className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            {ppError && (
              <p className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
                {ppError}
              </p>
            )}

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <div>
                {ppEditor.hasExistingRecord && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearPpPeriod(ppEditor.period)}
                    disabled={ppBusy}
                    className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear Record</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPpEditor(null)}
                  disabled={ppBusy}
                  className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={savePpEditor}
                  disabled={ppBusy}
                  className="rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-slate-300"
                >
                  {ppBusy ? 'Saving...' : 'Save PP'}
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Formula Drill-Down Modal for Calculated Cells */}
      <Modal
        open={drillState !== null}
        title={drillState?.title ?? 'Calculation Breakdown'}
        subtitle={
          drillState
            ? `${drillState.partNumber} · ${drillState.period} · Excludes account-level Price Protection`
            : undefined
        }
        onClose={() => setDrillState(null)}
        maxWidthClass="max-w-md"
      >
        {drillState && (
          <div className="space-y-2.5 text-xs">
            <div className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
              <div className="flex justify-between px-3 py-2">
                <span className="text-slate-600">Direct Units (Mu)</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtMu(drillState.metrics.directUnitsMu)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-2">
                <span className="text-slate-600">Disti Units (Mu)</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtMu(drillState.metrics.distiUnitsMu)}
                </span>
              </div>
              <div className="flex justify-between bg-slate-50 px-3 py-2 font-medium">
                <span className="text-slate-800">Total Units = Direct + Disti</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtMu(drillState.metrics.totalUnitsMu)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-2">
                <span className="text-slate-600">Base ASP (USD)</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtUsd(drillState.metrics.baseAspUsd, 4)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-2">
                <span className="text-slate-600">
                  Disti Margin
                </span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtPct(drillState.metrics.distiMargin)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-2">
                <span className="text-slate-600">Disti ASP = Base × (1 − Margin)</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtUsd(drillState.metrics.distiAspUsd, 4)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-2">
                <span className="text-slate-600">Direct Revenue = Direct × Base ASP</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtRevM(drillState.metrics.directRevenueM)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-2">
                <span className="text-slate-600">Disti Revenue = Disti × Disti ASP</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtRevM(drillState.metrics.distiRevenueM)}
                </span>
              </div>
              <div className="flex justify-between bg-blue-50/60 px-3 py-2 font-semibold text-blue-950">
                <span>Actual Part Revenue ($M)</span>
                <span className="font-mono tabular-nums">
                  {fmtRevM(drillState.metrics.actualPartRevenueM)}
                </span>
              </div>
              <div className="flex justify-between bg-slate-50 px-3 py-2 font-medium">
                <span className="text-slate-800">Blended ASP = Rev ÷ Total Units</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {fmtUsd(drillState.metrics.blendedAspUsd, 4)}
                </span>
              </div>
            </div>
            {drillState.metrics.record?.Comment && (
              <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <strong className="font-medium text-slate-800">Note:</strong>{' '}
                {drillState.metrics.record.Comment}
              </p>
            )}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setDrillState(null)}
                className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Clear Price Protection Confirmation */}
      <ConfirmDialog
        open={confirmClearPpPeriod !== null}
        title={`Clear Price Protection for ${confirmClearPpPeriod ?? ''}?`}
        message="This removes the adjustment record so the quarter returns to 'no adjustment record' (distinct from explicit zero 0.000000)."
        confirmLabel="Clear Record"
        destructive
        onCancel={() => setConfirmClearPpPeriod(null)}
        onConfirm={async () => {
          if (!confirmClearPpPeriod) return;
          const period = confirmClearPpPeriod;
          setConfirmClearPpPeriod(null);
          await onClearPriceProtection(period);
          setPpEditor(null);
        }}
      />
    </div>
  );
}
