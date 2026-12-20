import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Pencil,
  Copy,
  Trash2,
  Plus,
  Filter,
  RotateCcw,
  Cpu,
  History,
} from 'lucide-react';
import type {
  DatabaseSnapshot,
  DeviceDesignStatus,
  PartRecord,
  ProjectBomInput,
  ProjectBomRecord,
  ProjectRecord,
  SnapshotRecord,
  StatusHistoryEntityType,
  StatusTransitionInput,
  VendorRecord,
} from '../db/types';
import {
  DEVICE_DESIGN_STATUS_OPTIONS,
  DEVICE_DESIGN_STATUS_STYLES,
  deriveDefaultDemandGroup,
  deriveProjectMpEolFromRunRates,
  formatDramProcessNodeDisplay,
  formatKstDate,
  formatQuarterDisplay,
  getQuarterOptionsAroundYear,
  validateBomInput,
} from '../utils/businessRules';
import { DalValidationError } from '../db/dal';
import { Modal } from './ui/Modal';
import { StatusTransitionModal } from './StatusTransitionModal';
import { MarketSharePanel } from './MarketSharePanel';
import {
  DesignStatusBadge,
  LifeCycleBadge,
  RambusBadge,
} from './ui/StatusIndicators';

interface ProjectDetailViewProps {
  snapshot: DatabaseSnapshot;
  activeSnapshot: SnapshotRecord | null;
  project: ProjectRecord;
  allProjects: ProjectRecord[];
  bomItems: ProjectBomRecord[];
  allBomItems: ProjectBomRecord[];
  vendors: VendorRecord[];
  parts: PartRecord[];
  componentTypes: string[];
  onBack: () => void;
  onEditProject: (project: ProjectRecord) => void;
  onCloneProject: (project: ProjectRecord) => void;
  onDeleteProject: (project: ProjectRecord) => void;
  onSaveBomItem: (bomId: string | null, input: ProjectBomInput) => Promise<void>;
  onDeleteBomItem: (item: ProjectBomRecord, partLabel: string) => void;
  onTransitionStatus: (input: StatusTransitionInput) => Promise<void>;
  onEnsureSnapshot: () => Promise<SnapshotRecord>;
  onUpsertMarketShare: (params: {
    SnapshotID: string;
    BOMID: string;
    ProductionPeriod: string;
    MarketShare: number | null;
    Comment?: string;
  }) => Promise<void>;
  onNavigateToParts: () => void;
}

export function ProjectDetailView({
  snapshot,
  activeSnapshot,
  project,
  allProjects,
  bomItems,
  allBomItems,
  vendors,
  parts,
  componentTypes,
  onBack,
  onEditProject,
  onCloneProject,
  onDeleteProject,
  onSaveBomItem,
  onDeleteBomItem,
  onTransitionStatus,
  onEnsureSnapshot,
  onUpsertMarketShare,
  onNavigateToParts,
}: ProjectDetailViewProps) {
  const [detailTab, setDetailTab] = useState<'bom' | 'market-share'>('bom');
  const [transitionModal, setTransitionModal] = useState<{
    open: boolean;
    entityType: StatusHistoryEntityType;
    entityId: string;
    entityLabel: string;
    currentStatus: string;
    currentEffectiveQuarter: string;
  }>({
    open: false,
    entityType: 'Project',
    entityId: project.ProjectID,
    entityLabel: project.ProjectName,
    currentStatus: project.LifeCycle,
    currentEffectiveQuarter: project.LifeCycleEffectiveQuarter,
  });

  const [compFilter, setCompFilter] = useState('');
  const [familyFilter, setFamilyFilter] = useState('');
  const [vendorFilter, setVendorFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<DeviceDesignStatus | ''>('');

  const [bomModalOpen, setBomModalOpen] = useState(false);
  const [editingBom, setEditingBom] = useState<ProjectBomRecord | null>(null);
  const [form, setForm] = useState<ProjectBomInput>({
    ProjectID: project.ProjectID,
    PartID: '',
    ComponentDemandGroup: '',
    QtyPerModule: 1,
    DesignStatus: 'Not Started',
    DesignStatusEffectiveQuarter: '',
    DeviceComment: '',
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const quarterOptions = useMemo(() => getQuarterOptionsAroundYear(), []);

  const vendorById = useMemo(
    () => new Map(vendors.map((v) => [v.VendorID, v])),
    [vendors],
  );
  const partById = useMemo(
    () => new Map(parts.map((p) => [p.PartID, p])),
    [parts],
  );

  const enrichedBom = useMemo(() => {
    return bomItems.map((bom) => {
      const part = partById.get(bom.PartID);
      const vendor = part ? vendorById.get(part.VendorID) : undefined;
      return { bom, part, vendor };
    });
  }, [bomItems, partById, vendorById]);

  const deviceFamilyOptions = useMemo(() => {
    const set = new Set<string>();
    for (const row of enrichedBom) {
      if (row.part?.DeviceFamily) set.add(row.part.DeviceFamily);
    }
    return Array.from(set).sort();
  }, [enrichedBom]);

  const filteredBom = useMemo(() => {
    return enrichedBom
      .filter(({ bom, part, vendor }) => {
        if (compFilter && part?.ComponentType !== compFilter) return false;
        if (familyFilter && part?.DeviceFamily !== familyFilter) return false;
        if (vendorFilter && vendor?.VendorID !== vendorFilter) return false;
        if (statusFilter && bom.DesignStatus !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const compA = a.part?.ComponentType ?? '';
        const compB = b.part?.ComponentType ?? '';
        const cmp = compA.localeCompare(compB);
        if (cmp !== 0) return cmp;
        const ramA = a.vendor?.IsRambus ? 0 : 1;
        const ramB = b.vendor?.IsRambus ? 0 : 1;
        if (ramA !== ramB) return ramA - ramB;
        return (a.part?.PartNumber ?? '').localeCompare(b.part?.PartNumber ?? '');
      });
  }, [enrichedBom, compFilter, familyFilter, vendorFilter, statusFilter]);

  const hasBomFilters = Boolean(compFilter || familyFilter || vendorFilter || statusFilter);

  useEffect(() => {
    setForm((prev) => ({ ...prev, ProjectID: project.ProjectID }));
  }, [project.ProjectID]);

  const openAddBom = () => {
    setEditingBom(null);
    setForm({
      ProjectID: project.ProjectID,
      PartID: '',
      ComponentDemandGroup: '',
      QtyPerModule: 1,
      DesignStatus: 'Not Started',
      DesignStatusEffectiveQuarter: '',
      DeviceComment: '',
    });
    setFormErrors({});
    setSubmitError(null);
    setBomModalOpen(true);
  };

  const openEditBom = (bom: ProjectBomRecord) => {
    setEditingBom(bom);
    setForm({
      ProjectID: bom.ProjectID,
      PartID: bom.PartID,
      ComponentDemandGroup: bom.ComponentDemandGroup,
      QtyPerModule: bom.QtyPerModule,
      DesignStatus: bom.DesignStatus,
      DesignStatusEffectiveQuarter: bom.DesignStatusEffectiveQuarter,
      DeviceComment: bom.DeviceComment,
    });
    setFormErrors({});
    setSubmitError(null);
    setBomModalOpen(true);
  };

  const handleSelectPart = (partId: string) => {
    const part = partById.get(partId);
    setForm((prev) => ({
      ...prev,
      PartID: partId,
      ComponentDemandGroup:
        prev.ComponentDemandGroup || (part ? deriveDefaultDemandGroup(part.ComponentType) : ''),
    }));
    if (formErrors.PartID) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next.PartID;
        return next;
      });
    }
  };

  const handleSubmitBom = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const validation = validateBomInput(
      form,
      allBomItems,
      allProjects,
      parts,
      editingBom?.BOMID,
    );
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }

    setBusy(true);
    try {
      await onSaveBomItem(editingBom?.BOMID ?? null, form);
      setBomModalOpen(false);
    } catch (err) {
      if (err instanceof DalValidationError) {
        setFormErrors(err.fieldErrors);
        setSubmitError(err.message);
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Unable to save BOM line.');
      }
    } finally {
      setBusy(false);
    }
  };

  const openProjectTransition = () => {
    setTransitionModal({
      open: true,
      entityType: 'Project',
      entityId: project.ProjectID,
      entityLabel: project.ProjectName,
      currentStatus: project.LifeCycle,
      currentEffectiveQuarter: project.LifeCycleEffectiveQuarter,
    });
  };

  const openBomTransition = (bom: ProjectBomRecord, partLabel: string) => {
    setTransitionModal({
      open: true,
      entityType: 'BOM',
      entityId: bom.BOMID,
      entityLabel: `${partLabel} (${project.ProjectName})`,
      currentStatus: bom.DesignStatus,
      currentEffectiveQuarter: bom.DesignStatusEffectiveQuarter,
    });
  };

  const rambusCount = enrichedBom.filter((r) => r.vendor?.IsRambus).length;

  return (
    <div className="flex flex-col gap-4">
      <datalist id="skh-bom-quarter-options">
        {quarterOptions.map((q) => (
          <option key={q} value={q} />
        ))}
      </datalist>

      {/* Breadcrumb + Top Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Projects</span>
            </button>
            <span aria-hidden="true">/</span>
            <span className="font-mono text-[11px] tabular-nums">{project.ProjectID}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-lg font-bold tracking-tight text-slate-900 break-all">
              {project.ProjectName}
            </h1>
            <LifeCycleBadge value={project.LifeCycle} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openProjectTransition}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-50 whitespace-nowrap"
          >
            <History className="h-3.5 w-3.5 text-blue-700" />
            <span>Life Cycle / History</span>
          </button>
          <button
            type="button"
            onClick={() => onEditProject(project)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Pencil className="h-3.5 w-3.5 text-slate-500" />
            <span>Edit Project</span>
          </button>
          <button
            type="button"
            onClick={() => onCloneProject(project)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Copy className="h-3.5 w-3.5 text-slate-500" />
            <span>Clone</span>
          </button>
          <button
            type="button"
            onClick={() => onDeleteProject(project)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {/* Compact Metadata Strip */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="grid grid-cols-2 divide-y divide-slate-100 sm:grid-cols-4 lg:grid-cols-6 sm:divide-y-0">
          {[
            { label: 'Customer', value: project.Customer },
            { label: 'Generation / Module', value: `${project.MemoryGeneration} / ${project.ModuleType}` },
            { label: 'Speed', value: `${project.Speed} MT/s`, mono: true },
            {
              label: 'DRAM Process Node',
              value: project.DRAMProcessNode
                ? formatDramProcessNodeDisplay(project.DRAMProcessNode)
                : '—',
            },
            { label: 'Remark', value: project.Remark || '—' },
            { label: 'Platform', value: project.Platform || '—' },
          ].map((item) => (
            <div key={item.label} className="px-3.5 py-2.5 border-r border-slate-100 last:border-r-0">
              <p className="text-[10px] font-medium text-slate-400">{item.label}</p>
              <p
                className={`mt-0.5 text-xs font-medium text-slate-900 truncate ${
                  item.mono ? 'font-mono tabular-nums' : ''
                }`}
              >
                {item.value}
              </p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-0 border-t border-slate-100 bg-slate-50/60 sm:grid-cols-4 lg:grid-cols-6">
          {(() => {
            const derived = deriveProjectMpEolFromRunRates(
              project,
              snapshot.runRates,
              activeSnapshot?.SnapshotID ?? null,
            );
            return [
              { label: 'Original MP Start', value: formatQuarterDisplay(project.OriginalMPStart) || '—' },
              {
                label: derived.isDerivedFromRunRate ? 'Current MP Start (RR)' : 'Current MP Start',
                value: formatQuarterDisplay(derived.mpStart) || '—',
              },
              { label: 'Original EOL', value: formatQuarterDisplay(project.OriginalEOL) || '—' },
              {
                label: derived.isDerivedFromRunRate ? 'Current EOL (RR)' : 'Current EOL',
                value: formatQuarterDisplay(derived.eol) || '—',
              },
              { label: 'LC Effective Qtr', value: formatQuarterDisplay(project.LifeCycleEffectiveQuarter) || '—' },
              {
                label: 'Updated (KST) / Ver',
                value: `${formatKstDate(project.UpdatedAt)} · v${project.RecordVersion}`,
              },
            ];
          })().map((item) => (
            <div key={item.label} className="px-3.5 py-2 border-r border-slate-100 last:border-r-0">
              <p className="text-[10px] font-medium text-slate-400">{item.label}</p>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-700 truncate">
                {item.value}
              </p>
            </div>
          ))}
        </div>

        {project.ProjectComment && (
          <div className="border-t border-slate-100 px-3.5 py-2 text-xs text-slate-600">
            <span className="font-medium text-slate-700">Comment: </span>
            {project.ProjectComment}
          </div>
        )}
      </div>

      {/* Detail Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setDetailTab('bom')}
          className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            detailTab === 'bom'
              ? 'border-blue-700 text-blue-800'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Project BOM ({bomItems.length})
        </button>
        <button
          type="button"
          onClick={() => setDetailTab('market-share')}
          className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            detailTab === 'market-share'
              ? 'border-blue-700 text-blue-800'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Market Share &amp; Funnel
        </button>
      </div>

      {detailTab === 'market-share' ? (
        <MarketSharePanel
          snapshot={snapshot}
          activeSnapshotId={activeSnapshot?.SnapshotID ?? '__NONE__'}
          lockedProjectId={project.ProjectID}
          onUpsertMarketShare={async (params) => {
            const snapId = activeSnapshot ? activeSnapshot.SnapshotID : (await onEnsureSnapshot()).SnapshotID;
            await onUpsertMarketShare({ ...params, SnapshotID: snapId });
          }}
        />
      ) : (
      /* Project BOM Section */
      <section className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Project BOM</h2>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums">
              {filteredBom.length} of {bomItems.length} part line(s) · {rambusCount} Rambus
            </p>
          </div>

          <button
            type="button"
            onClick={openAddBom}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add BOM Part</span>
          </button>
        </div>

        {/* Inline BOM filter bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 pr-1">
            <Filter className="h-3.5 w-3.5" />
            <span>BOM Filters</span>
          </div>

          <select
            value={compFilter}
            onChange={(e) => setCompFilter(e.target.value)}
            aria-label="Filter BOM by Component Type"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="">All Component Types</option>
            {componentTypes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={familyFilter}
            onChange={(e) => setFamilyFilter(e.target.value)}
            aria-label="Filter BOM by Device Family"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="">All Device Families</option>
            {deviceFamilyOptions.map((fam) => (
              <option key={fam} value={fam}>
                {fam}
              </option>
            ))}
          </select>

          <select
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            aria-label="Filter BOM by Vendor"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="">All Vendors</option>
            {vendors.map((v) => (
              <option key={v.VendorID} value={v.VendorID}>
                {v.VendorName}{v.IsRambus ? ' (Rambus)' : ''}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as DeviceDesignStatus | '')}
            aria-label="Filter BOM by Design Status"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="">All Design Statuses</option>
            {DEVICE_DESIGN_STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {hasBomFilters && (
            <button
              type="button"
              onClick={() => {
                setCompFilter('');
                setFamilyFilter('');
                setVendorFilter('');
                setStatusFilter('');
              }}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* BOM Grid */}
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="max-h-[520px] overflow-auto grid-scroll">
            <table className="w-full min-w-[940px] border-collapse text-left text-[11.5px]">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-2.5 py-2 whitespace-nowrap">BOMID</th>
                  <th className="px-2 py-2 whitespace-nowrap">Comp.</th>
                  <th className="px-2 py-2 whitespace-nowrap">Vendor</th>
                  <th className="px-2 py-2 whitespace-nowrap">Part Number</th>
                  <th className="px-2 py-2 whitespace-nowrap">Device Family</th>
                  <th className="px-2 py-2 whitespace-nowrap">Demand Grp</th>
                  <th className="px-2 py-2 text-right whitespace-nowrap">Qty</th>
                  <th className="px-2 py-2 whitespace-nowrap">Design Status</th>
                  <th className="px-2 py-2 whitespace-nowrap">Eff. Qtr</th>
                  <th className="px-2 py-2 whitespace-nowrap">Updated (KST)</th>
                  <th className="px-2 py-2 whitespace-nowrap">Comment</th>
                  <th className="px-2 py-2 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bomItems.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-12 text-center">
                      <Cpu className="mx-auto h-6 w-6 text-slate-300" />
                      <p className="mt-2 text-xs font-medium text-slate-700">
                        No BOM parts assigned to this project yet
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {parts.length === 0
                          ? 'Add vendors and parts in Vendors & Parts first, then link them here.'
                          : 'Click "Add BOM Part" to assign components and track Design Status.'}
                      </p>
                      <div className="mt-3 flex justify-center gap-2">
                        {parts.length === 0 ? (
                          <button
                            type="button"
                            onClick={onNavigateToParts}
                            className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                          >
                            Go to Vendors &amp; Parts
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={openAddBom}
                            className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                          >
                            Add First BOM Part
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : filteredBom.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-8 text-center text-xs text-slate-500">
                      No BOM items match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredBom.map(({ bom, part, vendor }) => {
                    const statusStyle =
                      DEVICE_DESIGN_STATUS_STYLES[bom.DesignStatus] ??
                      DEVICE_DESIGN_STATUS_STYLES['Not Started'];
                    return (
                    <tr
                      key={bom.BOMID}
                      className={`transition-colors hover:bg-slate-50 ${
                        vendor?.IsRambus ? 'bg-blue-50/20' : 'bg-white'
                      }`}
                    >
                      <td className="px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-slate-500 whitespace-nowrap">
                        {bom.BOMID}
                      </td>
                      <td className="px-2 py-2 font-medium text-slate-800 whitespace-nowrap">
                        {part?.ComponentType ?? '—'}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-slate-700">
                        {vendor?.VendorName ?? '—'}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-medium text-slate-900">
                            {part?.PartNumber ?? bom.PartID}
                          </span>
                          {vendor?.IsRambus && <RambusBadge />}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-slate-600 whitespace-nowrap max-w-[120px] truncate" title={part?.DeviceFamily}>
                        {part?.DeviceFamily || <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-2 py-2 text-slate-700 whitespace-nowrap">
                        {bom.ComponentDemandGroup || <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-[11px] tabular-nums text-slate-900 whitespace-nowrap">
                        {bom.QtyPerModule}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openBomTransition(bom, part?.PartNumber ?? bom.BOMID)}
                          title="Change Design Status / View History"
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-85 ${statusStyle.bgClass} ${statusStyle.textClass} ${statusStyle.borderClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full shrink-0 ${statusStyle.dotClass}`}
                            aria-hidden="true"
                          />
                          <span>{bom.DesignStatus}</span>
                        </button>
                      </td>
                      <td className="px-2 py-2 font-mono text-[10.5px] tabular-nums text-slate-600 whitespace-nowrap">
                        {formatQuarterDisplay(bom.DesignStatusEffectiveQuarter) || <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-2 py-2 font-mono text-[10.5px] tabular-nums text-slate-500 whitespace-nowrap">
                        {formatKstDate(bom.DesignStatusLastUpdated)}
                      </td>
                      <td className="px-2 py-2 max-w-[140px] truncate text-slate-600" title={bom.DeviceComment}>
                        {bom.DeviceComment || <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-2 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-0">
                          <button
                            type="button"
                            onClick={() => openEditBom(bom)}
                            aria-label={`Edit BOM line ${part?.PartNumber ?? bom.BOMID}`}
                            title="Edit"
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onDeleteBomItem(bom, part?.PartNumber ?? bom.BOMID)
                            }
                            aria-label={`Delete BOM line ${part?.PartNumber ?? bom.BOMID}`}
                            title="Delete"
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      )}

      {/* Status Transition & Append-Only History Modal */}
      <StatusTransitionModal
        open={transitionModal.open}
        entityType={transitionModal.entityType}
        entityId={transitionModal.entityId}
        entityLabel={transitionModal.entityLabel}
        currentStatus={transitionModal.currentStatus}
        currentEffectiveQuarter={transitionModal.currentEffectiveQuarter}
        history={snapshot.statusHistory}
        onClose={() => setTransitionModal((prev) => ({ ...prev, open: false }))}
        onSubmit={onTransitionStatus}
      />

      {/* Add / Edit BOM Part Modal */}
      <Modal
        open={bomModalOpen}
        title={editingBom ? `Edit BOM Line (${editingBom.BOMID})` : 'Add BOM Part'}
        subtitle={`Project: ${project.ProjectName}`}
        onClose={() => setBomModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSubmitBom} className="space-y-3.5">
          {submitError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {submitError}
            </div>
          )}

          <div>
            <label htmlFor="bom-part" className="block text-[11px] font-medium text-slate-700">
              Part <span className="text-red-500">*</span>
            </label>
            <select
              id="bom-part"
              value={form.PartID}
              onChange={(e) => handleSelectPart(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            >
              <option value="">Select part from Part Master</option>
              {parts.map((pt) => {
                const v = vendorById.get(pt.VendorID);
                return (
                  <option key={pt.PartID} value={pt.PartID}>
                    {pt.ComponentType} · {v?.VendorName ?? pt.VendorID}
                    {v?.IsRambus ? ' [Rambus]' : ''} · {pt.PartNumber}
                  </option>
                );
              })}
            </select>
            {formErrors.PartID && (
              <p className="mt-1 text-[11px] text-red-600">{formErrors.PartID}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="bom-group" className="block text-[11px] font-medium text-slate-700">
                Component Demand Group
              </label>
              <input
                id="bom-group"
                type="text"
                value={form.ComponentDemandGroup}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, ComponentDemandGroup: e.target.value }))
                }
                placeholder="e.g. RCD, PMIC, MDB"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="bom-qty" className="block text-[11px] font-medium text-slate-700">
                Qty Per Module <span className="text-red-500">*</span>
              </label>
              <input
                id="bom-qty"
                type="number"
                min="0.01"
                step="any"
                value={form.QtyPerModule}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    QtyPerModule: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
              {formErrors.QtyPerModule && (
                <p className="mt-1 text-[11px] text-red-600">{formErrors.QtyPerModule}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="bom-status" className="block text-[11px] font-medium text-slate-700">
                Design Status <span className="text-red-500">*</span>
              </label>
              <select
                id="bom-status"
                value={form.DesignStatus}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    DesignStatus: e.target.value as DeviceDesignStatus,
                  }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                {DEVICE_DESIGN_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <div className="mt-1.5">
                <DesignStatusBadge value={form.DesignStatus} />
              </div>
            </div>

            <div>
              <label htmlFor="bom-quarter" className="block text-[11px] font-medium text-slate-700">
                Effective Quarter
              </label>
              <input
                id="bom-quarter"
                list="skh-bom-quarter-options"
                placeholder="YYYY-Q#"
                value={form.DesignStatusEffectiveQuarter}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    DesignStatusEffectiveQuarter: e.target.value,
                  }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
              {formErrors.DesignStatusEffectiveQuarter && (
                <p className="mt-1 text-[11px] text-red-600">
                  {formErrors.DesignStatusEffectiveQuarter}
                </p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="bom-comment" className="block text-[11px] font-medium text-slate-700">
              Device Comment
            </label>
            <textarea
              id="bom-comment"
              rows={2}
              value={form.DeviceComment}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, DeviceComment: e.target.value }))
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setBomModalOpen(false)}
              className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-400"
            >
              {busy ? 'Saving...' : editingBom ? 'Save Changes' : 'Add to BOM'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
