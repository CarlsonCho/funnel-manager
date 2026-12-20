import { Fragment, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns3,
  Download,
  Filter,
  RotateCcw,
} from 'lucide-react';
import type { ActualSalesRecord, PriceProtectionRecord } from '../db/types';
import {
  EMPTY_AVF_FILTERS,
  buildActualVsFunnelModel,
  computeAvfAnnualKpis,
  fmtPp4,
  fmtPp6,
  fmtPpDollarEquiv,
  roundPp6,
  type AvfComparisonRow,
  type ComparisonCoverageCounts,
  type ComparisonMode,
  type ComparisonViewLevel,
  type VarianceMetrics,
} from '../engine/actuals';
import {
  ALL_CANONICAL_QUARTERS,
  generateQuarterRange,
  type FunnelCalculationContext,
} from '../engine/calculations';
import type { KpiDelta } from '../engine/outlook';
import { exportCurrentViewToXlsx } from '../utils/excelIo';
import { Modal } from './ui/Modal';

interface ActualVsFunnelTabProps {
  context: FunnelCalculationContext;
  snapshotLabel: string;
  isClosedSnapshot: boolean;
  actualSales: ActualSalesRecord[];
  priceProtection: PriceProtectionRecord[];
  baseYear: number;
  memoryGenerations: string[];
  moduleTypes: string[];
  componentTypes: string[];
}

const MODES: ComparisonMode[] = [
  'Part Number',
  'Component Type',
  'Overall SK hynix Account',
];

const VIEW_LEVELS: ComparisonViewLevel[] = [
  'Part Summary',
  'Annual View',
  'Quarterly View',
];

function fmtRevM(val: number | null): string {
  if (val === null) return '—';
  const sign = val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}M`;
}

function fmtSignedRevM(val: number | null): string {
  if (val === null) return 'N/A';
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}M`;
}

function fmtVarPct(val: number | null): string {
  if (val === null) return 'N/A';
  const pct = val * 100;
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

function fmtMu(val: number | null): string {
  if (val === null) return '—';
  return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtSignedMu(val: number | null): string {
  if (val === null) return 'N/A';
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtAsp(val: number | null): string {
  if (val === null) return '—';
  return `$${val.toFixed(3)}`;
}

function fmtSignedAsp(val: number | null): string {
  if (val === null) return 'N/A';
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toFixed(3)}`;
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
    <span className={`font-mono text-xs font-semibold tabular-nums ${colorClass}`} title={delta.tooltip}>
      {delta.display}
    </span>
  );
}

function formatCoverageShort(c: ComparisonCoverageCounts): string {
  if (c.total === 0) return '—';
  if (c.total === 1) {
    if (c.matched === 1) return 'Matched';
    if (c.funnelOnly === 1) return 'Funnel Only';
    if (c.actualOnly === 1) return 'Actual Only';
    return 'Incomplete';
  }
  const parts: string[] = [];
  if (c.matched > 0) parts.push(`${c.matched}M`);
  if (c.funnelOnly > 0) parts.push(`${c.funnelOnly}F`);
  if (c.actualOnly > 0) parts.push(`${c.actualOnly}A`);
  if (c.incomplete > 0) parts.push(`${c.incomplete}I`);
  return parts.join(' · ');
}

function varianceColor(val: number | null): string {
  if (val === null) return 'text-slate-400';
  if (val > 1e-6) return 'text-emerald-700';
  if (val < -1e-6) return 'text-red-700';
  return 'text-slate-700';
}

export function ActualVsFunnelTab({
  context,
  snapshotLabel,
  isClosedSnapshot,
  actualSales,
  priceProtection,
  baseYear,
  memoryGenerations,
  moduleTypes,
  componentTypes,
}: ActualVsFunnelTabProps) {
  const [mode, setMode] = useState<ComparisonMode>('Part Number');
  const [viewLevel, setViewLevel] = useState<ComparisonViewLevel>('Annual View');
  const [detailsExpanded, setDetailsExpanded] = useState(false); // Default: Revenue Only (4 cols)
  const [startQuarter, setStartQuarter] = useState('2026-Q1');
  const [endQuarter, setEndQuarter] = useState('2026-Q4');
  const [filters, setFilters] = useState(EMPTY_AVF_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [ppDrillOpen, setPpDrillOpen] = useState(false);

  const quarters = useMemo(() => {
    const list = generateQuarterRange(startQuarter, endQuarter);
    return list.length > 0 ? list : generateQuarterRange('2026-Q1', '2026-Q4');
  }, [startQuarter, endQuarter]);

  // Dynamic filter dropdown options
  const filterOptions = useMemo(() => {
    const families = new Set<string>();
    const customers = new Set<string>();
    const platforms = new Set<string>();
    for (const pt of context.parts) {
      if (pt.DeviceFamily) families.add(pt.DeviceFamily);
    }
    for (const p of context.projects) {
      if (p.Customer) customers.add(p.Customer);
      if (p.Platform) platforms.add(p.Platform);
    }
    return {
      families: Array.from(families).sort(),
      customers: Array.from(customers).sort(),
      platforms: Array.from(platforms).sort(),
    };
  }, [context.parts, context.projects]);

  const activeFilterCount = useMemo(
    () => Object.values(filters).filter(Boolean).length,
    [filters],
  );

  // 5 Annual KPI cards (full 4 quarters of Base Year & Next Year, independent of lower table range)
  const kpis = useMemo(
    () => computeAvfAnnualKpis(context, actualSales, priceProtection, baseYear),
    [context, actualSales, priceProtection, baseYear],
  );

  const model = useMemo(
    () =>
      buildActualVsFunnelModel(
        context,
        actualSales,
        priceProtection,
        quarters,
        mode,
        viewLevel,
        filters,
      ),
    [context, actualSales, priceProtection, quarters, mode, viewLevel, filters],
  );

  const toggleRow = (key: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedRows(new Set(model.rows.map((r) => r.key)));
  };

  const collapseAll = () => setExpandedRows(new Set());

  const handleExportCurrentView = () => {
    const headers = detailsExpanded
      ? [
          'Comparison Item / Period',
          'Period Range',
          'Funnel Revenue ($M)',
          'Actual Revenue ($M)',
          'Revenue Variance (Matched, $M)',
          'Revenue Variance (Matched, %)',
          'Funnel Units (Mu)',
          'Actual Units (Mu)',
          'Units Variance (Matched, Mu)',
          'Funnel ASP ($)',
          'Actual ASP ($)',
          'ASP Variance (Matched, $)',
          'Status / Coverage',
        ]
      : [
          'Comparison Item / Period',
          'Period Range',
          'Funnel Revenue ($M)',
          'Actual Revenue ($M)',
          'Revenue Variance (Matched)',
        ];

    const pushRow = (r: AvfComparisonRow, indent: string) => {
      const m = r.metrics;
      if (detailsExpanded) {
        exportRows.push([
          `${indent}${r.label}${r.subLabel ? ` (${r.subLabel})` : ''}`,
          r.periodLabel,
          m.funnelRevenueM !== null ? Number(m.funnelRevenueM.toFixed(4)) : '—',
          m.actualRevenueM !== null ? Number(m.actualRevenueM.toFixed(4)) : '—',
          m.revenueVarianceM !== null ? Number(m.revenueVarianceM.toFixed(4)) : 'N/A',
          fmtVarPct(m.revenueVariancePct),
          m.funnelUnitsMu !== null ? Number(m.funnelUnitsMu.toFixed(4)) : '—',
          m.actualUnitsMu !== null ? Number(m.actualUnitsMu.toFixed(4)) : '—',
          m.unitsVarianceMu !== null ? Number(m.unitsVarianceMu.toFixed(4)) : 'N/A',
          m.funnelAspUsd !== null ? Number(m.funnelAspUsd.toFixed(4)) : '—',
          m.actualAspUsd !== null ? Number(m.actualAspUsd.toFixed(4)) : '—',
          m.aspVarianceUsd !== null ? Number(m.aspVarianceUsd.toFixed(4)) : 'N/A',
          formatCoverageShort(m.coverage),
        ]);
      } else {
        exportRows.push([
          `${indent}${r.label}${r.subLabel ? ` (${r.subLabel})` : ''}`,
          r.periodLabel,
          m.funnelRevenueM !== null ? Number(m.funnelRevenueM.toFixed(4)) : '—',
          m.actualRevenueM !== null ? Number(m.actualRevenueM.toFixed(4)) : '—',
          `${fmtSignedRevM(m.revenueVarianceM)} (${fmtVarPct(m.revenueVariancePct)})`,
        ]);
      }
    };

    const exportRows: Array<Array<string | number | null>> = [];
    for (const r of model.rows) {
      pushRow(r, '');
      if (expandedRows.has(r.key)) {
        for (const ch of r.children) {
          pushRow(ch, '  ');
        }
      }
    }

    const at = model.accountTotal;
    if (detailsExpanded) {
      exportRows.push([
        at.label,
        model.rangeLabel,
        at.funnelRevenueM !== null ? Number(at.funnelRevenueM.toFixed(4)) : '—',
        at.accountActualRevenueM !== null ? roundPp6(at.accountActualRevenueM) : '—',
        at.matchedRevenueVarianceM !== null ? Number(at.matchedRevenueVarianceM.toFixed(4)) : 'N/A',
        fmtVarPct(at.matchedRevenueVariancePct),
        '—',
        '—',
        'N/A',
        '—',
        '—',
        'N/A',
        formatCoverageShort(at.coverage),
      ]);
    } else {
      exportRows.push([
        at.label,
        model.rangeLabel,
        at.funnelRevenueM !== null ? Number(at.funnelRevenueM.toFixed(4)) : '—',
        at.accountActualRevenueM !== null ? roundPp6(at.accountActualRevenueM) : '—',
        `${fmtSignedRevM(at.matchedRevenueVarianceM)} (${fmtVarPct(at.matchedRevenueVariancePct)})`,
      ]);
    }

    exportCurrentViewToXlsx({
      fileLabel: `Actual_vs_Funnel_${mode}`,
      sheetName: 'Actual_vs_Funnel',
      metadataRows: [
        ['Snapshot', `${snapshotLabel}${isClosedSnapshot ? ' (Closed Read-only)' : ' (Current)'}`],
        ['Comparison Mode', mode],
        ['View Level', viewLevel],
        ['Quarter Range', `${quarters[0]} – ${quarters[quarters.length - 1]}`],
        ['Columns Mode', detailsExpanded ? 'Expanded Details' : 'Revenue Only (4 columns)'],
        ['Price Protection Scope', at.isUnfilteredAccountTotal ? `Included in Account Total (${fmtPp6(at.priceProtectionM)})` : 'Excluded (product filter active)'],
        ['Variance Basis', 'Strictly MATCHED PartID + Quarter records only'],
      ],
      headers,
      rows: exportRows,
    });
  };

  const renderMetricCells = (m: VarianceMetrics, emphasis: 'parent' | 'child') => {
    const revWeight = emphasis === 'parent' ? 'font-semibold text-slate-900' : 'text-slate-700';
    return (
      <>
        <td className={`px-3 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${revWeight}`}>
          {fmtRevM(m.funnelRevenueM)}
        </td>
        <td className={`px-3 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${revWeight}`}>
          {fmtRevM(m.actualRevenueM)}
        </td>
        <td
          className={`px-3 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${varianceColor(m.revenueVarianceM)}`}
          title={
            m.coverage.matched > 0
              ? `Matched-only variance across ${m.coverage.matched} matched record(s)`
              : 'No matched records for variance calculation'
          }
        >
          <span>{fmtSignedRevM(m.revenueVarianceM)}</span>
          {m.revenueVarianceM !== null && (
            <span className="ml-1.5 text-[10px] opacity-80">
              ({fmtVarPct(m.revenueVariancePct)})
            </span>
          )}
        </td>

        {detailsExpanded && (
          <>
            <td className="border-l border-slate-100 px-2.5 py-2 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
              {fmtMu(m.funnelUnitsMu)}
            </td>
            <td className="px-2.5 py-2 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
              {fmtMu(m.actualUnitsMu)}
            </td>
            <td className={`px-2.5 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${varianceColor(m.unitsVarianceMu)}`}>
              {fmtSignedMu(m.unitsVarianceMu)}
            </td>
            <td className="border-l border-slate-100 px-2.5 py-2 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
              {fmtAsp(m.funnelAspUsd)}
            </td>
            <td className="px-2.5 py-2 text-right font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
              {fmtAsp(m.actualAspUsd)}
            </td>
            <td className={`px-2.5 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${varianceColor(m.aspVarianceUsd)}`}>
              {fmtSignedAsp(m.aspVarianceUsd)}
            </td>
            <td
              className="border-l border-slate-100 px-3 py-2 text-right font-mono text-[10px] tabular-nums text-slate-600 whitespace-nowrap"
              title={`Matched: ${m.coverage.matched}, Funnel Only: ${m.coverage.funnelOnly}, Actual Only: ${m.coverage.actualOnly}, Incomplete: ${m.coverage.incomplete}`}
            >
              {formatCoverageShort(m.coverage)}
            </td>
          </>
        )}
      </>
    );
  };

  return (
    <div className="space-y-4">
      {/* 5 Compact Annual KPI Cards in ONE Horizontal Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {/* 1. Funnel Revenue ($M) — YoY % when valid */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-3" data-testid="avf-kpi-funnel">
          <p className="text-[11px] font-medium text-slate-500">Funnel Revenue ($M)</p>
          <div className="mt-2 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-[10px] text-slate-400">{kpis.baseYear}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {fmtRevM(kpis.funnelRevenue.base)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-[10px] text-slate-400">{kpis.nextYear}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {fmtRevM(kpis.funnelRevenue.next)}
              </span>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
            <span className="text-[10px] text-slate-400">YoY Growth</span>
            {renderDelta(kpis.funnelRevenue.yoy)}
          </div>
        </div>

        {/* 2. Actual Part Revenue ($M) — YoY % when comparable */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-3" data-testid="avf-kpi-actual">
          <p className="text-[11px] font-medium text-slate-500">Actual Part Revenue ($M)</p>
          <div className="mt-2 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-[10px] text-slate-400">{kpis.baseYear}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {fmtRevM(kpis.actualPartRevenue.base)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-[10px] text-slate-400">{kpis.nextYear}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {fmtRevM(kpis.actualPartRevenue.next)}
              </span>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
            <span className="text-[10px] text-slate-400">YoY Growth</span>
            {renderDelta(kpis.actualPartRevenue.yoy)}
          </div>
        </div>

        {/* 3. Price Protection ($M) — NO YoY */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-3" data-testid="avf-kpi-pp">
          <p className="text-[11px] font-medium text-slate-500">Price Protection ($M)</p>
          <div className="mt-2 space-y-1">
            <div className="flex items-baseline justify-between gap-2" title={fmtPp6(kpis.priceProtection.base)}>
              <span className="font-mono text-[10px] text-slate-400">{kpis.baseYear}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {fmtPp4(kpis.priceProtection.base)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2" title={fmtPp6(kpis.priceProtection.next)}>
              <span className="font-mono text-[10px] text-slate-400">{kpis.nextYear}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {fmtPp4(kpis.priceProtection.next)}
              </span>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
            <span className="text-[10px] text-slate-400">Account-level only</span>
            <button
              type="button"
              onClick={() => setPpDrillOpen(true)}
              className="text-[10px] font-medium text-blue-700 hover:underline"
            >
              6-dec detail
            </button>
          </div>
        </div>

        {/* 4. Revenue Variance (Matched) — NO YoY */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-3" data-testid="avf-kpi-variance">
          <p className="text-[11px] font-medium text-slate-500">Revenue Variance (Matched)</p>
          <div className="mt-2 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-[10px] text-slate-400">{kpis.baseYear}</span>
              <span className={`font-mono text-sm font-semibold tabular-nums ${varianceColor(kpis.matchedRevenueVariance.base)}`}>
                {fmtSignedRevM(kpis.matchedRevenueVariance.base)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-[10px] text-slate-400">{kpis.nextYear}</span>
              <span className={`font-mono text-sm font-semibold tabular-nums ${varianceColor(kpis.matchedRevenueVariance.next)}`}>
                {fmtSignedRevM(kpis.matchedRevenueVariance.next)}
              </span>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
            <span className="text-[10px] text-slate-400">{kpis.baseYear} vs Funnel</span>
            <span className={`font-mono text-xs font-semibold tabular-nums ${varianceColor(kpis.matchedRevenueVariance.basePct)}`}>
              {fmtVarPct(kpis.matchedRevenueVariance.basePct)}
            </span>
          </div>
        </div>

        {/* 5. Comparison Coverage — NO YoY */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-3" data-testid="avf-kpi-coverage">
          <p className="text-[11px] font-medium text-slate-500">Comparison Coverage</p>
          <div className="mt-2 space-y-1 font-mono text-[11px] tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400">{kpis.baseYear}</span>
              <span className="text-slate-800">
                <strong className="text-emerald-700">{kpis.coverage.base.matched}M</strong> / {kpis.coverage.base.funnelOnly}F / {kpis.coverage.base.actualOnly}A / {kpis.coverage.base.incomplete}I
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400">{kpis.nextYear}</span>
              <span className="text-slate-800">
                <strong className="text-emerald-700">{kpis.coverage.next.matched}M</strong> / {kpis.coverage.next.funnelOnly}F / {kpis.coverage.next.actualOnly}A / {kpis.coverage.next.incomplete}I
              </span>
            </div>
          </div>
          <div
            className="mt-2 border-t border-slate-100 pt-1.5 text-[10px] text-slate-400 whitespace-nowrap"
            title="M=Matched · F=Funnel Only · A=Actual Only · I=Incomplete"
          >
            M=Match · F=Fun · A=Act · I=Inc
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span>Mode:</span>
              <select
                aria-label="Comparison mode"
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value as ComparisonMode);
                  setExpandedRows(new Set());
                }}
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800"
              >
                {MODES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span>View:</span>
              <select
                aria-label="Comparison view level"
                value={viewLevel}
                onChange={(e) => {
                  setViewLevel(e.target.value as ComparisonViewLevel);
                  setExpandedRows(new Set());
                }}
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800"
              >
                {VIEW_LEVELS.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </label>

            <span className="h-4 w-px bg-slate-200" aria-hidden="true" />

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span>Range:</span>
              <select
                aria-label="Comparison start quarter"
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
                aria-label="Comparison end quarter"
                value={endQuarter}
                onChange={(e) => setEndQuarter(e.target.value)}
                className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800"
              >
                {ALL_CANONICAL_QUARTERS.map((q) => (
                  <option key={q} value={q}>{q}</option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDetailsExpanded((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                detailsExpanded
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" />
              <span>{detailsExpanded ? 'Collapse Details' : 'Expand Details'}</span>
            </button>

            <button
              type="button"
              onClick={expandAll}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              title="Expand all rows vertically"
            >
              <ChevronsUpDown className="h-3 w-3" />
              <span>Expand All</span>
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              title="Collapse all rows vertically"
            >
              <ChevronsDownUp className="h-3 w-3" />
              <span>Collapse</span>
            </button>

            <button
              type="button"
              onClick={handleExportCurrentView}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span>Export Current View</span>
            </button>
          </div>
        </div>

        {showFilters && (
          <div className="grid grid-cols-2 gap-2 border-t border-slate-100 px-3.5 py-2.5 sm:grid-cols-4 lg:grid-cols-7">
            <select
              aria-label="Filter comparison by component type"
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
              aria-label="Filter comparison by device family"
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
              aria-label="Filter comparison by customer"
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
              aria-label="Filter comparison by memory generation"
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
              aria-label="Filter comparison by module type"
              value={filters.moduleType}
              onChange={(e) => setFilters((f) => ({ ...f, moduleType: e.target.value }))}
              className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
            >
              <option value="">All Modules</option>
              {moduleTypes.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>

            <input
              type="text"
              aria-label="Filter comparison by part number"
              value={filters.partNumber}
              onChange={(e) => setFilters((f) => ({ ...f, partNumber: e.target.value }))}
              placeholder="Part number..."
              className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 placeholder:text-slate-400"
            />

            <button
              type="button"
              onClick={() => setFilters(EMPTY_AVF_FILTERS)}
              disabled={activeFilterCount === 0}
              className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>
        )}
      </div>

      {/* Comparison Table (4 columns default: Item/Period, Funnel Rev, Actual Rev, Variance) */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="max-h-[60vh] overflow-auto grid-scroll">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
              <tr>
                <th className="sticky left-0 z-30 w-[235px] min-w-[235px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-left">
                  {mode === 'Overall SK hynix Account'
                    ? 'Account Period'
                    : `${mode} / Period`}
                </th>
                <th className="min-w-[130px] px-3 py-2.5 text-right whitespace-nowrap">
                  Funnel Revenue
                </th>
                <th className="min-w-[130px] px-3 py-2.5 text-right whitespace-nowrap">
                  Actual Revenue
                </th>
                <th className="min-w-[165px] px-3 py-2.5 text-right whitespace-nowrap">
                  Revenue Variance (Matched)
                </th>

                {detailsExpanded && (
                  <>
                    <th className="min-w-[100px] border-l border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                      Funnel Units
                    </th>
                    <th className="min-w-[100px] px-2.5 py-2.5 text-right whitespace-nowrap">
                      Actual Units
                    </th>
                    <th className="min-w-[105px] px-2.5 py-2.5 text-right whitespace-nowrap">
                      Units Variance
                    </th>
                    <th className="min-w-[92px] border-l border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                      Funnel ASP
                    </th>
                    <th className="min-w-[92px] px-2.5 py-2.5 text-right whitespace-nowrap">
                      Actual ASP
                    </th>
                    <th className="min-w-[96px] px-2.5 py-2.5 text-right whitespace-nowrap">
                      ASP Variance
                    </th>
                    <th className="min-w-[125px] border-l border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                      Status / Coverage
                    </th>
                  </>
                )}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {model.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={detailsExpanded ? 11 : 4}
                    className="px-4 py-10 text-center text-xs text-slate-500"
                  >
                    No Rambus funnel or actual sales records found for {model.rangeLabel}.
                  </td>
                </tr>
              ) : (
                model.rows.map((row) => {
                  const hasChildren = row.children.length > 0;
                  const isOpen = expandedRows.has(row.key);
                  return (
                    <Fragment key={row.key}>
                      <tr className="bg-white hover:bg-slate-50/70">
                        <td className="sticky left-0 z-10 w-[235px] min-w-[235px] border-r border-slate-200 bg-white px-3 py-2">
                          <button
                            type="button"
                            onClick={() => hasChildren && toggleRow(row.key)}
                            className={`flex w-full items-center gap-1.5 text-left ${
                              hasChildren ? 'cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            {hasChildren ? (
                              isOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              )
                            ) : (
                              <span className="w-3.5 shrink-0" />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium text-slate-900">
                                {row.label}
                              </span>
                              {row.subLabel && (
                                <span className="block truncate text-[10px] text-slate-400">
                                  {row.subLabel}
                                </span>
                              )}
                            </span>
                          </button>
                        </td>
                        {renderMetricCells(row.metrics, 'parent')}
                      </tr>

                      {isOpen &&
                        row.children.map((ch) => (
                          <tr key={ch.key} className="bg-slate-50/40 hover:bg-slate-50">
                            <td className="sticky left-0 z-10 w-[235px] min-w-[235px] border-r border-slate-200 bg-slate-50/95 pl-8 pr-3 py-1.5 text-[11px] text-slate-700">
                              <span className="block truncate font-medium">{ch.label}</span>
                              {ch.subLabel && (
                                <span className="block truncate text-[10px] text-slate-400">
                                  {ch.subLabel}
                                </span>
                              )}
                            </td>
                            {renderMetricCells(ch.metrics, 'child')}
                          </tr>
                        ))}
                    </Fragment>
                  );
                })
              )}

              {/* Footer: Account Total incl. PP (unfiltered) OR Selected products excl. PP (filtered) */}
              <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
                <td className="sticky left-0 z-10 w-[235px] min-w-[235px] border-r border-slate-200 bg-slate-100 px-3 py-2.5">
                  <span className="block text-xs">{model.accountTotal.label}</span>
                  <span className="block text-[10px] font-normal text-slate-500">
                    {model.rangeLabel}
                    {model.accountTotal.isUnfilteredAccountTotal && model.accountTotal.ppRecordCount > 0
                      ? ` · PP ${fmtPp4(model.accountTotal.priceProtectionM)}`
                      : ''}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                  {fmtRevM(model.accountTotal.funnelRevenueM)}
                </td>
                <td className="p-0 text-right">
                  {model.accountTotal.isUnfilteredAccountTotal ? (
                    <button
                      type="button"
                      onClick={() => setPpDrillOpen(true)}
                      title="Click for read-only Price Protection 6-decimal drill-down"
                      className="w-full px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-blue-800 underline decoration-blue-300 underline-offset-2 hover:bg-blue-50 whitespace-nowrap"
                    >
                      {fmtRevM(model.accountTotal.accountActualRevenueM)}
                    </button>
                  ) : (
                    <span className="block px-3 py-2.5 font-mono text-[11px] tabular-nums whitespace-nowrap">
                      {fmtRevM(model.accountTotal.actualPartRevenueM)}
                    </span>
                  )}
                </td>
                <td className={`px-3 py-2.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${varianceColor(model.accountTotal.matchedRevenueVarianceM)}`}>
                  <span>{fmtSignedRevM(model.accountTotal.matchedRevenueVarianceM)}</span>
                  {model.accountTotal.matchedRevenueVarianceM !== null && (
                    <span className="ml-1.5 text-[10px] opacity-80">
                      ({fmtVarPct(model.accountTotal.matchedRevenueVariancePct)})
                    </span>
                  )}
                </td>
                {detailsExpanded && (
                  <>
                    <td className="border-l border-slate-200 px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-400">
                      —
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-400">
                      —
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-400">
                      —
                    </td>
                    <td className="border-l border-slate-200 px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-400">
                      —
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-400">
                      —
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-400">
                      —
                    </td>
                    <td className="border-l border-slate-200 px-3 py-2.5 text-right font-mono text-[10px] tabular-nums text-slate-700 whitespace-nowrap">
                      {formatCoverageShort(model.accountTotal.coverage)}
                    </td>
                  </>
                )}
              </tr>
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-100 bg-slate-50/60 px-3.5 py-2 text-[11px] text-slate-500">
          Matching uses strict <span className="font-mono text-slate-700">PartID + ProductionPeriod</span> keys. Variance columns include <span className="font-medium text-slate-700">Matched</span> records only.
          {model.isFiltered
            ? ' Product filters are active — Price Protection is excluded and never allocated to subsets.'
            : ' Price Protection is counted once per quarter at the Account Total level only.'}
        </div>
      </div>

      {/* Read-only Price Protection Reconciliation Drill-Down */}
      <Modal
        open={ppDrillOpen}
        title="Account Actual Revenue & Price Protection Breakdown"
        subtitle={`Read-only reconciliation · ${model.rangeLabel} · Exact 6-decimal precision`}
        onClose={() => setPpDrillOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-3 text-xs">
          <div className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
            <div className="flex justify-between px-3 py-2">
              <span className="text-slate-600">Sum Actual Part Revenue (excl. PP)</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {fmtRevM(model.accountTotal.actualPartRevenueM)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-2">
              <span className="text-slate-600">Applicable Price Protection (total)</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {model.accountTotal.ppRecordCount > 0
                  ? `${fmtPp6(model.accountTotal.priceProtectionM)} (${fmtPpDollarEquiv(model.accountTotal.priceProtectionM)})`
                  : 'No PP records in range'}
              </span>
            </div>
            <div className="flex justify-between bg-blue-50/60 px-3 py-2 font-semibold text-blue-950">
              <span>Account Actual Revenue (incl. PP)</span>
              <span className="font-mono tabular-nums">
                {fmtRevM(model.accountTotal.accountActualRevenueM)}
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-md border border-slate-200">
            <table className="w-full text-[11px]">
              <thead className="bg-slate-50 text-left font-medium text-slate-600">
                <tr>
                  <th className="px-3 py-1.5 whitespace-nowrap">Quarter</th>
                  <th className="px-3 py-1.5 text-right whitespace-nowrap">PP ($M, 6-dec)</th>
                  <th className="px-3 py-1.5 text-right whitespace-nowrap">USD Equivalent</th>
                  <th className="px-3 py-1.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {model.accountTotal.ppPeriods.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-slate-400">
                      No Price Protection records exist in {model.rangeLabel}.
                    </td>
                  </tr>
                ) : (
                  model.accountTotal.ppPeriods.map((pp) => (
                    <tr key={pp.period}>
                      <td className="px-3 py-1.5 font-mono text-slate-800 whitespace-nowrap">
                        {pp.period}
                        {pp.isPpOnlyQuarter && (
                          <span className="ml-1.5 text-[9px] font-sans font-medium text-amber-700">
                            PP-only
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {fmtPp6(pp.adjustmentM)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {fmtPpDollarEquiv(pp.adjustmentM)}
                      </td>
                      <td className="px-3 py-1.5 text-slate-500">
                        {pp.isExplicitZero ? 'Explicit zero · ' : ''}
                        {pp.comment || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] text-slate-500">
            To edit or clear Price Protection adjustments, open <strong className="font-medium text-slate-700">6. Actual Sales</strong> from the sidebar.
          </p>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => setPpDrillOpen(false)}
              className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Close
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
