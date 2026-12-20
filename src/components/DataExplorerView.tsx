import { useMemo, useState } from 'react';
import { Database, Download, Search } from 'lucide-react';
import type { DatabaseSnapshot } from '../db/types';
import {
  formatDramProcessNodeDisplay,
  formatKstDate,
} from '../utils/businessRules';
import {
  buildExplorerProjectDevices,
  fmtPp6,
  fmtPpDollarEquiv,
  roundPp6,
} from '../engine/actuals';
import { exportCurrentViewToXlsx } from '../utils/excelIo';

export type ExplorerDatasetKey =
  | 'projects'
  | 'project-devices'
  | 'vendors'
  | 'parts'
  | 'run-rate'
  | 'market-share'
  | 'asp'
  | 'actual-sales'
  | 'price-protection'
  | 'status-history';

const DATASET_TABS: Array<{ key: ExplorerDatasetKey; label: string }> = [
  { key: 'projects', label: 'Projects' },
  { key: 'project-devices', label: 'Project Devices' },
  { key: 'vendors', label: 'Vendors' },
  { key: 'parts', label: 'Parts' },
  { key: 'run-rate', label: 'Run Rate' },
  { key: 'market-share', label: 'Market Share' },
  { key: 'asp', label: 'ASP' },
  { key: 'actual-sales', label: 'Actual Sales' },
  { key: 'price-protection', label: 'Price Protection' },
  { key: 'status-history', label: 'Status History' },
];

interface DataExplorerViewProps {
  snapshot: DatabaseSnapshot;
  activeSnapshotId: string;
}

interface ExplorerTable {
  headers: string[];
  rows: Array<Array<string | number>>;
  numericCols?: Set<number>;
}

export function DataExplorerView({ snapshot, activeSnapshotId }: DataExplorerViewProps) {
  const [dataset, setDataset] = useState<ExplorerDatasetKey>('projects');
  const [search, setSearch] = useState('');
  const [snapshotFilter, setSnapshotFilter] = useState<string>('');
  const [eligibilityFilter, setEligibilityFilter] = useState<'all' | 'eligible' | 'ineligible'>('all');

  const partById = useMemo(
    () => new Map(snapshot.parts.map((p) => [p.PartID, p])),
    [snapshot.parts],
  );
  const vendorById = useMemo(
    () => new Map(snapshot.vendors.map((v) => [v.VendorID, v])),
    [snapshot.vendors],
  );
  const projectById = useMemo(
    () => new Map(snapshot.projects.map((p) => [p.ProjectID, p])),
    [snapshot.projects],
  );
  const bomById = useMemo(
    () => new Map(snapshot.projectBom.map((b) => [b.BOMID, b])),
    [snapshot.projectBom],
  );
  const snapById = useMemo(
    () => new Map(snapshot.snapshots.map((s) => [s.SnapshotID, s])),
    [snapshot.snapshots],
  );

  const checkQuarter = useMemo(() => {
    const cur = snapshot.snapshots.find((s) => s.SnapshotStatus === 'Current');
    if (cur && /^\d{4}-\d{2}$/.test(cur.SnapshotMonth)) {
      const y = cur.SnapshotMonth.slice(0, 4);
      const m = Number(cur.SnapshotMonth.slice(5, 7));
      return `${y}-Q${Math.ceil(m / 3)}`;
    }
    return '2026-Q4';
  }, [snapshot.snapshots]);

  const rawTable: ExplorerTable = useMemo(() => {
    if (dataset === 'projects') {
      return {
        headers: [
          'ProjectID',
          'ProjectName',
          'DRAM Node',
          'ModuleType',
          'Platform',
          'MP Start (Cur)',
          'EOL (Cur)',
          'LifeCycle',
          'Eff. Quarter',
          'Updated (KST)',
        ],
        rows: snapshot.projects.map((p) => [
          p.ProjectID,
          p.ProjectName,
          formatDramProcessNodeDisplay(p.DRAMProcessNode) || '—',
          p.ModuleType,
          p.Platform || '—',
          p.CurrentMPStart || '—',
          p.CurrentEOL || '—',
          p.LifeCycle,
          p.LifeCycleEffectiveQuarter || '—',
          formatKstDate(p.UpdatedAt),
        ]),
      };
    }

    if (dataset === 'project-devices') {
      const all = buildExplorerProjectDevices(snapshot, activeSnapshotId, checkQuarter);
      const filtered = all.filter((r) => {
        if (eligibilityFilter === 'eligible') return r.EligibleNow;
        if (eligibilityFilter === 'ineligible') return !r.EligibleNow;
        return true;
      });
      return {
        headers: [
          'BOMID',
          'ProjectName',
          'PartNumber',
          'Vendor',
          'Rambus',
          'Component',
          'DeviceFamily',
          'DemandGrp',
          'Qty/Mod',
          'DesignStatus',
          'Eff. Qtr',
          `Status @ ${checkQuarter}`,
        ],
        rows: filtered.map((r) => [
          r.BOMID,
          r.ProjectName,
          r.PartNumber,
          r.VendorName,
          r.IsRambus ? 'Yes' : 'No',
          r.ComponentType,
          r.DeviceFamily || '—',
          r.ComponentDemandGroup,
          r.QtyPerModule,
          r.DesignStatus,
          r.DesignStatusEffectiveQuarter || '—',
          r.EligibleNow ? 'Eligible' : `Non-eligible (${r.EligibilityReason})`,
        ]),
        numericCols: new Set([8]),
      };
    }

    if (dataset === 'vendors') {
      return {
        headers: ['VendorID', 'VendorName', 'IsRambus', 'Comment', 'Updated (KST)', 'Version'],
        rows: snapshot.vendors.map((v) => [
          v.VendorID,
          v.VendorName,
          v.IsRambus ? 'Yes' : 'No',
          v.VendorComment || '—',
          formatKstDate(v.UpdatedAt),
          v.RecordVersion,
        ]),
        numericCols: new Set([5]),
      };
    }

    if (dataset === 'parts') {
      return {
        headers: ['PartID', 'Vendor', 'Rambus', 'PartNumber', 'ComponentType', 'DeviceFamily', 'Comment', 'Updated (KST)'],
        rows: snapshot.parts.map((pt) => {
          const v = vendorById.get(pt.VendorID);
          return [
            pt.PartID,
            v?.VendorName ?? pt.VendorID,
            v?.IsRambus ? 'Yes' : 'No',
            pt.PartNumber,
            pt.ComponentType,
            pt.DeviceFamily || '—',
            pt.PartComment || '—',
            formatKstDate(pt.UpdatedAt),
          ];
        }),
      };
    }

    if (dataset === 'run-rate') {
      const items = snapshot.runRates.filter(
        (r) => !snapshotFilter || r.SnapshotID === snapshotFilter,
      );
      return {
        headers: ['RunRateID', 'Snapshot', 'ProjectName', 'Period', 'RunRate (Mu)', 'Source', 'Comment', 'Updated (KST)'],
        rows: items.map((r) => [
          r.RunRateID,
          snapById.get(r.SnapshotID)?.SnapshotName ?? r.SnapshotID,
          projectById.get(r.ProjectID)?.ProjectName ?? r.ProjectID,
          r.ProductionPeriod,
          r.RunRateMu === null ? '—' : r.RunRateMu,
          r.Source || '—',
          r.Comment || '—',
          formatKstDate(r.UpdatedAt),
        ]),
        numericCols: new Set([4]),
      };
    }

    if (dataset === 'market-share') {
      const items = snapshot.marketShares.filter(
        (m) => !snapshotFilter || m.SnapshotID === snapshotFilter,
      );
      return {
        headers: ['MarketShareID', 'Snapshot', 'ProjectName', 'PartNumber', 'Period', 'M/S (%)', 'Decimal', 'Comment'],
        rows: items.map((m) => {
          const bom = bomById.get(m.BOMID);
          const prj = bom ? projectById.get(bom.ProjectID) : undefined;
          const pt = bom ? partById.get(bom.PartID) : undefined;
          return [
            m.MarketShareID,
            snapById.get(m.SnapshotID)?.SnapshotName ?? m.SnapshotID,
            prj?.ProjectName ?? m.BOMID,
            pt?.PartNumber ?? '—',
            m.ProductionPeriod,
            m.MarketShare === null ? '—' : `${(m.MarketShare * 100).toFixed(1)}%`,
            m.MarketShare === null ? '—' : m.MarketShare.toFixed(4),
            m.Comment || '—',
          ];
        }),
        numericCols: new Set([5, 6]),
      };
    }

    if (dataset === 'asp') {
      const items = snapshot.asps.filter(
        (a) => !snapshotFilter || a.SnapshotID === snapshotFilter,
      );
      return {
        headers: ['ASPID', 'Snapshot', 'PartNumber', 'Vendor', 'Period', 'ASP (USD)', 'Comment', 'Updated (KST)'],
        rows: items.map((a) => {
          const pt = partById.get(a.PartID);
          const v = pt ? vendorById.get(pt.VendorID) : undefined;
          return [
            a.ASPID,
            snapById.get(a.SnapshotID)?.SnapshotName ?? a.SnapshotID,
            pt?.PartNumber ?? a.PartID,
            v?.VendorName ?? '—',
            a.ProductionPeriod,
            a.ASPUSD === null ? '—' : `$${a.ASPUSD.toFixed(3)}`,
            a.Comment || '—',
            formatKstDate(a.UpdatedAt),
          ];
        }),
        numericCols: new Set([5]),
      };
    }

    if (dataset === 'actual-sales') {
      return {
        headers: [
          'ActualSalesID',
          'PartNumber',
          'Component',
          'Rambus',
          'Period',
          'Direct (Mu)',
          'Disti (Mu)',
          'Base ASP ($)',
          'Disti Margin',
          'Comment',
        ],
        rows: (snapshot.actualSales ?? []).map((a) => {
          const pt = partById.get(a.PartID);
          const v = pt ? vendorById.get(pt.VendorID) : undefined;
          return [
            a.ActualSalesID,
            pt?.PartNumber ?? a.PartID,
            pt?.ComponentType ?? '—',
            v?.IsRambus ? 'Yes' : 'No',
            a.ProductionPeriod,
            a.DirectUnitsMu === null ? '—' : a.DirectUnitsMu,
            a.DistiUnitsMu === null ? '—' : a.DistiUnitsMu,
            a.BaseASPUSD === null ? '—' : `$${a.BaseASPUSD.toFixed(3)}`,
            `${(a.DistiMargin * 100).toFixed(2)}%`,
            a.Comment || '—',
          ];
        }),
        numericCols: new Set([5, 6, 7, 8]),
      };
    }

    if (dataset === 'price-protection') {
      const sorted = [...(snapshot.priceProtection ?? [])].sort((a, b) =>
        b.ProductionPeriod.localeCompare(a.ProductionPeriod),
      );
      return {
        headers: [
          'PriceProtectionID',
          'Period',
          'PP Adjustment (6-dec $M)',
          'Dollar Equivalent',
          'Zero Flag',
          'Comment',
          'Updated (KST)',
        ],
        rows: sorted.map((pp) => {
          const exact = roundPp6(pp.PPAdjustment);
          return [
            pp.PriceProtectionID,
            pp.ProductionPeriod,
            fmtPp6(exact),
            fmtPpDollarEquiv(exact),
            exact === 0 ? 'Explicit Zero' : 'Adjustment',
            pp.Comment || '—',
            formatKstDate(pp.UpdatedAt),
          ];
        }),
        numericCols: new Set([2, 3]),
      };
    }

    // status-history
    const sortedHist = [...snapshot.statusHistory].sort(
      (a, b) => b.RecordedSequence - a.RecordedSequence,
    );
    return {
      headers: [
        'Seq',
        'HistoryID',
        'EntityType',
        'EntityID',
        'RecordType',
        'Prev Status',
        'New Status',
        'Eff. Qtr',
        'Recorded (KST)',
      ],
      rows: sortedHist.map((h) => [
        h.RecordedSequence,
        h.HistoryID,
        h.EntityType,
        h.EntityID,
        h.RecordType,
        h.PreviousStatus || '—',
        h.NewStatus,
        h.EffectiveQuarter || '—',
        formatKstDate(h.RecordedAt),
      ]),
      numericCols: new Set([0]),
    };
  }, [
    dataset,
    snapshot,
    activeSnapshotId,
    checkQuarter,
    snapshotFilter,
    eligibilityFilter,
    partById,
    vendorById,
    projectById,
    bomById,
    snapById,
  ]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rawTable.rows;
    return rawTable.rows.filter((row) =>
      row.some((cell) => String(cell).toLowerCase().includes(q)),
    );
  }, [rawTable.rows, search]);

  const handleExportCurrentView = () => {
    const tabLabel = DATASET_TABS.find((t) => t.key === dataset)?.label ?? dataset;
    exportCurrentViewToXlsx({
      fileLabel: `Explorer_${tabLabel}`,
      sheetName: tabLabel,
      metadataRows: [
        ['Explorer Dataset', tabLabel],
        ['Search Filter', search || 'None'],
        ['Row Count', String(filteredRows.length)],
      ],
      headers: rawTable.headers,
      rows: filteredRows,
    });
  };

  const showSnapshotFilter =
    dataset === 'run-rate' || dataset === 'market-share' || dataset === 'asp';

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">Data Explorer</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Read-only searchable inspector across all standardized records, including non-eligible Project Devices and exact 6-decimal Price Protection entries.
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

      {/* Dataset tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-0">
        {DATASET_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setDataset(tab.key);
              setSearch('');
            }}
            className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              dataset === tab.key
                ? 'border-blue-700 text-blue-800'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${DATASET_TABS.find((t) => t.key === dataset)?.label ?? 'records'}...`}
              aria-label="Search data explorer"
              className="w-64 rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          {showSnapshotFilter && (
            <select
              aria-label="Filter by snapshot"
              value={snapshotFilter}
              onChange={(e) => setSnapshotFilter(e.target.value)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="">All Snapshots</option>
              {snapshot.snapshots.map((s) => (
                <option key={s.SnapshotID} value={s.SnapshotID}>
                  {s.SnapshotName} ({s.SnapshotStatus})
                </option>
              ))}
            </select>
          )}

          {dataset === 'project-devices' && (
            <select
              aria-label="Filter project devices by eligibility"
              value={eligibilityFilter}
              onChange={(e) =>
                setEligibilityFilter(e.target.value as 'all' | 'eligible' | 'ineligible')
              }
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Devices (incl. Non-eligible)</option>
              <option value="eligible">Eligible @ {checkQuarter}</option>
              <option value="ineligible">Non-eligible @ {checkQuarter}</option>
            </select>
          )}
        </div>

        <span className="font-mono text-[11px] tabular-nums text-slate-500">
          {filteredRows.length} record{filteredRows.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {filteredRows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Database className="mx-auto h-7 w-7 text-slate-300" />
            <p className="mt-2 text-xs font-medium text-slate-700">No records found</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Adjust your search filter or load records into this table.
            </p>
          </div>
        ) : (
          <div className="max-h-[60vh] overflow-auto grid-scroll">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                <tr>
                  {rawTable.headers.map((h, i) => (
                    <th
                      key={h}
                      className={`px-2.5 py-2 whitespace-nowrap ${
                        rawTable.numericCols?.has(i) ? 'text-right' : 'text-left'
                      }`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.slice(0, 500).map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70">
                    {row.map((cell, cIdx) => {
                      const isNum = rawTable.numericCols?.has(cIdx);
                      const str = String(cell);
                      const isNonElig =
                        dataset === 'project-devices' && str.startsWith('Non-eligible');
                      return (
                        <td
                          key={cIdx}
                          className={`px-2.5 py-1.5 whitespace-nowrap ${
                            isNum
                              ? 'text-right font-mono text-[11px] tabular-nums text-slate-800'
                              : isNonElig
                                ? 'text-[11px] text-amber-800 bg-amber-50/40'
                                : cIdx === 0
                                  ? 'font-mono text-[11px] text-slate-600'
                                  : 'text-[11px] text-slate-800'
                          }`}
                        >
                          {str}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredRows.length > 500 && (
              <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                Showing first 500 of {filteredRows.length} rows. Narrow your search or export to Excel to view all rows.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
