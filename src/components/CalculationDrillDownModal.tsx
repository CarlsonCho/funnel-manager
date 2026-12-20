import { Modal } from './ui/Modal';
import {
  aggregateOutlookMetrics,
  type OutlookDetailRow,
} from '../engine/outlook';
import { RambusBadge } from './ui/StatusIndicators';

export interface DrillDownSelection {
  title: string;
  subtitle: string;
  quarters: string[];
  rows: OutlookDetailRow[];
}

interface CalculationDrillDownModalProps {
  selection: DrillDownSelection | null;
  onClose: () => void;
}

function fmtMoney(val: number | null): string {
  if (val === null) return '—';
  return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}M`;
}

function fmtMu(val: number | null): string {
  if (val === null) return '—';
  return `${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Mu`;
}

function fmtPct(val: number | null): string {
  if (val === null) return '—';
  return `${(val * 100).toFixed(1)}%`;
}

function fmtAsp(val: number | null): string {
  if (val === null) return '—';
  return `$${val.toFixed(2)}`;
}

export function CalculationDrillDownModal({
  selection,
  onClose,
}: CalculationDrillDownModalProps) {
  if (!selection) return null;

  const summary = aggregateOutlookMetrics(selection.rows, selection.quarters);
  const periodLabel =
    selection.quarters.length === 1
      ? selection.quarters[0]
      : `${selection.quarters[0]} – ${selection.quarters[selection.quarters.length - 1]}`;

  // Flatten line-quarter records for concise inspection
  const detailLines = selection.rows.flatMap((row) =>
    selection.quarters.map((q) => ({ row, q, cell: row.byQuarter[q] })),
  ).filter((item) => item.cell && (item.cell.isOverallEligible || item.cell.rambusRevenueM !== null));

  return (
    <Modal
      open={Boolean(selection)}
      title={selection.title}
      subtitle={`${selection.subtitle} · ${periodLabel}`}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Rolled-up Weighted Formula Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[11px] text-slate-500">Deduplicated TAM</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {fmtMu(summary.deduplicatedTamMu)}
            </p>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[11px] text-slate-500">Rambus SOM</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {fmtMu(summary.rambusSomMu)}
            </p>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[11px] text-slate-500">Weighted M/S</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {fmtPct(summary.weightedRambusMs)}
            </p>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[11px] text-slate-500">Weighted ASP</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {fmtAsp(summary.weightedRambusAsp)}
            </p>
          </div>
          <div className="rounded-md border border-blue-200 bg-blue-50/70 px-3 py-2">
            <p className="text-[11px] text-blue-700">Rambus Revenue</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-blue-900">
              {fmtMoney(summary.rambusRevenueM)}
            </p>
          </div>
        </div>

        <p className="text-[11px] text-slate-500">
          Formula: TAM = Run Rate × Qty/Mod (deduplicated once per Project + Demand Group + Quarter) ·
          Weighted M/S = Total Rambus SOM ÷ Deduplicated TAM ·
          Weighted ASP = Total Rambus Revenue ÷ Valid Rambus Units.
        </p>

        {/* Contributing BOM Lines */}
        <div className="overflow-x-auto rounded-md border border-slate-200 grid-scroll">
          <table className="w-full min-w-[780px] text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-medium text-slate-600">
              <tr>
                <th className="px-3 py-2">Quarter</th>
                <th className="px-3 py-2">Project</th>
                <th className="px-3 py-2">Part / Group</th>
                <th className="px-2.5 py-2 text-right">RR (Mu)</th>
                <th className="px-2.5 py-2 text-right">Qty</th>
                <th className="px-2.5 py-2 text-right">TAM (Mu)</th>
                <th className="px-2.5 py-2 text-right">M/S</th>
                <th className="px-2.5 py-2 text-right">SOM (Mu)</th>
                <th className="px-2.5 py-2 text-right">ASP</th>
                <th className="px-3 py-2 text-right">Rev ($M)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {detailLines.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-slate-500">
                    No eligible forecast lines contributed to this selection.
                  </td>
                </tr>
              ) : (
                detailLines.slice(0, 120).map(({ row, q, cell }) => (
                  <tr key={`${row.bomId}-${q}`} className="hover:bg-slate-50/70">
                    <td className="px-3 py-1.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {q}
                    </td>
                    <td className="px-3 py-1.5 max-w-[200px]">
                      <div className="truncate font-medium text-slate-900" title={row.projectName}>
                        {row.projectName}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {row.projectId} · {row.dramProcessNodeLabel}
                      </div>
                    </td>
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-slate-900">{row.partNumber}</span>
                        {row.isRambus && <RambusBadge />}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {row.demandGroup} · {!row.isRambus ? row.vendorName : row.deviceFamily}
                      </div>
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {cell.runRateMu !== null ? cell.runRateMu.toFixed(2) : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {cell.hasQtyConflict ? (
                        <span className="text-amber-700 font-semibold" title="Conflicting QtyPerModule">
                          !
                        </span>
                      ) : (
                        cell.qtyPerModule
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {cell.componentTamMu !== null ? cell.componentTamMu.toFixed(2) : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {fmtPct(cell.marketShare)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-800">
                      {cell.deviceSomMu !== null ? cell.deviceSomMu.toFixed(2) : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {fmtAsp(cell.aspUsd)}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900">
                      {cell.isRambus
                        ? cell.rambusRevenueM !== null
                          ? `$${cell.rambusRevenueM.toFixed(2)}M`
                          : '—'
                        : <span className="text-slate-400 font-normal">Non-Rambus</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {detailLines.length > 120 && (
            <p className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
              Showing first 120 of {detailLines.length} contributing line-quarters.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
