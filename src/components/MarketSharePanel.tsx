import { useMemo, useState } from 'react';
import { AlertTriangle, Info, Layers, X } from 'lucide-react';
import type {
  DatabaseSnapshot,
  MarketShareRecord,
  ProjectBomRecord,
  ProjectRecord,
} from '../db/types';
import {
  ALL_CANONICAL_QUARTERS,
  createCalculationEngine,
  generateQuarterRange,
  resolveDemandGroupKey,
} from '../engine/calculations';
import { formatKstDate } from '../utils/businessRules';
import { RambusBadge } from './ui/StatusIndicators';

interface MarketSharePanelProps {
  snapshot: DatabaseSnapshot;
  activeSnapshotId: string;
  lockedProjectId?: string;
  defaultStartQuarter?: string;
  defaultEndQuarter?: string;
  onUpsertMarketShare: (params: {
    SnapshotID: string;
    BOMID: string;
    ProductionPeriod: string;
    MarketShare: number | null;
    Comment?: string;
  }) => Promise<void>;
}

interface MsCellDraft {
  key: string;
  value: string;
}

interface MsMetaPopover {
  bomId: string;
  partNumber: string;
  quarter: string;
  record: MarketShareRecord | undefined;
  marketShare: number | null;
  comment: string;
}

function fmtMu(val: number | null): string {
  if (val === null) return '—';
  return val.toFixed(2);
}

function fmtMoneyM(val: number | null): string {
  if (val === null) return '—';
  return `$${val.toFixed(2)}M`;
}

function fmtPct(val: number | null): string {
  if (val === null) return '—';
  return `${(val * 100).toFixed(1)}%`;
}

export function MarketSharePanel({
  snapshot,
  activeSnapshotId,
  lockedProjectId,
  defaultStartQuarter = '2026-Q1',
  defaultEndQuarter = '2028-Q4',
  onUpsertMarketShare,
}: MarketSharePanelProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    lockedProjectId ?? snapshot.projects[0]?.ProjectID ?? '',
  );
  const [startQuarter, setStartQuarter] = useState(defaultStartQuarter);
  const [endQuarter, setEndQuarter] = useState(defaultEndQuarter);
  const [draft, setDraft] = useState<MsCellDraft | null>(null);
  const [popover, setPopover] = useState<MsMetaPopover | null>(null);
  const [savingMeta, setSavingMeta] = useState(false);

  const effectiveProjectId =
    lockedProjectId ??
    (snapshot.projects.some((p) => p.ProjectID === selectedProjectId)
      ? selectedProjectId
      : snapshot.projects[0]?.ProjectID ?? '');

  const project: ProjectRecord | undefined = useMemo(
    () => snapshot.projects.find((p) => p.ProjectID === effectiveProjectId),
    [snapshot.projects, effectiveProjectId],
  );

  const quarters = useMemo(() => {
    const list = generateQuarterRange(startQuarter, endQuarter);
    return list.length > 0 ? list : generateQuarterRange('2026-Q1', '2027-Q4');
  }, [startQuarter, endQuarter]);

  const vendorById = useMemo(
    () => new Map(snapshot.vendors.map((v) => [v.VendorID, v])),
    [snapshot.vendors],
  );
  const partById = useMemo(
    () => new Map(snapshot.parts.map((p) => [p.PartID, p])),
    [snapshot.parts],
  );

  const engine = useMemo(
    () =>
      createCalculationEngine({
        snapshotId: activeSnapshotId,
        projects: snapshot.projects,
        vendors: snapshot.vendors,
        parts: snapshot.parts,
        projectBom: snapshot.projectBom,
        statusHistory: snapshot.statusHistory,
        runRates: snapshot.runRates,
        marketShares: snapshot.marketShares,
        asps: snapshot.asps,
      }),
    [snapshot, activeSnapshotId],
  );

  const groupedBom = useMemo(() => {
    if (!project) return [] as Array<{ group: string; items: ProjectBomRecord[] }>;
    const items = snapshot.projectBom.filter((b) => b.ProjectID === project.ProjectID);
    const map = new Map<string, ProjectBomRecord[]>();
    for (const item of items) {
      const part = partById.get(item.PartID);
      const grp = resolveDemandGroupKey(item, part);
      const arr = map.get(grp) ?? [];
      arr.push(item);
      map.set(grp, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([group, boms]) => ({
        group,
        items: boms.sort((a, b) => {
          const va = vendorById.get(partById.get(a.PartID)?.VendorID ?? '');
          const vb = vendorById.get(partById.get(b.PartID)?.VendorID ?? '');
          const rDiff = (va?.IsRambus ? 0 : 1) - (vb?.IsRambus ? 0 : 1);
          if (rDiff !== 0) return rDiff;
          return (partById.get(a.PartID)?.PartNumber ?? '').localeCompare(
            partById.get(b.PartID)?.PartNumber ?? '',
          );
        }),
      }));
  }, [project, snapshot.projectBom, partById, vendorById]);

  const projectSummary = useMemo(() => {
    if (!project) {
      return {
        totalTamMu: 0,
        hasTam: false,
        rambusSomMu: 0,
        hasRbSom: false,
        rambusRevenueM: 0,
        hasRbRev: false,
        warningCount: 0,
      };
    }
    let totalTamMu = 0;
    let hasTam = false;
    let rambusSomMu = 0;
    let hasRbSom = false;
    let rambusRevenueM = 0;
    let hasRbRev = false;
    let warningCount = 0;

    for (const q of quarters) {
      const rollup = engine.computeProjectQuarterRollup(project.ProjectID, q);
      if (rollup.totalTamMu !== null) {
        totalTamMu += rollup.totalTamMu;
        hasTam = true;
      }
      if (rollup.rambusSomMu !== null) {
        rambusSomMu += rollup.rambusSomMu;
        hasRbSom = true;
      }
      if (rollup.rambusRevenueM !== null) {
        rambusRevenueM += rollup.rambusRevenueM;
        hasRbRev = true;
      }
      if (rollup.hasAnyWarning) warningCount += 1;
    }
    return {
      totalTamMu,
      hasTam,
      rambusSomMu,
      hasRbSom,
      rambusRevenueM,
      hasRbRev,
      warningCount,
    };
  }, [project, quarters, engine]);

  const commitCell = async (bomId: string, quarter: string, raw: string) => {
    const trimmed = raw.trim();
    const existingRec = engine.getMarketShareRecord(bomId, quarter);
    if (trimmed === '') {
      if ((existingRec?.MarketShare ?? null) === null) return;
      await onUpsertMarketShare({
        SnapshotID: activeSnapshotId,
        BOMID: bomId,
        ProductionPeriod: quarter,
        MarketShare: null,
      });
      return;
    }
    const pct = Number(trimmed);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return;
    const decimal = Number((pct / 100).toFixed(6));
    if (existingRec?.MarketShare !== null && existingRec?.MarketShare !== undefined) {
      if (Math.abs(existingRec.MarketShare - decimal) < 1e-6) return;
    }
    await onUpsertMarketShare({
      SnapshotID: activeSnapshotId,
      BOMID: bomId,
      ProductionPeriod: quarter,
      MarketShare: decimal,
    });
  };

  const handleSaveMeta = async () => {
    if (!popover) return;
    setSavingMeta(true);
    try {
      await onUpsertMarketShare({
        SnapshotID: activeSnapshotId,
        BOMID: popover.bomId,
        ProductionPeriod: popover.quarter,
        MarketShare: popover.marketShare,
        Comment: popover.comment,
      });
      setPopover(null);
    } finally {
      setSavingMeta(false);
    }
  };

  if (snapshot.projects.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-12 text-center">
        <Layers className="mx-auto h-6 w-6 text-slate-300" />
        <p className="mt-2 text-xs font-medium text-slate-700">No projects available</p>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Create a project and add BOM parts first to enter quarterly Market Share (%).
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {!lockedProjectId && (
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span>Project</span>
              <select
                value={effectiveProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                aria-label="Select project for Market Share matrix"
                className="max-w-[360px] rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11.5px] text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {snapshot.projects.map((p) => (
                  <option key={p.ProjectID} value={p.ProjectID}>
                    {p.ProjectID} · {p.ProjectName}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex items-center gap-1 text-[11px] text-slate-600">
            <span>From</span>
            <select
              value={startQuarter}
              onChange={(e) => setStartQuarter(e.target.value)}
              aria-label="Market Share start quarter"
              className="rounded-md border border-slate-200 bg-white px-1.5 py-1 font-mono text-[11px] tabular-nums text-slate-800 focus:border-blue-600 focus:outline-none"
            >
              {ALL_CANONICAL_QUARTERS.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1 text-[11px] text-slate-600">
            <span>To</span>
            <select
              value={endQuarter}
              onChange={(e) => setEndQuarter(e.target.value)}
              aria-label="Market Share end quarter"
              className="rounded-md border border-slate-200 bg-white px-1.5 py-1 font-mono text-[11px] tabular-nums text-slate-800 focus:border-blue-600 focus:outline-none"
            >
              {ALL_CANONICAL_QUARTERS.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Summary Strip */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
          <span className="text-slate-500">
            TAM:{' '}
            <strong className="text-slate-900">
              {projectSummary.hasTam ? `${projectSummary.totalTamMu.toFixed(2)} Mu` : '—'}
            </strong>
          </span>
          <span className="text-slate-500">
            Rambus SOM:{' '}
            <strong className="text-blue-800">
              {projectSummary.hasRbSom ? `${projectSummary.rambusSomMu.toFixed(2)} Mu` : '—'}
            </strong>
          </span>
          <span className="text-slate-500">
            Funnel Rev:{' '}
            <strong className="text-emerald-800">
              {projectSummary.hasRbRev ? `$${projectSummary.rambusRevenueM.toFixed(2)}M` : '—'}
            </strong>
          </span>
          {projectSummary.warningCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-amber-800">
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>{projectSummary.warningCount} qtr warning(s)</span>
            </span>
          )}
        </div>
      </div>

      {/* Grouped Matrix */}
      {groupedBom.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-500">
          This project has no BOM devices yet. Add BOM parts to model Market Share and Funnel Revenue.
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="max-h-[560px] overflow-auto grid-scroll">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="sticky left-0 z-30 min-w-[230px] border-r border-slate-200 bg-slate-50 px-2.5 py-2 whitespace-nowrap">
                    Demand Group / Part
                  </th>
                  <th className="min-w-[52px] border-r border-slate-100 px-2 py-2 text-right whitespace-nowrap">
                    Qty
                  </th>
                  {quarters.map((q) => (
                    <th
                      key={q}
                      className="min-w-[78px] border-r border-slate-100 px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap"
                    >
                      {q}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {groupedBom.map(({ group, items }) => {
                  const qtyCheck = new Set(items.map((b) => b.QtyPerModule));
                  const hasQtyConflict = qtyCheck.size > 1;
                  const firstQty = items[0]?.QtyPerModule ?? 0;

                  return (
                    <GroupBlock
                      key={group}
                      group={group}
                      projectId={project?.ProjectID ?? ''}
                      items={items}
                      hasQtyConflict={hasQtyConflict}
                      firstQty={firstQty}
                      quarters={quarters}
                      engine={engine}
                      vendorById={vendorById}
                      partById={partById}
                      draft={draft}
                      onDraftChange={setDraft}
                      onCommit={commitCell}
                      onOpenMeta={(bomId, partNumber, quarter) => {
                        const rec = engine.getMarketShareRecord(bomId, quarter);
                        setPopover({
                          bomId,
                          partNumber,
                          quarter,
                          record: rec,
                          marketShare: rec?.MarketShare ?? null,
                          comment: rec?.Comment ?? '',
                        });
                      }}
                    />
                  );
                })}

                {/* Project Total Summary Rows */}
                {project && (
                  <>
                    <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-2.5 py-1.5 whitespace-nowrap">
                        Project Run Rate (Mu)
                      </td>
                      <td className="border-r border-slate-100 px-2 py-1.5 text-right text-slate-400">
                        —
                      </td>
                      {quarters.map((q) => {
                        const prjElig = engine.getProjectEligibility(project.ProjectID, q);
                        const rr = engine.getRunRateRecord(project.ProjectID, q)?.RunRateMu ?? null;
                        return (
                          <td
                            key={q}
                            className={`border-r border-slate-100 px-1.5 py-1.5 text-right font-mono tabular-nums ${
                              !prjElig.eligible ? 'bg-slate-100 text-slate-400' : ''
                            }`}
                          >
                            {!prjElig.eligible ? 'N/A' : rr === null ? '—' : rr.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                    <tr className="bg-blue-50/40 font-semibold text-blue-900">
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-blue-50/70 px-2.5 py-1.5 whitespace-nowrap">
                        Total Rambus Funnel Rev ($M)
                      </td>
                      <td className="border-r border-slate-100 px-2 py-1.5 text-right text-slate-400">
                        —
                      </td>
                      {quarters.map((q) => {
                        const rollup = engine.computeProjectQuarterRollup(project.ProjectID, q);
                        return (
                          <td
                            key={q}
                            className={`border-r border-slate-100 px-1.5 py-1.5 text-right font-mono tabular-nums ${
                              !rollup.projectEligible ? 'bg-slate-100 text-slate-400' : ''
                            }`}
                          >
                            {!rollup.projectEligible ? 'N/A' : fmtMoneyM(rollup.rambusRevenueM)}
                          </td>
                        );
                      })}
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[10.5px] text-slate-500 px-0.5">
        <span>Enter share as % (e.g. <span className="font-mono text-slate-700">40</span> stores <span className="font-mono text-slate-700">0.40</span>).</span>
        <span>Blank ≠ <span className="font-mono text-slate-700">0</span>. Shares are never auto-redistributed.</span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-sm border border-slate-300 bg-slate-100" />
          Gray <span className="font-mono">N/A</span> = protected ineligible cell
        </span>
        <span className="inline-flex items-center gap-1 text-amber-800">
          <AlertTriangle className="h-3 w-3" />
          Amber = sum ≠ 100% or Qty mismatch
        </span>
      </div>

      {/* Metadata Popover Modal */}
      {popover && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Market Share Cell Details"
        >
          <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  {popover.partNumber} · {popover.quarter}
                </p>
                <p className="font-mono text-[10px] text-slate-500">{popover.bomId}</p>
              </div>
              <button
                type="button"
                onClick={() => setPopover(null)}
                aria-label="Close details"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-3 p-4 text-xs">
              <div className="flex justify-between font-mono text-[11px] text-slate-600">
                <span>Stored Share:</span>
                <span className="font-semibold text-slate-900">
                  {popover.marketShare === null
                    ? 'Blank'
                    : `${(popover.marketShare * 100).toFixed(2)}% (${popover.marketShare})`}
                </span>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700">Comment</label>
                <textarea
                  rows={2}
                  value={popover.comment}
                  onChange={(e) =>
                    setPopover((prev) => (prev ? { ...prev, comment: e.target.value } : null))
                  }
                  placeholder="Allocation note..."
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-500">
                <span>Updated (KST): {popover.record ? formatKstDate(popover.record.UpdatedAt) : '—'}</span>
                <span>{popover.record ? `v${popover.record.RecordVersion}` : 'New'}</span>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-2.5">
                <button
                  type="button"
                  onClick={() => setPopover(null)}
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

interface GroupBlockProps {
  group: string;
  projectId: string;
  items: ProjectBomRecord[];
  hasQtyConflict: boolean;
  firstQty: number;
  quarters: string[];
  engine: ReturnType<typeof createCalculationEngine>;
  vendorById: Map<string, { VendorName: string; IsRambus: boolean }>;
  partById: Map<string, { PartNumber: string; VendorID: string }>;
  draft: MsCellDraft | null;
  onDraftChange: (d: MsCellDraft | null) => void;
  onCommit: (bomId: string, quarter: string, raw: string) => Promise<void>;
  onOpenMeta: (bomId: string, partNumber: string, quarter: string) => void;
}

function GroupBlock({
  group,
  projectId,
  items,
  hasQtyConflict,
  firstQty,
  quarters,
  engine,
  vendorById,
  partById,
  draft,
  onDraftChange,
  onCommit,
  onOpenMeta,
}: GroupBlockProps) {
  return (
    <>
      {/* Demand Group Header + TAM row */}
      <tr className="bg-slate-50/90 border-t border-slate-200">
        <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-900">{group}</span>
            <span className="text-[10px] text-slate-400">TAM (Mu)</span>
            {hasQtyConflict && (
              <span
                title="Conflicting QtyPerModule detected inside this demand group"
                className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-[9.5px] font-medium text-amber-800"
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                Qty Conflict
              </span>
            )}
          </div>
        </td>
        <td className="border-r border-slate-100 px-2 py-1.5 text-right font-mono tabular-nums text-slate-600">
          {hasQtyConflict ? '!' : firstQty}
        </td>
        {quarters.map((q) => {
          const m = engine.computeDemandGroupQuarter(projectId, group, q);
          return (
            <td
              key={q}
              className={`border-r border-slate-100 px-1.5 py-1.5 text-right font-mono tabular-nums ${
                !m.projectEligible
                  ? 'bg-slate-100 text-slate-400'
                  : m.hasQtyConflict
                    ? 'bg-amber-50 text-amber-800'
                    : 'text-slate-700 font-medium'
              }`}
              title={
                !m.projectEligible
                  ? m.projectIneligibilityReason ?? 'Ineligible'
                  : m.hasQtyConflict
                    ? `Qty conflict: ${m.conflictingQuantities.join(', ')}`
                    : `Deduplicated ${group} Component TAM (Mu)`
              }
            >
              {!m.projectEligible ? 'N/A' : fmtMu(m.componentTamMu)}
            </td>
          );
        })}
      </tr>

      {/* Device Share Rows */}
      {items.map((bom) => {
        const part = partById.get(bom.PartID);
        const vendor = part ? vendorById.get(part.VendorID) : undefined;
        return (
          <tr
            key={bom.BOMID}
            className={vendor?.IsRambus ? 'bg-blue-50/15 hover:bg-blue-50/30' : 'bg-white hover:bg-slate-50/70'}
          >
            <td
              className={`sticky left-0 z-10 border-r border-slate-200 px-2.5 py-1.5 pl-4 ${
                vendor?.IsRambus ? 'bg-[#f6f9fe]' : 'bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-mono font-medium text-slate-900">
                    {part?.PartNumber ?? bom.PartID}
                  </span>
                  {vendor?.IsRambus && <RambusBadge />}
                </span>
                {!vendor?.IsRambus && (
                  <span className="truncate text-[10px] text-slate-400">{vendor?.VendorName}</span>
                )}
              </div>
            </td>
            <td className="border-r border-slate-100 px-2 py-1.5 text-right font-mono tabular-nums text-slate-500">
              {bom.QtyPerModule}
            </td>
            {quarters.map((q) => {
              const d = engine.computeDeviceQuarter(bom.BOMID, q);
              const cellKey = `${bom.BOMID}::${q}`;
              const isEditing = draft?.key === cellKey;
              const rec = engine.getMarketShareRecord(bom.BOMID, q);
              const displayStored =
                d.storedMarketShare === null ? '' : String(Number((d.storedMarketShare * 100).toFixed(2)));

              if (!d.isOverallEligible) {
                const reason = !d.projectEligible
                  ? d.projectIneligibilityReason ?? 'Project ineligible'
                  : d.deviceIneligibilityReason ?? 'Device ineligible';
                return (
                  <td
                    key={q}
                    title={`${reason}${d.storedMarketShare !== null ? ` · Protected stored value: ${(d.storedMarketShare * 100).toFixed(1)}%` : ''}`}
                    className="border-r border-slate-100 bg-slate-100 px-1.5 py-1.5 text-right font-mono text-[10.5px] text-slate-400 select-none"
                  >
                    N/A
                  </td>
                );
              }

              return (
                <td key={q} className="group relative border-r border-slate-100 p-0.5">
                  <div className="flex items-center">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Market share % for ${part?.PartNumber ?? bom.BOMID} in ${q}`}
                      value={isEditing ? draft.value : displayStored}
                      placeholder="—"
                      onFocus={() => onDraftChange({ key: cellKey, value: displayStored })}
                      onChange={(e) => onDraftChange({ key: cellKey, value: e.target.value })}
                      onBlur={async () => {
                        const raw = isEditing ? draft.value : displayStored;
                        onDraftChange(null);
                        await onCommit(bom.BOMID, q, raw);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          (e.target as HTMLInputElement).blur();
                        } else if (e.key === 'Escape') {
                          onDraftChange(null);
                        }
                      }}
                      className={`w-full rounded px-1.5 py-1 text-right font-mono text-[11px] tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-600 ${
                        d.storedMarketShare === 0
                          ? 'bg-slate-50 text-slate-600 font-semibold'
                          : 'bg-transparent text-slate-900'
                      }`}
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => onOpenMeta(bom.BOMID, part?.PartNumber ?? bom.BOMID, q)}
                      title={rec?.Comment ? `Note: ${rec.Comment}` : 'Cell note & timestamp'}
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
      })}

      {/* Allocation Check + Rambus SOM & Revenue Rollup */}
      <tr className="bg-slate-50/40 text-[10.5px]">
        <td className="sticky left-0 z-10 border-r border-slate-200 bg-[#f8fafc] px-2.5 py-1 pl-4 text-slate-500">
          {group} Total Share · Rb SOM / Rev
        </td>
        <td className="border-r border-slate-100 px-2 py-1 text-right text-slate-400">%</td>
        {quarters.map((q) => {
          const m = engine.computeDemandGroupQuarter(projectId, group, q);
          if (!m.projectEligible) {
            return (
              <td
                key={q}
                className="border-r border-slate-100 bg-slate-100 px-1.5 py-1 text-right font-mono text-slate-400"
              >
                —
              </td>
            );
          }
          const warn = m.hasIncompleteAllocationWarning || m.hasOverAllocationWarning;
          const pctLabel = m.hasEligibleDevices
            ? `${(m.allocatedShareSum * 100).toFixed(0)}%`
            : '—';
          return (
            <td
              key={q}
              title={
                warn
                  ? `${m.hasOverAllocationWarning ? 'Over-allocated' : 'Incomplete allocation'}: ${(m.allocatedShareSum * 100).toFixed(1)}% (not auto-redistributed) · Weighted Rambus M/S: ${fmtPct(m.weightedRambusMs)}`
                  : `Weighted Rambus M/S: ${fmtPct(m.weightedRambusMs)} · Rb SOM: ${fmtMu(m.rambusSomMu)} Mu · Rev: ${fmtMoneyM(m.rambusRevenueM)}`
              }
              className={`border-r border-slate-100 px-1.5 py-1 text-right font-mono tabular-nums ${
                warn ? 'bg-amber-50 text-amber-800 font-semibold' : 'text-slate-600'
              }`}
            >
              <span className="inline-flex items-center justify-end gap-0.5">
                {warn && <AlertTriangle className="h-2.5 w-2.5 shrink-0 text-amber-600" />}
                <span>{pctLabel}</span>
              </span>
              {m.rambusRevenueM !== null && (
                <div className="text-[9.5px] font-normal text-blue-700">
                  {fmtMoneyM(m.rambusRevenueM)}
                </div>
              )}
            </td>
          );
        })}
      </tr>
    </>
  );
}
