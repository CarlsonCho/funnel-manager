import { useMemo, useState } from 'react';
import { DollarSign, Filter, Info, Lock, RotateCcw, X } from 'lucide-react';
import type { AspRecord, DatabaseSnapshot, SnapshotRecord } from '../db/types';
import {
  ALL_CANONICAL_QUARTERS,
  createCalculationEngine,
  generateQuarterRange,
} from '../engine/calculations';
import { formatKstDate } from '../utils/businessRules';
import { RambusBadge } from './ui/StatusIndicators';

interface PricingViewProps {
  snapshot: DatabaseSnapshot;
  activeSnapshot: SnapshotRecord | null;
  componentTypes: string[];
  onEnsureSnapshot: () => Promise<SnapshotRecord>;
  onUpsertAsp: (params: {
    SnapshotID: string;
    PartID: string;
    ProductionPeriod: string;
    ASPUSD: number | null;
    Comment?: string;
  }) => Promise<void>;
  onOpenCloseSnapshotModal?: () => void;
}

interface AspDraft {
  key: string;
  value: string;
}

interface AspMetaPopover {
  partId: string;
  partNumber: string;
  quarter: string;
  record: AspRecord | undefined;
  aspUsd: number | null;
  comment: string;
}

export function PricingView({
  snapshot,
  activeSnapshot,
  componentTypes,
  onEnsureSnapshot,
  onUpsertAsp,
  onOpenCloseSnapshotModal,
}: PricingViewProps) {
  const [vendorFilter, setVendorFilter] = useState('');
  const [compFilter, setCompFilter] = useState('');
  const [familyFilter, setFamilyFilter] = useState('');
  const [partSearch, setPartSearch] = useState('');
  const [rambusOnly, setRambusOnly] = useState(false);
  const [startQuarter, setStartQuarter] = useState('2026-Q1');
  const [endQuarter, setEndQuarter] = useState('2028-Q4');

  const [draft, setDraft] = useState<AspDraft | null>(null);
  const [metaPopover, setMetaPopover] = useState<AspMetaPopover | null>(null);
  const [savingMeta, setSavingMeta] = useState(false);

  const quarters = useMemo(() => {
    const list = generateQuarterRange(startQuarter, endQuarter);
    return list.length > 0 ? list : generateQuarterRange('2026-Q1', '2028-Q4');
  }, [startQuarter, endQuarter]);

  const vendorById = useMemo(
    () => new Map(snapshot.vendors.map((v) => [v.VendorID, v])),
    [snapshot.vendors],
  );

  const familyOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of snapshot.parts) if (p.DeviceFamily) set.add(p.DeviceFamily);
    return Array.from(set).sort();
  }, [snapshot.parts]);

  const filteredParts = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    return snapshot.parts
      .filter((p) => {
        const vendor = vendorById.get(p.VendorID);
        if (vendorFilter && p.VendorID !== vendorFilter) return false;
        if (compFilter && p.ComponentType !== compFilter) return false;
        if (familyFilter && p.DeviceFamily !== familyFilter) return false;
        if (rambusOnly && !vendor?.IsRambus) return false;
        if (q && !p.PartNumber.toLowerCase().includes(q) && !p.PartID.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const va = vendorById.get(a.VendorID);
        const vb = vendorById.get(b.VendorID);
        const rDiff = (va?.IsRambus ? 0 : 1) - (vb?.IsRambus ? 0 : 1);
        if (rDiff !== 0) return rDiff;
        const cDiff = a.ComponentType.localeCompare(b.ComponentType);
        if (cDiff !== 0) return cDiff;
        return a.PartNumber.localeCompare(b.PartNumber);
      });
  }, [snapshot.parts, vendorById, vendorFilter, compFilter, familyFilter, rambusOnly, partSearch]);

  const hasFilters = Boolean(vendorFilter || compFilter || familyFilter || partSearch || rambusOnly);

  const engine = useMemo(
    () =>
      createCalculationEngine({
        snapshotId: activeSnapshot?.SnapshotID ?? '__NONE__',
        projects: snapshot.projects,
        vendors: snapshot.vendors,
        parts: snapshot.parts,
        projectBom: snapshot.projectBom,
        statusHistory: snapshot.statusHistory,
        runRates: snapshot.runRates,
        marketShares: snapshot.marketShares,
        asps: snapshot.asps,
      }),
    [snapshot, activeSnapshot],
  );

  const ensureSnapId = async () => {
    if (activeSnapshot) return activeSnapshot.SnapshotID;
    const created = await onEnsureSnapshot();
    return created.SnapshotID;
  };

  const commitAspCell = async (partId: string, quarter: string, raw: string) => {
    const trimmed = raw.trim();
    const existing = engine.getAspRecord(partId, quarter);
    if (trimmed === '') {
      if ((existing?.ASPUSD ?? null) === null) return;
      const snapId = await ensureSnapId();
      await onUpsertAsp({
        SnapshotID: snapId,
        PartID: partId,
        ProductionPeriod: quarter,
        ASPUSD: null,
      });
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return;
    if (existing?.ASPUSD !== null && existing?.ASPUSD !== undefined && existing.ASPUSD === num) {
      return;
    }
    const snapId = await ensureSnapId();
    await onUpsertAsp({
      SnapshotID: snapId,
      PartID: partId,
      ProductionPeriod: quarter,
      ASPUSD: num,
    });
  };

  const handleSaveMeta = async () => {
    if (!metaPopover) return;
    setSavingMeta(true);
    try {
      const snapId = await ensureSnapId();
      await onUpsertAsp({
        SnapshotID: snapId,
        PartID: metaPopover.partId,
        ProductionPeriod: metaPopover.quarter,
        ASPUSD: metaPopover.aspUsd,
        Comment: metaPopover.comment,
      });
      setMetaPopover(null);
    } finally {
      setSavingMeta(false);
    }
  };

  const resetFilters = () => {
    setVendorFilter('');
    setCompFilter('');
    setFamilyFilter('');
    setPartSearch('');
    setRambusOnly(false);
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Pricing (Global ASP)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Part-level USD/unit ASP matrix editable independently of project eligibility. Weighted ASP reflects shipped SOM volume.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
            <span className="text-slate-500">Snapshot:</span>
            <span className="font-mono font-semibold text-slate-900">
              {activeSnapshot ? `${activeSnapshot.SnapshotName} · ${activeSnapshot.SnapshotStatus}` : 'Auto-created on edit'}
            </span>
          </div>
          {activeSnapshot && onOpenCloseSnapshotModal && (
            <button
              type="button"
              onClick={onOpenCloseSnapshotModal}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Lock className="h-3 w-3 text-slate-500" />
              <span>Close {activeSnapshot.SnapshotName}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
        <div className="flex items-center gap-1.5 pr-1 text-[11px] font-medium text-slate-500">
          <Filter className="h-3.5 w-3.5" />
          <span>Filters</span>
        </div>

        <select
          value={vendorFilter}
          onChange={(e) => setVendorFilter(e.target.value)}
          aria-label="Filter ASP by Vendor"
          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="">All Vendors</option>
          {snapshot.vendors.map((v) => (
            <option key={v.VendorID} value={v.VendorID}>
              {v.VendorName}
            </option>
          ))}
        </select>

        <select
          value={compFilter}
          onChange={(e) => setCompFilter(e.target.value)}
          aria-label="Filter ASP by Component Type"
          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="">All Components</option>
          {componentTypes.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={familyFilter}
          onChange={(e) => setFamilyFilter(e.target.value)}
          aria-label="Filter ASP by Device Family"
          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="">All Families</option>
          {familyOptions.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={partSearch}
          onChange={(e) => setPartSearch(e.target.value)}
          placeholder="Part number..."
          aria-label="Filter ASP by Part Number"
          className="w-32 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
        />

        <label className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={rambusOnly}
            onChange={(e) => setRambusOnly(e.target.checked)}
            className="rounded accent-blue-700"
          />
          <span>Rambus only</span>
        </label>

        <div className="flex items-center gap-1 border-l border-slate-200 pl-2 text-[11px] text-slate-600">
          <select
            value={startQuarter}
            onChange={(e) => setStartQuarter(e.target.value)}
            aria-label="ASP start quarter"
            className="rounded-md border border-slate-200 bg-white px-1.5 py-1 font-mono text-[11px] tabular-nums"
          >
            {ALL_CANONICAL_QUARTERS.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
          <span className="text-slate-400">–</span>
          <select
            value={endQuarter}
            onChange={(e) => setEndQuarter(e.target.value)}
            aria-label="ASP end quarter"
            className="rounded-md border border-slate-200 bg-white px-1.5 py-1 font-mono text-[11px] tabular-nums"
          >
            {ALL_CANONICAL_QUARTERS.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
        </div>

        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Global ASP Matrix */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="max-h-[580px] overflow-auto grid-scroll">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="sticky left-0 z-30 min-w-[235px] border-r border-slate-200 bg-slate-50 px-2.5 py-2 whitespace-nowrap">
                  Part Number / Vendor / Type
                </th>
                <th
                  className="min-w-[82px] border-r border-slate-200 bg-blue-50/70 px-2 py-2 text-right font-semibold text-blue-900 whitespace-nowrap"
                  title="Volume-weighted ASP = Sum(SOM * ASP) / Sum(SOM) across eligible projects in selected range"
                >
                  Wtd ASP
                </th>
                {quarters.map((q) => (
                  <th
                    key={q}
                    className="min-w-[76px] border-r border-slate-100 px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap"
                  >
                    {q}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.parts.length === 0 ? (
                <tr>
                  <td colSpan={2 + quarters.length} className="px-4 py-12 text-center">
                    <DollarSign className="mx-auto h-6 w-6 text-slate-300" />
                    <p className="mt-2 text-xs font-medium text-slate-700">No parts in catalog yet</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Add parts under Vendors &amp; Parts or click &ldquo;Load Sample Data&rdquo; to edit quarterly ASPs.
                    </p>
                  </td>
                </tr>
              ) : filteredParts.length === 0 ? (
                <tr>
                  <td colSpan={2 + quarters.length} className="px-4 py-8 text-center text-xs text-slate-500">
                    No parts match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredParts.map((part) => {
                  const vendor = vendorById.get(part.VendorID);
                  const wtd = engine.computeWeightedAspForPart(part.PartID, quarters);
                  return (
                    <tr
                      key={part.PartID}
                      className={
                        vendor?.IsRambus
                          ? 'bg-blue-50/15 hover:bg-blue-50/30'
                          : 'bg-white hover:bg-slate-50/70'
                      }
                    >
                      <td
                        className={`sticky left-0 z-10 border-r border-slate-200 px-2.5 py-2 ${
                          vendor?.IsRambus ? 'bg-[#f6f9fe]' : 'bg-white'
                        }`}
                      >
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-slate-900">
                              {part.PartNumber}
                            </span>
                            {vendor?.IsRambus && <RambusBadge />}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate max-w-[220px]">
                            {vendor?.VendorName ?? part.VendorID} · {part.ComponentType}
                            {part.DeviceFamily ? ` · ${part.DeviceFamily}` : ''}
                          </div>
                        </div>
                      </td>
                      <td
                        className="border-r border-slate-200 bg-blue-50/30 px-2 py-2 text-right font-mono text-[11px] font-semibold tabular-nums text-blue-900 whitespace-nowrap"
                        title={
                          wtd.totalUnitsMu !== null
                            ? `Weighted across ${wtd.totalUnitsMu.toFixed(2)} Mu SOM · Rev $${(wtd.totalRevenueM ?? 0).toFixed(2)}M`
                            : 'No eligible SOM units in range'
                        }
                      >
                        {wtd.weightedAspUsd !== null ? `$${wtd.weightedAspUsd.toFixed(2)}` : '—'}
                      </td>
                      {quarters.map((q) => {
                        const rec = engine.getAspRecord(part.PartID, q);
                        const val = rec?.ASPUSD ?? null;
                        const cellKey = `${part.PartID}::${q}`;
                        const isEditing = draft?.key === cellKey;
                        const displayVal = val === null ? '' : val.toFixed(2);
                        const editVal = val === null ? '' : String(val);

                        return (
                          <td key={q} className="group relative border-r border-slate-100 p-0.5">
                            <div className="flex items-center">
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`ASP USD for ${part.PartNumber} in ${q}`}
                                value={isEditing ? draft.value : displayVal}
                                placeholder="—"
                                onFocus={() => setDraft({ key: cellKey, value: editVal })}
                                onChange={(e) => setDraft({ key: cellKey, value: e.target.value })}
                                onBlur={async () => {
                                  const raw = isEditing ? draft.value : editVal;
                                  setDraft(null);
                                  await commitAspCell(part.PartID, q, raw);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    (e.target as HTMLInputElement).blur();
                                  } else if (e.key === 'Escape') {
                                    setDraft(null);
                                  }
                                }}
                                className={`w-full rounded px-1 py-1 text-right font-mono text-[11px] tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-600 ${
                                  val === 0
                                    ? 'bg-slate-50 font-semibold text-slate-700'
                                    : 'bg-transparent text-slate-900'
                                }`}
                              />
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() =>
                                  setMetaPopover({
                                    partId: part.PartID,
                                    partNumber: part.PartNumber,
                                    quarter: q,
                                    record: rec,
                                    aspUsd: val,
                                    comment: rec?.Comment ?? '',
                                  })
                                }
                                title={rec?.Comment ? `Note: ${rec.Comment}` : 'Comment & timestamp'}
                                className="mr-0.5 rounded p-0.5 text-slate-300 opacity-0 transition-opacity group-hover:opacity-100 hover:text-blue-700"
                              >
                                <Info className="h-2.5 w-2.5" />
                              </button>
                              {rec?.Comment && (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-blue-500/70 group-hover:opacity-0"
                                />
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 px-0.5 text-[10.5px] text-slate-500">
        <span>All ASPs stored in <span className="font-mono text-slate-700">USD/unit</span> per snapshot &amp; PartID.</span>
        <span>Wtd ASP = <span className="font-mono text-slate-700">Σ(SOM × ASP) / Σ(SOM)</span> (never simple average).</span>
      </div>

      {/* Metadata Popover */}
      {metaPopover && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="ASP Cell Metadata"
        >
          <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
              <div>
                <p className="font-mono text-xs font-semibold text-slate-900">
                  {metaPopover.partNumber} · {metaPopover.quarter}
                </p>
                <p className="font-mono text-[10px] text-slate-500">{metaPopover.partId}</p>
              </div>
              <button
                type="button"
                onClick={() => setMetaPopover(null)}
                aria-label="Close ASP metadata"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-3 p-4 text-xs">
              <div className="flex justify-between font-mono text-[11px] text-slate-600">
                <span>Stored ASP:</span>
                <span className="font-semibold text-slate-900">
                  {metaPopover.aspUsd === null ? 'Blank' : `$${metaPopover.aspUsd.toFixed(3)} / unit`}
                </span>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700">Comment</label>
                <textarea
                  rows={2}
                  value={metaPopover.comment}
                  onChange={(e) =>
                    setMetaPopover((prev) => (prev ? { ...prev, comment: e.target.value } : null))
                  }
                  placeholder="Pricing guidance note..."
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-between font-mono text-[10.5px] text-slate-500">
                <span>Updated (KST): {metaPopover.record ? formatKstDate(metaPopover.record.UpdatedAt) : '—'}</span>
                <span>{metaPopover.record ? `v${metaPopover.record.RecordVersion}` : 'New'}</span>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-2.5">
                <button
                  type="button"
                  onClick={() => setMetaPopover(null)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingMeta}
                  onClick={handleSaveMeta}
                  className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-400"
                >
                  {savingMeta ? 'Saving...' : 'Save Note'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
