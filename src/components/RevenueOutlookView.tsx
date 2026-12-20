import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  Filter,
  Lock,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import type {
  DatabaseSnapshot,
  ProjectLifeCycle,
  SnapshotRecord,
} from '../db/types';
import {
  DRAM_PROCESS_NODE_OPTIONS,
  PROJECT_LIFECYCLE_OPTIONS,
  formatKstDate,
} from '../utils/businessRules';
import {
  ALL_CANONICAL_QUARTERS,
  generateQuarterRange,
  parseQuarter,
} from '../engine/calculations';
import {
  CHART_GROUP_DIMENSIONS,
  EMPTY_OUTLOOK_FILTERS,
  OUTLOOK_DIMENSIONS,
  aggregateOutlookMetrics,
  buildOutlookRows,
  buildQuarterlyChartData,
  computeAnnualKpis,
  computeDataCompleteness,
  getDefaultBaseYear,
  groupOutlookRows,
  resolveEffectiveSnapshotContext,
  type AggregatedMetrics,
  type ChartGroupDimension,
  type KpiDelta,
  type OutlookDimension,
} from '../engine/outlook';
import { DataCompletenessPanel } from './DataCompletenessPanel';
import { ActualVsFunnelTab } from './ActualVsFunnelTab';
import { exportCurrentViewToXlsx } from '../utils/excelIo';
import {
  CalculationDrillDownModal,
  type DrillDownSelection,
} from './CalculationDrillDownModal';

export type RevenueOutlookTab = 'quarterly' | 'actual-vs-funnel' | 'completeness';
type GridMetric = 'revenue' | 'tam-som' | 'ms' | 'asp';

interface RevenueOutlookViewProps {
  snapshot: DatabaseSnapshot;
  selectedSnapshotId: string;
  onSelectSnapshotId: (snapshotId: string) => void;
  onOpenCloseSnapshotModal: () => void;
  memoryGenerations: string[];
  moduleTypes: string[];
  componentTypes: string[];
  onLoadSampleData: () => void;
  onOpenProject: (projectId: string) => void;
}

const YEAR_OPTIONS = Array.from({ length: 14 }, (_, i) => 2022 + i);

function fmtRevShort(val: number | null): string {
  if (val === null) return '—';
  return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}M`;
}

function fmtMuShort(val: number | null): string {
  if (val === null) return '—';
  return `${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtPctShort(val: number | null): string {
  if (val === null) return '—';
  return `${(val * 100).toFixed(1)}%`;
}

function fmtAspShort(val: number | null): string {
  if (val === null) return '—';
  return `$${val.toFixed(2)}`;
}

function renderDelta(delta: KpiDelta) {
  const colorClass =
    delta.direction === 'up'
      ? 'text-emerald-700'
      : delta.direction === 'down'
        ? 'text-red-700'
        : delta.direction === 'flat'
          ? 'text-slate-600'
          : 'text-slate-400';
  return (
    <span
      className={`font-mono text-xs font-semibold tabular-nums ${colorClass}`}
      title={delta.tooltip}
    >
      {delta.display}
    </span>
  );
}

function renderGridCellValue(m: AggregatedMetrics | undefined, metric: GridMetric): string {
  if (!m) return '—';
  if (metric === 'revenue') {
    return fmtRevShort(m.rambusRevenueM);
  }
  if (metric === 'tam-som') {
    if (m.deduplicatedTamMu === null && m.rambusSomMu === null) return '—';
    const som = m.rambusSomMu !== null ? m.rambusSomMu.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
    const tam = m.deduplicatedTamMu !== null ? m.deduplicatedTamMu.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
    return `${som} / ${tam}`;
  }
  if (metric === 'ms') {
    return fmtPctShort(m.weightedRambusMs);
  }
  return fmtAspShort(m.weightedRambusAsp);
}

export function RevenueOutlookView({
  snapshot,
  selectedSnapshotId,
  onSelectSnapshotId,
  onOpenCloseSnapshotModal,
  memoryGenerations,
  moduleTypes,
  componentTypes,
  onLoadSampleData,
  onOpenProject,
}: RevenueOutlookViewProps) {
  const [activeTab, setActiveTab] = useState<RevenueOutlookTab>('quarterly');
  const [showFilters, setShowFilters] = useState(true);

  const orderedSnapshots = useMemo(() => {
    return [...snapshot.snapshots].sort((a, b) => {
      if (a.SnapshotStatus !== b.SnapshotStatus) {
        return a.SnapshotStatus === 'Current' ? -1 : 1;
      }
      return b.SnapshotMonth.localeCompare(a.SnapshotMonth);
    });
  }, [snapshot.snapshots]);

  const currentSnapshot: SnapshotRecord | null = useMemo(
    () => snapshot.snapshots.find((s) => s.SnapshotStatus === 'Current') ?? null,
    [snapshot.snapshots],
  );

  const effectiveResolution = useMemo(
    () => resolveEffectiveSnapshotContext(snapshot, selectedSnapshotId),
    [snapshot, selectedSnapshotId],
  );
  const { context, snapshot: activeSnap, isClosed, frozenRevisionId } = effectiveResolution;

  const [baseYear, setBaseYear] = useState<number>(() => getDefaultBaseYear(activeSnap));

  // Sync default Base Year when user switches Snapshot (Current -> KST year; Closed -> snapshot year)
  useEffect(() => {
    setBaseYear(getDefaultBaseYear(activeSnap));
  }, [activeSnap?.SnapshotID, activeSnap?.SnapshotStatus]);

  // Filters & Grouping
  const [filters, setFilters] = useState(EMPTY_OUTLOOK_FILTERS);
  const [startQuarter, setStartQuarter] = useState('2026-Q1');
  const [endQuarter, setEndQuarter] = useState('2028-Q4');
  const [groupBy, setGroupBy] = useState<OutlookDimension>('Component Type');
  const [thenBy, setThenBy] = useState<OutlookDimension | ''>('Part Number');
  const [chartGroupBy, setChartGroupBy] = useState<ChartGroupDimension>('Component Type');
  const [gridMetric, setGridMetric] = useState<GridMetric>('revenue');

  // Expanded groups & drill-down
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [drillDown, setDrillDown] = useState<DrillDownSelection | null>(null);

  const quarters = useMemo(() => {
    const list = generateQuarterRange(startQuarter, endQuarter);
    return list.length > 0 ? list : generateQuarterRange('2026-Q1', '2028-Q4');
  }, [startQuarter, endQuarter]);

  const yearColumns = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const q of quarters) {
      const pq = parseQuarter(q);
      if (!pq) continue;
      const arr = map.get(pq.year) ?? [];
      arr.push(q);
      map.set(pq.year, arr);
    }
    return Array.from(map.entries()).map(([year, qs]) => ({ year, quarters: qs }));
  }, [quarters]);

  // Dynamic filter dropdown options from effective snapshot context
  const filterOptions = useMemo(() => {
    const customers = new Set<string>();
    const speeds = new Set<string>();
    const platforms = new Set<string>();
    const remarks = new Set<string>();
    const families = new Set<string>();

    for (const p of context.projects) {
      if (p.Customer) customers.add(p.Customer);
      if (p.Speed) speeds.add(p.Speed);
      if (p.Platform) platforms.add(p.Platform);
      if (p.Remark) remarks.add(p.Remark);
    }
    for (const pt of context.parts) {
      if (pt.DeviceFamily) families.add(pt.DeviceFamily);
    }
    return {
      customers: Array.from(customers).sort(),
      speeds: Array.from(speeds).sort((a, b) => Number(a) - Number(b)),
      platforms: Array.from(platforms).sort(),
      remarks: Array.from(remarks).sort(),
      families: Array.from(families).sort(),
    };
  }, [context.projects, context.parts]);

  // Annual KPI Cards (strictly uses all 4 calendar quarters of Base Year & Next Year)
  const kpis = useMemo(() => computeAnnualKpis(context, baseYear), [context, baseYear]);

  // Filtered Outlook Rows for Chart & Table
  const detailRows = useMemo(
    () => buildOutlookRows(context, quarters, filters),
    [context, quarters, filters],
  );

  const groupedData = useMemo(
    () => groupOutlookRows(detailRows, quarters, groupBy, thenBy),
    [detailRows, quarters, groupBy, thenBy],
  );

  const grandTotal = useMemo(() => {
    const byQuarter: Record<string, AggregatedMetrics> = {};
    for (const q of quarters) {
      byQuarter[q] = aggregateOutlookMetrics(detailRows, [q]);
    }
    const byYear: Record<number, AggregatedMetrics> = {};
    for (const yg of yearColumns) {
      byYear[yg.year] = aggregateOutlookMetrics(detailRows, yg.quarters);
    }
    return {
      byQuarter,
      byYear,
      total: aggregateOutlookMetrics(detailRows, quarters),
    };
  }, [detailRows, quarters, yearColumns]);

  const chartModel = useMemo(
    () => buildQuarterlyChartData(detailRows, quarters, chartGroupBy),
    [detailRows, quarters, chartGroupBy],
  );

  // Data Completeness issues for the selected quarter range
  const completenessIssues = useMemo(
    () => computeDataCompleteness(context, quarters),
    [context, quarters],
  );

  const activeFilterCount = useMemo(
    () => Object.values(filters).filter(Boolean).length,
    [filters],
  );

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAll = () => {
    const next = new Set<string>();
    for (const g of groupedData) {
      next.add(g.key);
      for (const sg of g.subGroups) next.add(sg.key);
    }
    setExpandedKeys(next);
  };

  const collapseAll = () => setExpandedKeys(new Set());

  const hasAnyData = context.projects.length > 0 && context.projectBom.length > 0;

  return (
    <div className="space-y-4">
      {/* Page Header & Snapshot Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">Revenue Outlook</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Quarterly funnel revenue, deduplicated TAM/SOM, weighted M/S, and snapshot governance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Snapshot Selector */}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span className="font-medium whitespace-nowrap">Snapshot:</span>
            <select
              aria-label="Select snapshot"
              value={activeSnap?.SnapshotID ?? ''}
              onChange={(e) => onSelectSnapshotId(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {orderedSnapshots.length === 0 ? (
                <option value="">No Snapshot</option>
              ) : (
                orderedSnapshots.map((s) => (
                  <option key={s.SnapshotID} value={s.SnapshotID}>
                    {s.SnapshotName} ({s.SnapshotStatus})
                  </option>
                ))
              )}
            </select>
          </label>

          {/* Shared Base Year Selector */}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span className="font-medium whitespace-nowrap">Base Year:</span>
            <select
              aria-label="Base year for annual KPIs"
              value={baseYear}
              onChange={(e) => setBaseYear(Number(e.target.value))}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {YEAR_OPTIONS.map((y) => (
                <option key={y} value={y}>
                  {y} (vs {y + 1})
                </option>
              ))}
            </select>
          </label>

          {/* Close Monthly Snapshot Button */}
          {currentSnapshot && (
            <button
              type="button"
              onClick={onOpenCloseSnapshotModal}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5 text-slate-500" />
              <span>Close {currentSnapshot.SnapshotName}</span>
            </button>
          )}
        </div>
      </div>

      {/* Read-only Closed Snapshot Banner */}
      {isClosed && activeSnap && (
        <div
          role="status"
          className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900"
        >
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <Lock className="h-4 w-4 shrink-0 text-amber-700 mt-0.5 sm:mt-0" />
            <span className="leading-snug">
              <strong className="font-semibold">Read-only Closed Snapshot</strong> — Viewing frozen{' '}
              <span className="font-mono font-medium">{activeSnap.SnapshotName}</span>
              {frozenRevisionId ? ` (${frozenRevisionId})` : ''}
              {activeSnap.ClosedAt ? ` · Closed ${formatKstDate(activeSnap.ClosedAt)} (KST)` : ''}.
              Future edits to Current cannot alter these results.
            </span>
          </div>
          {currentSnapshot && (
            <button
              type="button"
              onClick={() => onSelectSnapshotId(currentSnapshot.SnapshotID)}
              className="shrink-0 font-medium text-amber-900 underline hover:text-amber-950 whitespace-nowrap self-start sm:self-center"
            >
              Return to {currentSnapshot.SnapshotName} (Current)
            </button>
          )}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="border-b border-slate-200 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('quarterly')}
          className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'quarterly'
              ? 'border-blue-700 text-blue-800'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Quarterly Outlook
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('actual-vs-funnel')}
          className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'actual-vs-funnel'
              ? 'border-blue-700 text-blue-800'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Actual vs Funnel
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('completeness')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'completeness'
              ? 'border-blue-700 text-blue-800'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>Data Completeness</span>
          {completenessIssues.length > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums leading-none ${
                completenessIssues.some((i) => i.severity === 'Error')
                  ? 'bg-red-100 text-red-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {completenessIssues.length}
            </span>
          )}
        </button>
      </div>

      {/* Empty DB state */}
      {!hasAnyData ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <TrendingUp className="mx-auto h-8 w-8 text-slate-300" />
          <h2 className="mt-3 text-sm font-semibold text-slate-800">
            No forecast data available yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Add projects, BOM devices, Run Rates, Market Shares, and ASPs — or load the optional
            sample dataset to explore quarterly revenue rollups and snapshot closure.
          </p>
          <button
            type="button"
            onClick={onLoadSampleData}
            className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            Load Sample Data
          </button>
        </div>
      ) : activeTab === 'actual-vs-funnel' ? (
        <ActualVsFunnelTab
          context={context}
          snapshotLabel={activeSnap?.SnapshotName ?? 'Current'}
          isClosedSnapshot={isClosed}
          actualSales={snapshot.actualSales ?? []}
          priceProtection={snapshot.priceProtection ?? []}
          baseYear={baseYear}
          memoryGenerations={memoryGenerations}
          moduleTypes={moduleTypes}
          componentTypes={componentTypes}
        />
      ) : activeTab === 'completeness' ? (
        <DataCompletenessPanel
          issues={completenessIssues}
          quartersLabel={`${quarters[0]} – ${quarters[quarters.length - 1]}`}
          isClosed={isClosed}
          onOpenProject={onOpenProject}
        />
      ) : (
        <div className="space-y-4">
          {/* FIVE COMPACT KPI CARDS IN ONE HORIZONTAL ROW ON DESKTOP */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {/* 1. Rambus Revenue ($M) */}
            <div
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 flex flex-col justify-between"
              data-testid="kpi-revenue"
            >
              <p className="text-[11px] font-medium text-slate-500">Rambus Revenue ($M)</p>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.baseYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {fmtRevShort(kpis.rambusRevenue.base)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.nextYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {fmtRevShort(kpis.rambusRevenue.next)}
                  </span>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
                <span className="text-[10px] text-slate-400">YoY Growth</span>
                {renderDelta(kpis.rambusRevenue.yoy)}
              </div>
            </div>

            {/* 2. Rambus SOM (Mu) */}
            <div
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 flex flex-col justify-between"
              data-testid="kpi-som"
            >
              <p className="text-[11px] font-medium text-slate-500">Rambus SOM (Mu)</p>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.baseYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {fmtMuShort(kpis.rambusSom.base)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.nextYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {fmtMuShort(kpis.rambusSom.next)}
                  </span>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
                <span className="text-[10px] text-slate-400">YoY Growth</span>
                {renderDelta(kpis.rambusSom.yoy)}
              </div>
            </div>

            {/* 3. Component TAM (Mu) */}
            <div
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 flex flex-col justify-between"
              data-testid="kpi-tam"
            >
              <p className="text-[11px] font-medium text-slate-500">Component TAM (Mu)</p>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.baseYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {fmtMuShort(kpis.componentTam.base)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.nextYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {fmtMuShort(kpis.componentTam.next)}
                  </span>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
                <span className="text-[10px] text-slate-400">YoY Growth</span>
                {renderDelta(kpis.componentTam.yoy)}
              </div>
            </div>

            {/* 4. Weighted Rambus M/S */}
            <div
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 flex flex-col justify-between"
              data-testid="kpi-ms"
            >
              <p className="text-[11px] font-medium text-slate-500">Weighted Rambus M/S</p>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.baseYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {fmtPctShort(kpis.weightedRambusMs.base)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.nextYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {fmtPctShort(kpis.weightedRambusMs.next)}
                  </span>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
                <span className="text-[10px] text-slate-400">YoY Change</span>
                {renderDelta(kpis.weightedRambusMs.deltaPp)}
              </div>
            </div>

            {/* 5. Data Completeness (NO YoY %) */}
            <div
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 flex flex-col justify-between"
              data-testid="kpi-completeness"
            >
              <p className="text-[11px] font-medium text-slate-500">Data Completeness</p>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.baseYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {kpis.dataCompleteness.base.pct !== null
                      ? `${kpis.dataCompleteness.base.pct.toFixed(0)}%`
                      : '—'}
                    <span className="ml-1 text-[10px] font-normal text-slate-500">
                      ({kpis.dataCompleteness.base.completedRows}/{kpis.dataCompleteness.base.requiredRows})
                    </span>
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">{kpis.nextYear}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {kpis.dataCompleteness.next.pct !== null
                      ? `${kpis.dataCompleteness.next.pct.toFixed(0)}%`
                      : '—'}
                    <span className="ml-1 text-[10px] font-normal text-slate-500">
                      ({kpis.dataCompleteness.next.completedRows}/{kpis.dataCompleteness.next.requiredRows})
                    </span>
                  </span>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
                <span className="text-[10px] text-slate-400">Open Issues</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('completeness')}
                  className="font-mono text-xs font-semibold tabular-nums text-blue-700 hover:underline"
                >
                  {completenessIssues.length} review
                </button>
              </div>
            </div>
          </div>

          {/* Filter & Grouping Bar */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
                >
                  <Filter className="h-3.5 w-3.5 text-slate-400" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="font-mono text-[10px] font-semibold text-blue-700">
                      ({activeFilterCount})
                    </span>
                  )}
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                      showFilters ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <span className="h-4 w-px bg-slate-200" aria-hidden="true" />

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <span>Range:</span>
                  <select
                    aria-label="Start quarter"
                    value={startQuarter}
                    onChange={(e) => setStartQuarter(e.target.value)}
                    className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800"
                  >
                    {ALL_CANONICAL_QUARTERS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                  <span className="text-slate-400">–</span>
                  <select
                    aria-label="End quarter"
                    value={endQuarter}
                    onChange={(e) => setEndQuarter(e.target.value)}
                    className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800"
                  >
                    {ALL_CANONICAL_QUARTERS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <span>Group By:</span>
                  <select
                    aria-label="Group by dimension"
                    value={groupBy}
                    onChange={(e) => {
                      const next = e.target.value as OutlookDimension;
                      setGroupBy(next);
                      if (thenBy === next) setThenBy('');
                      setExpandedKeys(new Set());
                    }}
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                  >
                    {OUTLOOK_DIMENSIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <span>Then By:</span>
                  <select
                    aria-label="Then by dimension"
                    value={thenBy}
                    onChange={(e) => {
                      setThenBy(e.target.value as OutlookDimension | '');
                      setExpandedKeys(new Set());
                    }}
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                  >
                    <option value="">None</option>
                    {OUTLOOK_DIMENSIONS.filter((d) => d !== groupBy).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilters(EMPTY_OUTLOOK_FILTERS)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            {showFilters && (
              <div className="grid grid-cols-2 gap-2 px-3.5 py-2.5 sm:grid-cols-4 lg:grid-cols-7">
                <select
                  aria-label="Filter by customer"
                  value={filters.customer}
                  onChange={(e) => setFilters((f) => ({ ...f, customer: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Customers</option>
                  {filterOptions.customers.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>

                <select
                  aria-label="Filter by memory generation"
                  value={filters.memoryGeneration}
                  onChange={(e) => setFilters((f) => ({ ...f, memoryGeneration: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Generations</option>
                  {memoryGenerations.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>

                <select
                  aria-label="Filter by speed"
                  value={filters.speed}
                  onChange={(e) => setFilters((f) => ({ ...f, speed: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Speeds</option>
                  {filterOptions.speeds.map((s) => (
                    <option key={s} value={s}>{s} MT/s</option>
                  ))}
                </select>

                <select
                  aria-label="Filter by DRAM process node"
                  value={filters.dramProcessNode}
                  onChange={(e) => setFilters((f) => ({ ...f, dramProcessNode: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All DRAM Nodes</option>
                  {DRAM_PROCESS_NODE_OPTIONS.map((n) => (
                    <option key={n.code} value={n.code}>{n.label}</option>
                  ))}
                  <option value="__BLANK__">Unspecified</option>
                </select>

                <select
                  aria-label="Filter by module type"
                  value={filters.moduleType}
                  onChange={(e) => setFilters((f) => ({ ...f, moduleType: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Modules</option>
                  {moduleTypes.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>

                <select
                  aria-label="Filter by platform"
                  value={filters.platform}
                  onChange={(e) => setFilters((f) => ({ ...f, platform: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Platforms</option>
                  {filterOptions.platforms.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>

                <select
                  aria-label="Filter by remark"
                  value={filters.remark}
                  onChange={(e) => setFilters((f) => ({ ...f, remark: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Remarks</option>
                  {filterOptions.remarks.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                  <option value="__BLANK__">Blank</option>
                </select>

                <select
                  aria-label="Filter by project"
                  value={filters.projectId}
                  onChange={(e) => setFilters((f) => ({ ...f, projectId: e.target.value }))}
                  className="col-span-2 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Projects</option>
                  {context.projects.map((p) => (
                    <option key={p.ProjectID} value={p.ProjectID}>
                      {p.ProjectID} · {p.ProjectName}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by life cycle"
                  value={filters.lifeCycle}
                  onChange={(e) =>
                    setFilters((f) => ({ ...f, lifeCycle: e.target.value as ProjectLifeCycle | '' }))
                  }
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Life Cycles</option>
                  {PROJECT_LIFECYCLE_OPTIONS.map((lc) => (
                    <option key={lc} value={lc}>{lc}</option>
                  ))}
                </select>

                <select
                  aria-label="Filter by component type"
                  value={filters.componentType}
                  onChange={(e) => setFilters((f) => ({ ...f, componentType: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Components</option>
                  {componentTypes.map((ct) => (
                    <option key={ct} value={ct}>{ct}</option>
                  ))}
                </select>

                <select
                  aria-label="Filter by device family"
                  value={filters.deviceFamily}
                  onChange={(e) => setFilters((f) => ({ ...f, deviceFamily: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Families</option>
                  {filterOptions.families.map((fam) => (
                    <option key={fam} value={fam}>{fam}</option>
                  ))}
                </select>

                <select
                  aria-label="Filter by vendor"
                  value={filters.vendorId}
                  onChange={(e) => setFilters((f) => ({ ...f, vendorId: e.target.value }))}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
                >
                  <option value="">All Vendors</option>
                  {context.vendors.map((v) => (
                    <option key={v.VendorID} value={v.VendorID}>
                      {v.VendorName}{v.IsRambus ? ' (Rambus)' : ''}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  aria-label="Filter by part number"
                  value={filters.partNumber}
                  onChange={(e) => setFilters((f) => ({ ...f, partNumber: e.target.value }))}
                  placeholder="Part number..."
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 placeholder:text-slate-400"
                />
              </div>
            )}
          </div>

          {/* Interactive Quarterly Revenue Chart (Recharts Stacked Bar) */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Quarterly Rambus Funnel Revenue ($M)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Click any bar segment to inspect exact TAM, SOM, M/S, and ASP calculations.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span>Stack By:</span>
                <select
                  aria-label="Chart stack dimension"
                  value={chartGroupBy}
                  onChange={(e) => setChartGroupBy(e.target.value as ChartGroupDimension)}
                  className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                >
                  {CHART_GROUP_DIMENSIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {chartModel.series.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-xs text-slate-400">
                No Rambus revenue values match the selected filters and quarter range.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartModel.data}
                    margin={{ top: 6, right: 12, left: 0, bottom: 2 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="quarter"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={{ stroke: '#cbd5e1' }}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `$${v}M`}
                    />
                    <Tooltip
                      formatter={(value) => {
                        const num = typeof value === 'number' ? value : Number(value);
                        return Number.isFinite(num) ? `$${num.toFixed(2)}M` : '—';
                      }}
                      contentStyle={{
                        fontSize: '12px',
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                    {chartModel.series.map((s) => (
                      <Bar
                        key={s.key}
                        dataKey={s.key}
                        name={s.label}
                        stackId="rev"
                        fill={s.color}
                        style={{ cursor: 'pointer' }}
                        onClick={(entry) => {
                          const clickedQ = String((entry as unknown as { quarter?: string })?.quarter ?? '');
                          if (!clickedQ) return;
                          const matching = detailRows.filter((r) => {
                            if (chartGroupBy === 'Component Type') return (r.componentType || 'Unspecified') === s.label;
                            if (chartGroupBy === 'Device Family') return (r.deviceFamily || 'Unspecified') === s.label;
                            if (chartGroupBy === 'Part Number') return (r.partNumber || 'Unspecified') === s.label;
                            return (r.dramProcessNodeLabel || 'Unspecified') === s.label;
                          });
                          setDrillDown({
                            title: `${chartGroupBy}: ${s.label}`,
                            subtitle: 'Quarterly chart segment calculation breakdown',
                            quarters: [clickedQ],
                            rows: matching,
                          });
                        }}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Detailed Hierarchical Quarterly Data Grid */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  Quarterly Detail Grid
                </span>
                <span className="text-[11px] text-slate-400">·</span>
                <div className="flex items-center gap-0.5 rounded-md bg-slate-100 p-0.5">
                  {(
                    [
                      ['revenue', 'Revenue ($M)'],
                      ['tam-som', 'SOM / TAM (Mu)'],
                      ['ms', 'Wtd M/S (%)'],
                      ['asp', 'Wtd ASP ($)'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setGridMetric(key)}
                      className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        gridMetric === key
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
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
                <button
                  type="button"
                  onClick={() => {
                    const headers = [
                      `${groupBy}${thenBy && thenBy !== groupBy ? ` / ${thenBy}` : ''}`,
                      ...yearColumns.flatMap((yg) => [...yg.quarters, `FY${String(yg.year).slice(-2)}`]),
                      'Range Total',
                    ];
                    const rows: Array<Array<string | number>> = [];
                    for (const grp of groupedData) {
                      rows.push([
                        grp.label,
                        ...yearColumns.flatMap((yg) => [
                          ...yg.quarters.map((q) => renderGridCellValue(grp.byQuarter[q], gridMetric)),
                          renderGridCellValue(grp.byYear[yg.year], gridMetric),
                        ]),
                        renderGridCellValue(grp.total, gridMetric),
                      ]);
                      if (expandedKeys.has(grp.key)) {
                        for (const sg of grp.subGroups) {
                          rows.push([
                            `  ${sg.label}`,
                            ...yearColumns.flatMap((yg) => [
                              ...yg.quarters.map((q) => renderGridCellValue(sg.byQuarter[q], gridMetric)),
                              renderGridCellValue(sg.byYear[yg.year], gridMetric),
                            ]),
                            renderGridCellValue(sg.total, gridMetric),
                          ]);
                        }
                      }
                    }
                    rows.push([
                      gridMetric === 'revenue'
                        ? 'Total Rambus Revenue'
                        : gridMetric === 'tam-som'
                          ? 'Total SOM / TAM (Deduplicated)'
                          : gridMetric === 'ms'
                            ? 'Total Weighted M/S'
                            : 'Total Weighted ASP',
                      ...yearColumns.flatMap((yg) => [
                        ...yg.quarters.map((q) => renderGridCellValue(grandTotal.byQuarter[q], gridMetric)),
                        renderGridCellValue(grandTotal.byYear[yg.year], gridMetric),
                      ]),
                      renderGridCellValue(grandTotal.total, gridMetric),
                    ]);
                    exportCurrentViewToXlsx({
                      fileLabel: `Quarterly_Outlook_${gridMetric}`,
                      sheetName: 'Quarterly_Outlook',
                      metadataRows: [
                        ['Snapshot', `${activeSnap?.SnapshotName ?? 'Current'}${isClosed ? ' (Closed Read-only)' : ' (Current)'}`],
                        ['Metric', gridMetric],
                        ['Quarter Range', `${quarters[0]} – ${quarters[quarters.length - 1]}`],
                        ['Group By', `${groupBy}${thenBy ? ` / ${thenBy}` : ''}`],
                        ['Active Filters', String(activeFilterCount)],
                      ],
                      headers,
                      rows,
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3 w-3 text-slate-500" />
                  <span>Export Current View</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto grid-scroll">
              <table className="w-full border-collapse text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                  <tr>
                    <th className="sticky left-0 z-10 min-w-[260px] border-r border-slate-200 bg-slate-50 px-3 py-2 text-left">
                      {groupBy}
                      {thenBy && thenBy !== groupBy ? ` / ${thenBy}` : ''}
                    </th>
                    {yearColumns.map((yg) => (
                      <th
                        key={`yr-wrap-${yg.year}`}
                        colSpan={yg.quarters.length + 1}
                        className="border-r border-slate-200 bg-slate-50 px-2 py-1 text-center font-mono text-[10px] font-semibold text-slate-500"
                      >
                        {yg.year}
                      </th>
                    ))}
                    <th className="bg-slate-100 px-3 py-2 text-right font-semibold text-slate-700 whitespace-nowrap">
                      Range Total
                    </th>
                  </tr>
                  <tr className="border-t border-slate-200">
                    <th className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-3 py-1 text-left text-[10px] font-normal text-slate-400">
                      Click any cell for formula drill-down
                    </th>
                    {yearColumns.flatMap((yg) => [
                      ...yg.quarters.map((q) => (
                        <th
                          key={q}
                          className="min-w-[82px] px-2 py-1.5 text-right font-mono text-[10px] font-medium text-slate-600 whitespace-nowrap"
                        >
                          {q.slice(5)}
                        </th>
                      )),
                      <th
                        key={`sub-${yg.year}`}
                        className="min-w-[88px] border-l border-r border-slate-200 bg-slate-100/80 px-2 py-1.5 text-right font-mono text-[10px] font-semibold text-slate-700 whitespace-nowrap"
                      >
                        FY{String(yg.year).slice(-2)}
                      </th>,
                    ])}
                    <th className="min-w-[96px] bg-slate-100 px-3 py-1.5 text-right font-mono text-[10px] font-semibold text-slate-800 whitespace-nowrap">
                      Total
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {groupedData.length === 0 ? (
                    <tr>
                      <td
                        colSpan={2 + quarters.length + yearColumns.length}
                        className="px-4 py-8 text-center text-xs text-slate-500"
                      >
                        No matching BOM rows for the current filters.
                      </td>
                    </tr>
                  ) : (
                    groupedData.map((grp) => {
                      const isExpanded = expandedKeys.has(grp.key);
                      const hasChildren = grp.subGroups.length > 0;
                      return (
                        <Fragment key={grp.key}>
                          <tr className="bg-white hover:bg-slate-50/80">
                        <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2 font-medium text-slate-900">
                          <button
                            type="button"
                            onClick={() => toggleExpand(grp.key)}
                            className="flex w-full items-center gap-1.5 text-left"
                          >
                            {hasChildren ? (
                              isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              )
                            ) : (
                              <span className="w-3.5 shrink-0" />
                            )}
                            <span className="truncate">{grp.label}</span>
                            <span className="ml-auto font-mono text-[10px] font-normal text-slate-400 shrink-0">
                              {grp.rows.length}
                            </span>
                          </button>
                        </td>
                        {yearColumns.flatMap((yg) => [
                          ...yg.quarters.map((q) => (
                            <td key={`${grp.key}-${q}`} className="p-0 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setDrillDown({
                                    title: `${groupBy}: ${grp.label}`,
                                    subtitle: `${grp.rows.length} BOM line(s)`,
                                    quarters: [q],
                                    rows: grp.rows,
                                  })
                                }
                                className="w-full px-2 py-2 text-right font-mono text-[11px] tabular-nums text-slate-800 hover:bg-blue-50/70 whitespace-nowrap"
                              >
                                {renderGridCellValue(grp.byQuarter[q], gridMetric)}
                              </button>
                            </td>
                          )),
                          <td
                            key={`${grp.key}-fy-${yg.year}`}
                            className="border-l border-r border-slate-200 bg-slate-50/80 p-0 text-right"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setDrillDown({
                                  title: `${groupBy}: ${grp.label} (${yg.year})`,
                                  subtitle: `Annual rollup · ${grp.rows.length} BOM line(s)`,
                                  quarters: yg.quarters,
                                  rows: grp.rows,
                                })
                              }
                              className="w-full px-2 py-2 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-900 hover:bg-blue-50/70 whitespace-nowrap"
                            >
                              {renderGridCellValue(grp.byYear[yg.year], gridMetric)}
                            </button>
                          </td>,
                        ])}
                        <td className="bg-slate-100/60 p-0 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setDrillDown({
                                title: `${groupBy}: ${grp.label} (Range Total)`,
                                subtitle: `${quarters[0]} – ${quarters[quarters.length - 1]}`,
                                quarters,
                                rows: grp.rows,
                              })
                            }
                            className="w-full px-3 py-2 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-900 hover:bg-blue-50/70 whitespace-nowrap"
                          >
                            {renderGridCellValue(grp.total, gridMetric)}
                          </button>
                        </td>
                      </tr>
                      {isExpanded
                        ? grp.subGroups.map((sg) => (
                            <tr key={sg.key} className="bg-slate-50/40 hover:bg-slate-50">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/95 pl-8 pr-3 py-1.5 text-slate-700">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-[11px]">{sg.label}</span>
                                  <span className="ml-auto font-mono text-[10px] text-slate-400 shrink-0">
                                    {sg.rows.length}
                                  </span>
                                </div>
                              </td>
                              {yearColumns.flatMap((yg) => [
                                ...yg.quarters.map((q) => (
                                  <td key={`${sg.key}-${q}`} className="p-0 text-right">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDrillDown({
                                          title: `${grp.label} › ${sg.label}`,
                                          subtitle: `${thenBy} detail`,
                                          quarters: [q],
                                          rows: sg.rows,
                                        })
                                      }
                                      className="w-full px-2 py-1.5 text-right font-mono text-[11px] tabular-nums text-slate-600 hover:bg-blue-50/70 whitespace-nowrap"
                                    >
                                      {renderGridCellValue(sg.byQuarter[q], gridMetric)}
                                    </button>
                                  </td>
                                )),
                                <td
                                  key={`${sg.key}-fy-${yg.year}`}
                                  className="border-l border-r border-slate-200 bg-slate-100/50 p-0 text-right"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDrillDown({
                                        title: `${grp.label} › ${sg.label} (${yg.year})`,
                                        subtitle: `${thenBy} annual rollup`,
                                        quarters: yg.quarters,
                                        rows: sg.rows,
                                      })
                                    }
                                    className="w-full px-2 py-1.5 text-right font-mono text-[11px] font-medium tabular-nums text-slate-700 hover:bg-blue-50/70 whitespace-nowrap"
                                  >
                                    {renderGridCellValue(sg.byYear[yg.year], gridMetric)}
                                  </button>
                                </td>,
                              ])}
                              <td className="bg-slate-100/70 p-0 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDrillDown({
                                      title: `${grp.label} › ${sg.label} (Range Total)`,
                                      subtitle: `${quarters[0]} – ${quarters[quarters.length - 1]}`,
                                      quarters,
                                      rows: sg.rows,
                                    })
                                  }
                                  className="w-full px-3 py-1.5 text-right font-mono text-[11px] font-medium tabular-nums text-slate-700 hover:bg-blue-50/70 whitespace-nowrap"
                                >
                                  {renderGridCellValue(sg.total, gridMetric)}
                                </button>
                              </td>
                            </tr>
                          ))
                        : null}
                        </Fragment>
                      );
                    })
                  )}

                  {/* Grand Total Footer Row */}
                  {groupedData.length > 0 && (
                    <tr className="border-t-2 border-slate-300 bg-slate-100/80 font-semibold text-slate-900">
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-3 py-2">
                        {gridMetric === 'revenue'
                          ? 'Total Rambus Revenue'
                          : gridMetric === 'tam-som'
                            ? 'Total SOM / TAM (Deduplicated)'
                            : gridMetric === 'ms'
                              ? 'Total Weighted M/S'
                              : 'Total Weighted ASP'}
                      </td>
                      {yearColumns.flatMap((yg) => [
                        ...yg.quarters.map((q) => (
                          <td
                            key={`tot-${q}`}
                            className="px-2 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap"
                          >
                            {renderGridCellValue(grandTotal.byQuarter[q], gridMetric)}
                          </td>
                        )),
                        <td
                          key={`tot-fy-${yg.year}`}
                          className="border-l border-r border-slate-300 bg-slate-200/70 px-2 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap"
                        >
                          {renderGridCellValue(grandTotal.byYear[yg.year], gridMetric)}
                        </td>,
                      ])}
                      <td className="bg-slate-200 px-3 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                        {renderGridCellValue(grandTotal.total, gridMetric)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {completenessIssues.some((i) => i.severity === 'Error') && (
              <div className="flex items-center justify-between gap-2 border-t border-amber-200 bg-amber-50/70 px-3.5 py-2 text-[11px] text-amber-900">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>
                    {completenessIssues.filter((i) => i.severity === 'Error').length} completeness
                    error(s) detected in this quarter range (missing inputs or conflicts).
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('completeness')}
                  className="font-medium underline hover:text-amber-950 whitespace-nowrap"
                >
                  Open Data Completeness
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <CalculationDrillDownModal
        selection={drillDown}
        onClose={() => setDrillDown(null)}
      />
    </div>
  );
}
