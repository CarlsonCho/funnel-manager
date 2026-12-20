import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { Modal } from './ui/Modal';
import type { DatabaseSnapshot, SnapshotRecord } from '../db/types';
import { formatSnapshotMonthName } from '../engine/calculations';
import {
  getNextSnapshotMonth,
  validateSnapshotIntegrity,
} from '../engine/outlook';

interface SnapshotClosureModalProps {
  open: boolean;
  snapshot: DatabaseSnapshot;
  currentSnapshot: SnapshotRecord | null;
  onClose: () => void;
  onConfirmClose: (nextMonth: string) => Promise<void>;
}

export function SnapshotClosureModal({
  open,
  snapshot,
  currentSnapshot,
  onClose,
  onConfirmClose,
}: SnapshotClosureModalProps) {
  const defaultNextMonth = useMemo(
    () => (currentSnapshot ? getNextSnapshotMonth(currentSnapshot.SnapshotMonth) : ''),
    [currentSnapshot],
  );
  const [nextMonth, setNextMonth] = useState(defaultNextMonth);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const effectiveNextMonth =
    nextMonth && /^\d{4}-\d{2}$/.test(nextMonth) ? nextMonth : defaultNextMonth;

  const integrity = useMemo(() => {
    if (!open || !currentSnapshot) return null;
    return validateSnapshotIntegrity(snapshot, currentSnapshot.SnapshotID);
  }, [open, snapshot, currentSnapshot]);

  const handleConfirm = async () => {
    if (!currentSnapshot || !integrity?.valid) return;
    setBusy(true);
    setSubmitError(null);
    try {
      await onConfirmClose(effectiveNextMonth);
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to close snapshot.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Close Monthly Snapshot"
      subtitle="Freeze an immutable historical revision and roll forecasts forward."
      onClose={() => {
        if (!busy) {
          setSubmitError(null);
          setNextMonth(defaultNextMonth);
          onClose();
        }
      }}
      maxWidthClass="max-w-xl"
    >
      {!currentSnapshot ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No active Current snapshot exists yet. Enter or load forecast data first.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Transition summary */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-[11px] font-medium text-slate-500">Closing (Read-only)</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Lock className="h-3.5 w-3.5 text-slate-500" />
                <span>{currentSnapshot.SnapshotName}</span>
                <span className="font-mono text-[11px] font-normal text-slate-500">
                  {currentSnapshot.SnapshotID}
                </span>
              </p>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
            <div className="text-right">
              <p className="text-[11px] font-medium text-slate-500">New Current Month</p>
              <p className="mt-0.5 text-sm font-semibold text-blue-700">
                {formatSnapshotMonthName(effectiveNextMonth)}
              </p>
            </div>
          </div>

          {/* Next month input */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="next-snapshot-month" className="text-xs font-medium text-slate-700">
              Next Current Snapshot Month (YYYY-MM)
            </label>
            <input
              id="next-snapshot-month"
              type="month"
              value={effectiveNextMonth}
              onChange={(e) => setNextMonth(e.target.value)}
              className="w-48 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            <p className="text-[11px] text-slate-500">
              Active Run Rate, Market Share, and ASP baselines will be copied forward to{' '}
              <span className="font-medium text-slate-700">
                {formatSnapshotMonthName(effectiveNextMonth)}
              </span>{' '}
              with new IDs. All closed snapshot values stay permanently frozen.
            </p>
          </div>

          {/* Integrity Validation Status */}
          {integrity && (
            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <div
                className={`flex items-center justify-between px-3.5 py-2 text-xs font-medium ${
                  integrity.valid
                    ? 'bg-emerald-50 text-emerald-900 border-b border-emerald-200'
                    : 'bg-red-50 text-red-900 border-b border-red-200'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {integrity.valid ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                  )}
                  <span>
                    {integrity.valid
                      ? 'Integrity check passed — ready to freeze'
                      : `${integrity.blockingErrors.length} blocking integrity error(s) found`}
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-4 divide-x divide-slate-100 bg-white text-center text-[11px] py-2">
                <div>
                  <p className="text-slate-400">Projects</p>
                  <p className="font-mono font-semibold tabular-nums text-slate-800">
                    {integrity.checkedCounts.projects}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">BOM Lines</p>
                  <p className="font-mono font-semibold tabular-nums text-slate-800">
                    {integrity.checkedCounts.bom}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Run Rates</p>
                  <p className="font-mono font-semibold tabular-nums text-slate-800">
                    {integrity.checkedCounts.runRates}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">M/S · ASP</p>
                  <p className="font-mono font-semibold tabular-nums text-slate-800">
                    {integrity.checkedCounts.marketShares} · {integrity.checkedCounts.asps}
                  </p>
                </div>
              </div>

              {!integrity.valid && (
                <div className="max-h-40 overflow-y-auto border-t border-red-100 bg-red-50/40 px-3.5 py-2 space-y-1.5 grid-scroll">
                  {integrity.blockingErrors.map((err, idx) => (
                    <div key={`${err.entity}-${err.id}-${idx}`} className="text-[11px] text-red-800">
                      <span className="font-semibold">{err.category}</span>{' '}
                      <span className="font-mono text-red-700">
                        [{err.entity} {err.id}]
                      </span>
                      : {err.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {integrity?.valid && (
            <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>
                Freezes Projects (attributes, DRAM node, ProjectName, LifeCycle, MP/EOL), BOM
                membership, QtyPerModule, DesignStatus history, Run Rate, Market Share, and ASP
                into an immutable revision record.
              </span>
            </div>
          )}

          {submitError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {submitError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSubmitError(null);
                setNextMonth(defaultNextMonth);
                onClose();
              }}
              className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!integrity?.valid || busy}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-slate-300 whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{busy ? 'Freezing...' : `Close ${currentSnapshot.SnapshotName}`}</span>
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
