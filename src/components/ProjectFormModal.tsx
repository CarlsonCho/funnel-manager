import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Copy, Sparkles } from 'lucide-react';
import { Modal } from './ui/Modal';
import { LifeCycleBadge } from './ui/StatusIndicators';
import type {
  DramProcessNodeCode,
  ProjectInput,
  ProjectLifeCycle,
  ProjectRecord,
} from '../db/types';
import {
  DRAM_PROCESS_NODE_OPTIONS,
  PROJECT_LIFECYCLE_OPTIONS,
  buildClonedProjectInput,
  generateProjectName,
  getQuarterOptionsAroundYear,
  validateProjectInput,
} from '../utils/businessRules';
import { DalValidationError } from '../db/dal';

export type ProjectModalMode = 'create' | 'edit' | 'clone';

interface ProjectFormModalProps {
  open: boolean;
  mode: ProjectModalMode;
  sourceProject?: ProjectRecord | null;
  sourceBomCount?: number;
  nextProjectIdPreview: string;
  memoryGenerations: string[];
  moduleTypes: string[];
  onClose: () => void;
  onSubmit: (payload: {
    mode: ProjectModalMode;
    sourceProjectId?: string;
    input: ProjectInput;
    copyBom: boolean;
  }) => Promise<void>;
}

const EMPTY_INPUT: ProjectInput = {
  Customer: 'SK hynix',
  MemoryGeneration: 'DDR5',
  Speed: '',
  DRAMProcessNode: '',
  ModuleType: 'RDIMM',
  Platform: '',
  Remark: '',
  OriginalMPStart: '',
  CurrentMPStart: '',
  OriginalEOL: '',
  CurrentEOL: '',
  LifeCycle: 'Identified',
  LifeCycleEffectiveQuarter: '',
  ProjectComment: '',
};

export function ProjectFormModal({
  open,
  mode,
  sourceProject,
  sourceBomCount = 0,
  nextProjectIdPreview,
  memoryGenerations,
  moduleTypes,
  onClose,
  onSubmit,
}: ProjectFormModalProps) {
  const [form, setForm] = useState<ProjectInput>(EMPTY_INPUT);
  const [copyBom, setCopyBom] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const quarterOptions = useMemo(() => getQuarterOptionsAroundYear(), []);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setSubmitError(null);
    setBusy(false);

    if ((mode === 'edit' || mode === 'clone') && sourceProject) {
      setForm(buildClonedProjectInput(sourceProject));
      setCopyBom(mode === 'clone' && sourceBomCount > 0);
    } else {
      setForm({
        ...EMPTY_INPUT,
        MemoryGeneration: memoryGenerations[0] === 'DDR4' && memoryGenerations.includes('DDR5')
          ? 'DDR5'
          : memoryGenerations[0] ?? 'DDR5',
        ModuleType: moduleTypes.includes('RDIMM') ? 'RDIMM' : moduleTypes[0] ?? 'RDIMM',
      });
      setCopyBom(false);
    }
  }, [open, mode, sourceProject, sourceBomCount, memoryGenerations, moduleTypes]);

  const generatedName = useMemo(
    () =>
      generateProjectName({
        Customer: form.Customer,
        MemoryGeneration: form.MemoryGeneration,
        Speed: form.Speed,
        DRAMProcessNode: form.DRAMProcessNode,
        ModuleType: form.ModuleType,
        Remark: form.Remark,
      }),
    [
      form.Customer,
      form.MemoryGeneration,
      form.Speed,
      form.DRAMProcessNode,
      form.ModuleType,
      form.Remark,
    ],
  );

  const title =
    mode === 'create'
      ? 'New Project'
      : mode === 'edit'
        ? `Edit Project (${sourceProject?.ProjectID ?? ''})`
        : `Clone Project (${sourceProject?.ProjectID ?? ''})`;

  const subtitle =
    mode === 'clone'
      ? `Creates a new immutable ProjectID (${nextProjectIdPreview}) from ${sourceProject?.ProjectName ?? ''}`
      : mode === 'edit'
        ? 'ProjectID is immutable. ProjectName regenerates automatically from canonical fields.'
        : `Will be assigned immutable ID ${nextProjectIdPreview}.`;

  const updateField = <K extends keyof ProjectInput>(key: K, value: ProjectInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const validation = validateProjectInput(form);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setBusy(true);
    try {
      await onSubmit({
        mode,
        sourceProjectId: sourceProject?.ProjectID,
        input: form,
        copyBom: mode === 'clone' ? copyBom : false,
      });
      onClose();
    } catch (err) {
      if (err instanceof DalValidationError) {
        setErrors(err.fieldErrors);
        setSubmitError(err.message);
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Unable to save project.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title={title} subtitle={subtitle} onClose={onClose} maxWidthClass="max-w-3xl">
      <form onSubmit={handleFormSubmit} className="space-y-4">
        <datalist id="skh-quarter-options">
          {quarterOptions.map((q) => (
            <option key={q} value={q} />
          ))}
        </datalist>

        {/* Live auto-generated ProjectName preview */}
        <div className="rounded-md border border-blue-200 bg-blue-50/70 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-blue-900">
              Auto-Generated ProjectName Preview
            </span>
            <span className="font-mono text-[11px] text-blue-700">
              {mode === 'edit' ? sourceProject?.ProjectID : nextProjectIdPreview}
            </span>
          </div>
          <p className="mt-1 font-mono text-sm font-semibold text-slate-900 break-all">
            {generatedName || '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Format: Customer - MemoryGeneration - Speed - DRAMProcessNode (code only) - ModuleType - Remark. Excludes Platform and DRAM code name.
          </p>
        </div>

        {submitError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {submitError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="prj-customer" className="block text-[11px] font-medium text-slate-700">
              Customer <span className="text-red-500">*</span>
            </label>
            <input
              id="prj-customer"
              type="text"
              value={form.Customer}
              onChange={(e) => updateField('Customer', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            {errors.Customer && <p className="mt-1 text-[11px] text-red-600">{errors.Customer}</p>}
          </div>

          <div>
            <label htmlFor="prj-gen" className="block text-[11px] font-medium text-slate-700">
              Memory Generation <span className="text-red-500">*</span>
            </label>
            <select
              id="prj-gen"
              value={form.MemoryGeneration}
              onChange={(e) => updateField('MemoryGeneration', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            >
              <option value="">Select generation</option>
              {memoryGenerations.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            {errors.MemoryGeneration && (
              <p className="mt-1 text-[11px] text-red-600">{errors.MemoryGeneration}</p>
            )}
          </div>

          <div>
            <label htmlFor="prj-speed" className="block text-[11px] font-medium text-slate-700">
              Speed (MT/s) <span className="text-red-500">*</span>
            </label>
            <input
              id="prj-speed"
              type="text"
              inputMode="numeric"
              placeholder="e.g. 8000"
              value={form.Speed}
              onChange={(e) => updateField('Speed', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            {errors.Speed && <p className="mt-1 text-[11px] text-red-600">{errors.Speed}</p>}
          </div>

          <div>
            <label htmlFor="prj-node" className="block text-[11px] font-medium text-slate-700">
              DRAM Process Node
            </label>
            <select
              id="prj-node"
              value={form.DRAMProcessNode}
              onChange={(e) =>
                updateField('DRAMProcessNode', e.target.value as DramProcessNodeCode)
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            >
              <option value="">(Blank / Optional)</option>
              {DRAM_PROCESS_NODE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
            {errors.DRAMProcessNode && (
              <p className="mt-1 text-[11px] text-red-600">{errors.DRAMProcessNode}</p>
            )}
          </div>

          <div>
            <label htmlFor="prj-module" className="block text-[11px] font-medium text-slate-700">
              Module Type <span className="text-red-500">*</span>
            </label>
            <select
              id="prj-module"
              value={form.ModuleType}
              onChange={(e) => updateField('ModuleType', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            >
              <option value="">Select module type</option>
              {moduleTypes.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            {errors.ModuleType && (
              <p className="mt-1 text-[11px] text-red-600">{errors.ModuleType}</p>
            )}
          </div>

          <div>
            <label htmlFor="prj-remark" className="block text-[11px] font-medium text-slate-700">
              Remark (Main / Sub)
            </label>
            <input
              id="prj-remark"
              type="text"
              placeholder="e.g. Main, Sub"
              value={form.Remark}
              onChange={(e) => updateField('Remark', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="prj-platform" className="block text-[11px] font-medium text-slate-700">
              Platform <span className="text-slate-400 font-normal">(not in ProjectName)</span>
            </label>
            <input
              id="prj-platform"
              type="text"
              placeholder="e.g. Venice, Oak Stream"
              value={form.Platform}
              onChange={(e) => updateField('Platform', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="prj-lifecycle" className="block text-[11px] font-medium text-slate-700">
              Life Cycle <span className="text-red-500">*</span>
            </label>
            <select
              id="prj-lifecycle"
              value={form.LifeCycle}
              onChange={(e) => updateField('LifeCycle', e.target.value as ProjectLifeCycle)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            >
              {PROJECT_LIFECYCLE_OPTIONS.map((lc) => (
                <option key={lc} value={lc}>
                  {lc}
                </option>
              ))}
            </select>
            <div className="mt-1.5">
              <LifeCycleBadge value={form.LifeCycle} />
            </div>
          </div>

          <div>
            <label htmlFor="prj-lc-quarter" className="block text-[11px] font-medium text-slate-700">
              Life Cycle Effective Qtr
            </label>
            <input
              id="prj-lc-quarter"
              list="skh-quarter-options"
              placeholder="YYYY-Q#"
              value={form.LifeCycleEffectiveQuarter}
              onChange={(e) => updateField('LifeCycleEffectiveQuarter', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            {errors.LifeCycleEffectiveQuarter && (
              <p className="mt-1 text-[11px] text-red-600">{errors.LifeCycleEffectiveQuarter}</p>
            )}
          </div>
        </div>

        <div className="border-t border-slate-100 pt-3">
          <p className="mb-2 text-[11px] font-semibold text-slate-700">
            Schedule Quarters (Canonical YYYY-Q#)
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ['OriginalMPStart', 'Original MP Start'],
                ['CurrentMPStart', 'Current MP Start'],
                ['OriginalEOL', 'Original EOL'],
                ['CurrentEOL', 'Current EOL'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label htmlFor={`prj-${key}`} className="block text-[11px] font-medium text-slate-600">
                  {label}
                </label>
                <input
                  id={`prj-${key}`}
                  list="skh-quarter-options"
                  placeholder="2026-Q3"
                  value={form[key]}
                  onChange={(e) => updateField(key, e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
                {errors[key] && <p className="mt-1 text-[11px] text-red-600">{errors[key]}</p>}
              </div>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="prj-comment" className="block text-[11px] font-medium text-slate-700">
            Project Comment
          </label>
          <textarea
            id="prj-comment"
            rows={2}
            value={form.ProjectComment}
            onChange={(e) => updateField('ProjectComment', e.target.value)}
            placeholder="Optional context, qualification notes, or key customer milestones"
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
        </div>

        {mode === 'clone' && (
          <label className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={copyBom}
              onChange={(e) => setCopyBom(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-blue-700"
            />
            <div>
              <span className="font-semibold">Copy BOM ({sourceBomCount} part{sourceBomCount === 1 ? '' : 's'})</span>
              <p className="mt-0.5 text-[11px] text-slate-600">
                Creates new BOMIDs linked to existing PartIDs, copies QtyPerModule and ComponentDemandGroup, and resets DesignStatus to <span className="font-medium">&quot;Not Started&quot;</span>. Run Rate, Market Share, and history are never copied.
              </p>
            </div>
          </label>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-400 whitespace-nowrap"
          >
            {mode === 'clone' ? (
              <Copy className="h-3.5 w-3.5" />
            ) : mode === 'create' ? (
              <Sparkles className="h-3.5 w-3.5" />
            ) : null}
            <span>
              {busy
                ? 'Saving...'
                : mode === 'create'
                  ? 'Create Project'
                  : mode === 'edit'
                    ? 'Save Changes'
                    : 'Clone Project'}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
