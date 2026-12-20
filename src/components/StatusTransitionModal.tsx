import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowRight, History } from 'lucide-react';
import { Modal } from './ui/Modal';
import type {
  DeviceDesignStatus,
  ProjectLifeCycle,
  StatusHistoryEntityType,
  StatusHistoryRecord,
  StatusHistoryRecordType,
  StatusTransitionInput,
} from '../db/types';
import {
  DEVICE_DESIGN_STATUS_OPTIONS,
  PROJECT_LIFECYCLE_OPTIONS,
  formatKstDate,
  isValidQuarter,
  normalizeQuarter,
} from '../utils/businessRules';
import {
  ALL_CANONICAL_QUARTERS,
  isBomStatusEligible,
  isBomTransitionCrossingEligibility,
  isProjectCancellationTransition,
} from '../engine/calculations';
import { DesignStatusBadge, LifeCycleBadge } from './ui/StatusIndicators';
import { DalValidationError } from '../db/dal';

interface StatusTransitionModalProps {
  open: boolean;
  entityType: StatusHistoryEntityType;
  entityId: string;
  entityLabel: string;
  currentStatus: string;
  currentEffectiveQuarter: string;
  history: StatusHistoryRecord[];
  onClose: () => void;
  onSubmit: (input: StatusTransitionInput) => Promise<void>;
}

function parseStateComment(stateJson: string): string {
  if (!stateJson) return '';
  try {
    const parsed = JSON.parse(stateJson) as Record<string, unknown>;
    if (typeof parsed.Comment === 'string' && parsed.Comment.trim()) return parsed.Comment;
    if (typeof parsed.ProjectName === 'string') return `Project: ${parsed.ProjectName}`;
    return '';
  } catch {
    return '';
  }
}

export function StatusTransitionModal({
  open,
  entityType,
  entityId,
  entityLabel,
  currentStatus,
  currentEffectiveQuarter,
  history,
  onClose,
  onSubmit,
}: StatusTransitionModalProps) {
  const [newStatus, setNewStatus] = useState(currentStatus);
  const [effectiveQuarter, setEffectiveQuarter] = useState(currentEffectiveQuarter || '2026-Q4');
  const [recordType, setRecordType] = useState<'Transition' | 'Correction'>('Transition');
  const [supersedesId, setSupersedesId] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setNewStatus(currentStatus);
      setEffectiveQuarter(currentEffectiveQuarter || '2026-Q4');
      setRecordType('Transition');
      setSupersedesId('');
      setComment('');
      setError(null);
      setBusy(false);
    }
  }, [open, currentStatus, currentEffectiveQuarter]);

  const entityHistory = useMemo(
    () =>
      history
        .filter((h) => h.EntityType === entityType && h.EntityID === entityId)
        .sort((a, b) => b.RecordedSequence - a.RecordedSequence),
    [history, entityType, entityId],
  );

  const supersededIds = useMemo(
    () =>
      new Set(
        entityHistory
          .map((h) => h.SupersedesHistoryID)
          .filter((id) => Boolean(id && id.trim())),
      ),
    [entityHistory],
  );

  const requiresQuarter = useMemo(() => {
    if (entityType === 'Project') {
      return isProjectCancellationTransition(currentStatus, newStatus);
    }
    return isBomTransitionCrossingEligibility(currentStatus, newStatus);
  }, [entityType, currentStatus, newStatus]);

  const transitionHint = useMemo(() => {
    if (entityType === 'Project') {
      if (newStatus === 'Cancelled' && currentStatus !== 'Cancelled') {
        return 'Effective quarter marks the first excluded quarter ("Project Cancelled"). Existing BOM statuses and stored Run Rate / M/S values are preserved.';
      }
      if (currentStatus === 'Cancelled' && newStatus !== 'Cancelled') {
        return 'Resuming from Cancelled requires an Effective Quarter. Restored forecast cells will display an amber review warning.';
      }
      return 'Append-only transition recorded in STATUS_HISTORY. Latest RecordedSequence wins within the same quarter.';
    }
    if (isBomTransitionCrossingEligibility(currentStatus, newStatus)) {
      const nextEligible = isBomStatusEligible(newStatus);
      return nextEligible
        ? 'Inclusion transition: Effective Quarter is the first INCLUDED quarter for Market Share & SOM.'
        : 'Exclusion transition: Effective Quarter is the first EXCLUDED quarter. Stored Market Share values remain protected.';
    }
    return 'Same eligibility group transition. DesignStatusLastUpdated updates only if Design Status changes.';
  }, [entityType, currentStatus, newStatus]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const normQ = normalizeQuarter(effectiveQuarter);
    if (requiresQuarter && !normQ) {
      setError('Effective Quarter (YYYY-Q#) is required for this status transition.');
      return;
    }
    if (normQ && !isValidQuarter(normQ)) {
      setError('Enter a valid canonical quarter between 2022-Q1 and 2036-Q4 (YYYY-Q#).');
      return;
    }

    setBusy(true);
    try {
      await onSubmit({
        EntityType: entityType,
        EntityID: entityId,
        NewStatus: newStatus,
        EffectiveQuarter: normQ,
        RecordType: recordType as StatusHistoryRecordType,
        SupersedesHistoryID: recordType === 'Correction' ? supersedesId : '',
        Comment: comment.trim(),
      });
      onClose();
    } catch (err) {
      if (err instanceof DalValidationError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to save status transition.');
      }
    } finally {
      setBusy(false);
    }
  };

  const options =
    entityType === 'Project' ? PROJECT_LIFECYCLE_OPTIONS : DEVICE_DESIGN_STATUS_OPTIONS;

  return (
    <Modal
      open={open}
      title={
        entityType === 'Project'
          ? `Project Life Cycle & History (${entityId})`
          : `Device Design Status & History (${entityId})`
      }
      subtitle={entityLabel}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        <datalist id="skh-transition-quarter-options">
          {ALL_CANONICAL_QUARTERS.map((q) => (
            <option key={q} value={q} />
          ))}
        </datalist>

        <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-700">
              Record Status Transition
            </span>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <span>Current:</span>
              {entityType === 'Project' ? (
                <LifeCycleBadge value={currentStatus as ProjectLifeCycle} />
              ) : (
                <DesignStatusBadge value={currentStatus as DeviceDesignStatus} />
              )}
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="st-new-status" className="block text-[11px] font-medium text-slate-700">
                New Status <span className="text-red-500">*</span>
              </label>
              <select
                id="st-new-status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                {options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="st-eff-qtr" className="block text-[11px] font-medium text-slate-700">
                Effective Quarter {requiresQuarter && <span className="text-red-500">*</span>}
              </label>
              <input
                id="st-eff-qtr"
                list="skh-transition-quarter-options"
                placeholder="YYYY-Q#"
                value={effectiveQuarter}
                onChange={(e) => setEffectiveQuarter(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="st-rec-type" className="block text-[11px] font-medium text-slate-700">
                Record Type
              </label>
              <select
                id="st-rec-type"
                value={recordType}
                onChange={(e) =>
                  setRecordType(e.target.value as 'Transition' | 'Correction')
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                <option value="Transition">Transition</option>
                <option value="Correction">Correction</option>
              </select>
            </div>
          </div>

          {recordType === 'Correction' && entityHistory.length > 0 && (
            <div>
              <label htmlFor="st-supersede" className="block text-[11px] font-medium text-slate-700">
                Supersedes History Entry (optional)
              </label>
              <select
                id="st-supersede"
                value={supersedesId}
                onChange={(e) => setSupersedesId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                <option value="">None (append new correction)</option>
                {entityHistory.map((h) => (
                  <option key={h.HistoryID} value={h.HistoryID}>
                    {h.HistoryID} · Seq {h.RecordedSequence} · {h.PreviousStatus || '—'} → {h.NewStatus} ({h.EffectiveQuarter || '—'})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="st-comment" className="block text-[11px] font-medium text-slate-700">
              Note / Reason (stored in StateJSON)
            </label>
            <input
              id="st-comment"
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Optional transition rationale"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>

          <div
            className={`rounded-md border px-2.5 py-1.5 text-[11px] ${
              requiresQuarter
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            {transitionHint}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-400"
            >
              {busy ? 'Saving...' : 'Save Transition'}
            </button>
          </div>
        </form>

        {/* Append-only STATUS_HISTORY Timeline */}
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <History className="h-3.5 w-3.5 text-slate-500" />
            <span>Append-Only STATUS_HISTORY ({entityHistory.length})</span>
          </div>

          <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white grid-scroll">
            {entityHistory.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">
                No history rows recorded yet for {entityId}.
              </p>
            ) : (
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-2.5 py-1.5 whitespace-nowrap">HistoryID / Seq</th>
                    <th className="px-2 py-1.5 whitespace-nowrap">Type</th>
                    <th className="px-2 py-1.5 whitespace-nowrap">Transition</th>
                    <th className="px-2 py-1.5 whitespace-nowrap">Eff. Qtr</th>
                    <th className="px-2 py-1.5 whitespace-nowrap">Recorded (KST)</th>
                    <th className="px-2 py-1.5">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entityHistory.map((h) => {
                    const isSuperseded = supersededIds.has(h.HistoryID);
                    const note = parseStateComment(h.StateJSON);
                    return (
                      <tr
                        key={h.HistoryID}
                        className={isSuperseded ? 'bg-slate-50/70 text-slate-400 line-through' : 'bg-white'}
                      >
                        <td className="px-2.5 py-1.5 font-mono tabular-nums whitespace-nowrap">
                          {h.HistoryID}{' '}
                          <span className="text-[10px] text-slate-400">#{h.RecordedSequence}</span>
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <span className="font-medium">{h.RecordType}</span>
                          {isSuperseded && (
                            <span className="ml-1 text-[10px] text-amber-700 no-underline">(superseded)</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <span className="text-slate-500">{h.PreviousStatus || 'New'}</span>
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                            <span className="font-medium text-slate-900">{h.NewStatus}</span>
                          </span>
                        </td>
                        <td className="px-2 py-1.5 font-mono tabular-nums whitespace-nowrap">
                          {h.EffectiveQuarter || '—'}
                        </td>
                        <td className="px-2 py-1.5 font-mono tabular-nums whitespace-nowrap text-slate-500">
                          {formatKstDate(h.RecordedAt)}
                        </td>
                        <td className="px-2 py-1.5 text-slate-600 max-w-[180px] truncate" title={note}>
                          {note || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
