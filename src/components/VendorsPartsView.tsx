import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Building2,
  Cpu,
  SlidersHorizontal,
  Filter,
  RotateCcw,
} from 'lucide-react';
import type {
  PartInput,
  PartRecord,
  ProjectBomRecord,
  ReferenceCategory,
  ReferenceDataRecord,
  VendorInput,
  VendorRecord,
} from '../db/types';
import {
  DRAM_PROCESS_NODE_OPTIONS,
  formatKstDate,
  validatePartInput,
  validateVendorInput,
} from '../utils/businessRules';
import { DalValidationError } from '../db/dal';
import { Modal } from './ui/Modal';
import { RambusBadge } from './ui/StatusIndicators';

export type VendorsPartsTab = 'vendors' | 'parts' | 'reference';

interface VendorsPartsViewProps {
  activeTab: VendorsPartsTab;
  onTabChange: (tab: VendorsPartsTab) => void;
  highlightedId?: string | null;
  vendors: VendorRecord[];
  parts: PartRecord[];
  projectBom: ProjectBomRecord[];
  referenceData: ReferenceDataRecord[];
  componentTypes: string[];
  onSaveVendor: (vendorId: string | null, input: VendorInput) => Promise<void>;
  onDeleteVendor: (vendor: VendorRecord) => void;
  onSavePart: (partId: string | null, input: PartInput) => Promise<void>;
  onDeletePart: (part: PartRecord) => void;
  onAddReference: (category: ReferenceCategory, code: string) => Promise<void>;
  onRemoveReference: (category: ReferenceCategory, code: string) => Promise<void>;
}

export function VendorsPartsView({
  activeTab,
  onTabChange,
  highlightedId,
  vendors,
  parts,
  projectBom,
  referenceData,
  componentTypes,
  onSaveVendor,
  onDeleteVendor,
  onSavePart,
  onDeletePart,
  onAddReference,
  onRemoveReference,
}: VendorsPartsViewProps) {
  // Vendor state
  const [vendorSearch, setVendorSearch] = useState('');
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<VendorRecord | null>(null);
  const [vendorForm, setVendorForm] = useState<VendorInput>({
    VendorName: '',
    IsRambus: false,
    VendorComment: '',
  });
  const [vendorErrors, setVendorErrors] = useState<Record<string, string>>({});
  const [vendorSubmitError, setVendorSubmitError] = useState<string | null>(null);
  const [vendorBusy, setVendorBusy] = useState(false);

  // Part state
  const [partSearch, setPartSearch] = useState('');
  const [partVendorFilter, setPartVendorFilter] = useState('');
  const [partCompFilter, setPartCompFilter] = useState('');
  const [rambusOnly, setRambusOnly] = useState(false);
  const [partModalOpen, setPartModalOpen] = useState(false);
  const [editingPart, setEditingPart] = useState<PartRecord | null>(null);
  const [partForm, setPartForm] = useState<PartInput>({
    VendorID: '',
    PartNumber: '',
    ComponentType: componentTypes[0] ?? 'RCD',
    DeviceFamily: '',
    PartComment: '',
  });
  const [partErrors, setPartErrors] = useState<Record<string, string>>({});
  const [partSubmitError, setPartSubmitError] = useState<string | null>(null);
  const [partBusy, setPartBusy] = useState(false);

  // Reference Data add state
  const [newRefValues, setNewRefValues] = useState<Record<string, string>>({
    MemoryGeneration: '',
    ModuleType: '',
    ComponentType: '',
  });
  const [refError, setRefError] = useState<string | null>(null);

  const vendorById = useMemo(
    () => new Map(vendors.map((v) => [v.VendorID, v])),
    [vendors],
  );

  const partCountByVendor = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of parts) {
      map.set(p.VendorID, (map.get(p.VendorID) ?? 0) + 1);
    }
    return map;
  }, [parts]);

  const bomCountByPart = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of projectBom) {
      map.set(b.PartID, (map.get(b.PartID) ?? 0) + 1);
    }
    return map;
  }, [projectBom]);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    return [...vendors]
      .filter((v) => {
        if (!q) return true;
        return (
          v.VendorID.toLowerCase().includes(q) ||
          v.VendorName.toLowerCase().includes(q) ||
          v.VendorComment.toLowerCase().includes(q) ||
          (q === 'rambus' && v.IsRambus)
        );
      })
      .sort((a, b) => {
        if (a.IsRambus !== b.IsRambus) return a.IsRambus ? -1 : 1;
        return a.VendorName.localeCompare(b.VendorName);
      });
  }, [vendors, vendorSearch]);

  const filteredParts = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    return [...parts]
      .filter((p) => {
        const vendor = vendorById.get(p.VendorID);
        if (partVendorFilter && p.VendorID !== partVendorFilter) return false;
        if (partCompFilter && p.ComponentType !== partCompFilter) return false;
        if (rambusOnly && !vendor?.IsRambus) return false;
        if (q) {
          const hit =
            p.PartID.toLowerCase().includes(q) ||
            p.PartNumber.toLowerCase().includes(q) ||
            p.ComponentType.toLowerCase().includes(q) ||
            p.DeviceFamily.toLowerCase().includes(q) ||
            p.PartComment.toLowerCase().includes(q) ||
            (vendor?.VendorName.toLowerCase().includes(q) ?? false);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const cmp = a.ComponentType.localeCompare(b.ComponentType);
        if (cmp !== 0) return cmp;
        const va = vendorById.get(a.VendorID);
        const vb = vendorById.get(b.VendorID);
        if ((va?.IsRambus ?? false) !== (vb?.IsRambus ?? false)) {
          return va?.IsRambus ? -1 : 1;
        }
        return a.PartNumber.localeCompare(b.PartNumber);
      });
  }, [parts, partSearch, partVendorFilter, partCompFilter, rambusOnly, vendorById]);

  useEffect(() => {
    if (highlightedId) {
      // Clear filters when jumping from global search so the item is visible
      setVendorSearch('');
      setPartSearch('');
      setPartVendorFilter('');
      setPartCompFilter('');
      setRambusOnly(false);
    }
  }, [highlightedId]);

  // Vendor CRUD handlers
  const openCreateVendor = () => {
    setEditingVendor(null);
    setVendorForm({ VendorName: '', IsRambus: false, VendorComment: '' });
    setVendorErrors({});
    setVendorSubmitError(null);
    setVendorModalOpen(true);
  };

  const openEditVendor = (v: VendorRecord) => {
    setEditingVendor(v);
    setVendorForm({
      VendorName: v.VendorName,
      IsRambus: v.IsRambus,
      VendorComment: v.VendorComment,
    });
    setVendorErrors({});
    setVendorSubmitError(null);
    setVendorModalOpen(true);
  };

  const handleVendorSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setVendorSubmitError(null);
    const validation = validateVendorInput(vendorForm, vendors, editingVendor?.VendorID);
    if (!validation.valid) {
      setVendorErrors(validation.errors);
      return;
    }
    setVendorBusy(true);
    try {
      await onSaveVendor(editingVendor?.VendorID ?? null, vendorForm);
      setVendorModalOpen(false);
    } catch (err) {
      if (err instanceof DalValidationError) {
        setVendorErrors(err.fieldErrors);
        setVendorSubmitError(err.message);
      } else {
        setVendorSubmitError(err instanceof Error ? err.message : 'Unable to save vendor.');
      }
    } finally {
      setVendorBusy(false);
    }
  };

  // Part CRUD handlers
  const openCreatePart = () => {
    setEditingPart(null);
    setPartForm({
      VendorID: vendors[0]?.VendorID ?? '',
      PartNumber: '',
      ComponentType: componentTypes[0] ?? 'RCD',
      DeviceFamily: '',
      PartComment: '',
    });
    setPartErrors({});
    setPartSubmitError(null);
    setPartModalOpen(true);
  };

  const openEditPart = (p: PartRecord) => {
    setEditingPart(p);
    setPartForm({
      VendorID: p.VendorID,
      PartNumber: p.PartNumber,
      ComponentType: p.ComponentType,
      DeviceFamily: p.DeviceFamily,
      PartComment: p.PartComment,
    });
    setPartErrors({});
    setPartSubmitError(null);
    setPartModalOpen(true);
  };

  const handlePartSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPartSubmitError(null);
    const validation = validatePartInput(partForm, parts, vendors, editingPart?.PartID);
    if (!validation.valid) {
      setPartErrors(validation.errors);
      return;
    }
    setPartBusy(true);
    try {
      await onSavePart(editingPart?.PartID ?? null, partForm);
      setPartModalOpen(false);
    } catch (err) {
      if (err instanceof DalValidationError) {
        setPartErrors(err.fieldErrors);
        setPartSubmitError(err.message);
      } else {
        setPartSubmitError(err instanceof Error ? err.message : 'Unable to save part.');
      }
    } finally {
      setPartBusy(false);
    }
  };

  const handleAddRef = async (category: ReferenceCategory) => {
    setRefError(null);
    const val = (newRefValues[category] ?? '').trim();
    if (!val) {
      setRefError('Enter a value to add.');
      return;
    }
    try {
      await onAddReference(category, val);
      setNewRefValues((prev) => ({ ...prev, [category]: '' }));
    } catch (err) {
      setRefError(err instanceof Error ? err.message : 'Unable to add reference item.');
    }
  };

  const refCategories: Array<{ key: ReferenceCategory; title: string; description: string }> = [
    {
      key: 'MemoryGeneration',
      title: 'Memory Generation',
      description: 'Dropdown options for project memory generations (DDR4, DDR5, LPDDR5X, etc.).',
    },
    {
      key: 'ModuleType',
      title: 'Module Type',
      description: 'Supported form factors (RDIMM, MRDIMM, CUDIMM, SOCAMM2, etc.).',
    },
    {
      key: 'ComponentType',
      title: 'Component Type',
      description: 'Standardized semiconductor interface & power component categories.',
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Vendors &amp; Parts
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Master tables for VENDORS, PARTS, and configurable REFERENCE_DATA dropdown lists
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'vendors' && (
            <button
              type="button"
              onClick={openCreateVendor}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Vendor</span>
            </button>
          )}
          {activeTab === 'parts' && (
            <button
              type="button"
              onClick={openCreatePart}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Part</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div
        className="flex items-center gap-1 border-b border-slate-200"
        role="tablist"
        aria-label="Vendors and Parts sections"
      >
        {(
          [
            { id: 'vendors', label: 'Vendor Master', count: vendors.length, icon: Building2 },
            { id: 'parts', label: 'Part Master', count: parts.length, icon: Cpu },
            {
              id: 'reference',
              label: 'Reference Data',
              count: referenceData.length,
              icon: SlidersHorizontal,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(tab.id)}
              className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border-blue-700 text-blue-800'
                  : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-400">
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* VENDOR MASTER TAB */}
      {activeTab === 'vendors' && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={vendorSearch}
              onChange={(e) => setVendorSearch(e.target.value)}
              placeholder="Filter vendors..."
              aria-label="Filter vendors"
              className="w-56 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            {vendorSearch && (
              <button
                type="button"
                onClick={() => setVendorSearch('')}
                className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="max-h-[calc(100vh-260px)] overflow-auto grid-scroll">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">VendorID</th>
                    <th className="px-3 py-2.5">VendorName</th>
                    <th className="px-3 py-2.5">IsRambus</th>
                    <th className="px-3 py-2.5 text-right">Parts</th>
                    <th className="px-3 py-2.5">VendorComment</th>
                    <th className="px-3 py-2.5">Updated (KST)</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vendors.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center">
                        <Building2 className="mx-auto h-6 w-6 text-slate-300" />
                        <p className="mt-2 text-xs font-medium text-slate-700">
                          No vendors registered yet
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Add suppliers (such as Rambus, Renesas, Montage) to build your Part Master.
                        </p>
                        <button
                          type="button"
                          onClick={openCreateVendor}
                          className="mt-3 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                        >
                          Add First Vendor
                        </button>
                      </td>
                    </tr>
                  ) : filteredVendors.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                        No vendors match &ldquo;{vendorSearch}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredVendors.map((v) => {
                      const highlighted = highlightedId === v.VendorID;
                      const partCount = partCountByVendor.get(v.VendorID) ?? 0;
                      return (
                        <tr
                          key={v.VendorID}
                          className={`transition-colors hover:bg-slate-50 ${
                            highlighted
                              ? 'bg-blue-50/70'
                              : v.IsRambus
                                ? 'bg-blue-50/20'
                                : 'bg-white'
                          }`}
                        >
                          <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap">
                            {v.VendorID}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                            {v.VendorName}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">
                            {v.IsRambus ? (
                              <RambusBadge />
                            ) : (
                              <span className="text-slate-400">No</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums text-slate-700">
                            {partCount}
                          </td>
                          <td className="px-3 py-2 max-w-[300px] truncate text-slate-600" title={v.VendorComment}>
                            {v.VendorComment || <span className="text-slate-300">—</span>}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap">
                            {formatKstDate(v.UpdatedAt)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => openEditVendor(v)}
                                aria-label={`Edit vendor ${v.VendorName}`}
                                title="Edit"
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteVendor(v)}
                                aria-label={`Delete vendor ${v.VendorName}`}
                                title="Delete"
                                className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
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
        </div>
      )}

      {/* PART MASTER TAB */}
      {activeTab === 'parts' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={partSearch}
              onChange={(e) => setPartSearch(e.target.value)}
              placeholder="Filter parts..."
              aria-label="Filter parts"
              className="w-44 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <select
              value={partVendorFilter}
              onChange={(e) => setPartVendorFilter(e.target.value)}
              aria-label="Filter parts by vendor"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Vendors</option>
              {vendors.map((v) => (
                <option key={v.VendorID} value={v.VendorID}>
                  {v.VendorName}
                </option>
              ))}
            </select>
            <select
              value={partCompFilter}
              onChange={(e) => setPartCompFilter(e.target.value)}
              aria-label="Filter parts by component type"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Component Types</option>
              {componentTypes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer pl-1">
              <input
                type="checkbox"
                checked={rambusOnly}
                onChange={(e) => setRambusOnly(e.target.checked)}
                className="accent-blue-700"
              />
              <span>Rambus only</span>
            </label>
            {(partSearch || partVendorFilter || partCompFilter || rambusOnly) && (
              <button
                type="button"
                onClick={() => {
                  setPartSearch('');
                  setPartVendorFilter('');
                  setPartCompFilter('');
                  setRambusOnly(false);
                }}
                className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="max-h-[calc(100vh-260px)] overflow-auto grid-scroll">
              <table className="w-full min-w-[900px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">PartID</th>
                    <th className="px-3 py-2.5">Vendor</th>
                    <th className="px-3 py-2.5">PartNumber</th>
                    <th className="px-3 py-2.5">ComponentType</th>
                    <th className="px-3 py-2.5">DeviceFamily</th>
                    <th className="px-3 py-2.5 text-right">BOM Uses</th>
                    <th className="px-3 py-2.5">PartComment</th>
                    <th className="px-3 py-2.5">Updated (KST)</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parts.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center">
                        <Cpu className="mx-auto h-6 w-6 text-slate-300" />
                        <p className="mt-2 text-xs font-medium text-slate-700">
                          No parts registered yet
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {vendors.length === 0
                            ? 'Create at least one Vendor in Vendor Master before adding parts.'
                            : 'Add RCD, MRCD, MDB, CKD, PMIC, SPD Hub, TS, or VR parts.'}
                        </p>
                        <button
                          type="button"
                          onClick={vendors.length === 0 ? openCreateVendor : openCreatePart}
                          className="mt-3 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                        >
                          {vendors.length === 0 ? 'Add First Vendor' : 'Add First Part'}
                        </button>
                      </td>
                    </tr>
                  ) : filteredParts.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-xs text-slate-500">
                        No parts match the active filters.
                      </td>
                    </tr>
                  ) : (
                    filteredParts.map((pt) => {
                      const vendor = vendorById.get(pt.VendorID);
                      const highlighted = highlightedId === pt.PartID;
                      const bomUses = bomCountByPart.get(pt.PartID) ?? 0;
                      return (
                        <tr
                          key={pt.PartID}
                          className={`transition-colors hover:bg-slate-50 ${
                            highlighted
                              ? 'bg-blue-50/70'
                              : vendor?.IsRambus
                                ? 'bg-blue-50/20'
                                : 'bg-white'
                          }`}
                        >
                          <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap">
                            {pt.PartID}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-slate-800">
                            {vendor?.VendorName ?? pt.VendorID}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-medium text-slate-900">
                                {pt.PartNumber}
                              </span>
                              {vendor?.IsRambus && <RambusBadge />}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-700 whitespace-nowrap">
                            {pt.ComponentType}
                          </td>
                          <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                            {pt.DeviceFamily || <span className="text-slate-300">—</span>}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums text-slate-700">
                            {bomUses}
                          </td>
                          <td className="px-3 py-2 max-w-[240px] truncate text-slate-600" title={pt.PartComment}>
                            {pt.PartComment || <span className="text-slate-300">—</span>}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap">
                            {formatKstDate(pt.UpdatedAt)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => openEditPart(pt)}
                                aria-label={`Edit part ${pt.PartNumber}`}
                                title="Edit"
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeletePart(pt)}
                                aria-label={`Delete part ${pt.PartNumber}`}
                                title="Delete"
                                className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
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
        </div>
      )}

      {/* REFERENCE DATA TAB */}
      {activeTab === 'reference' && (
        <div className="space-y-4">
          {refError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {refError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {refCategories.map((cat) => {
              const items = referenceData
                .filter((r) => r.Category === cat.key)
                .sort((a, b) => a.SortOrder - b.SortOrder);
              return (
                <div
                  key={cat.key}
                  className="flex flex-col rounded-lg border border-slate-200 bg-white"
                >
                  <div className="border-b border-slate-100 px-4 py-3">
                    <h2 className="text-sm font-semibold text-slate-900">{cat.title}</h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">{cat.description}</p>
                  </div>
                  <div className="divide-y divide-slate-100 px-4 py-1 flex-1 max-h-64 overflow-y-auto grid-scroll">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between py-2 text-xs"
                      >
                        <span className="font-medium text-slate-800">{item.DisplayLabel}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveReference(cat.key, item.Code)}
                          aria-label={`Remove ${item.Code} from ${cat.title}`}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5">
                    <input
                      type="text"
                      value={newRefValues[cat.key] ?? ''}
                      onChange={(e) =>
                        setNewRefValues((prev) => ({ ...prev, [cat.key]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddRef(cat.key);
                        }
                      }}
                      placeholder={`Add ${cat.title} value...`}
                      aria-label={`New ${cat.title} value`}
                      className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddRef(cat.key)}
                      className="rounded-md bg-blue-700 px-3 py-1 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                    >
                      Add
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Standardized DRAMProcessNode card (read-only canonical mapping) */}
            <div className="flex flex-col rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  DRAM Process Node (Standardized)
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Fixed canonical order. Only the Stored Code is embedded in auto-generated ProjectNames.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-[11px] font-medium text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Order</th>
                      <th className="px-4 py-2">Stored Value</th>
                      <th className="px-4 py-2">Display Label</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {DRAM_PROCESS_NODE_OPTIONS.map((opt) => (
                      <tr key={opt.code}>
                        <td className="px-4 py-1.5 font-mono text-[11px] tabular-nums text-slate-400">
                          {opt.sortOrder}
                        </td>
                        <td className="px-4 py-1.5 font-mono font-semibold text-slate-900">
                          {opt.code}
                        </td>
                        <td className="px-4 py-1.5 text-slate-700">{opt.label}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Vendor Modal */}
      <Modal
        open={vendorModalOpen}
        title={editingVendor ? `Edit Vendor (${editingVendor.VendorID})` : 'New Vendor'}
        subtitle="VendorName must be unique (case-insensitive)."
        onClose={() => setVendorModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleVendorSubmit} className="space-y-3.5">
          {vendorSubmitError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {vendorSubmitError}
            </div>
          )}

          <div>
            <label htmlFor="vnd-name" className="block text-[11px] font-medium text-slate-700">
              Vendor Name <span className="text-red-500">*</span>
            </label>
            <input
              id="vnd-name"
              type="text"
              value={vendorForm.VendorName}
              onChange={(e) => {
                setVendorForm((prev) => ({ ...prev, VendorName: e.target.value }));
                if (vendorErrors.VendorName) {
                  setVendorErrors((prev) => ({ ...prev, VendorName: '' }));
                }
              }}
              placeholder="e.g. Rambus, Renesas, Montage Technology"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            {vendorErrors.VendorName && (
              <p className="mt-1 text-[11px] text-red-600">{vendorErrors.VendorName}</p>
            )}
          </div>

          <label className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={vendorForm.IsRambus}
              onChange={(e) =>
                setVendorForm((prev) => ({ ...prev, IsRambus: e.target.checked }))
              }
              className="accent-blue-700"
            />
            <span className="font-medium">IsRambus</span>
            <span className="text-[11px] text-slate-500">
              (Highlights parts across BOM &amp; Master grids)
            </span>
          </label>

          <div>
            <label htmlFor="vnd-comment" className="block text-[11px] font-medium text-slate-700">
              Vendor Comment
            </label>
            <textarea
              id="vnd-comment"
              rows={2}
              value={vendorForm.VendorComment}
              onChange={(e) =>
                setVendorForm((prev) => ({ ...prev, VendorComment: e.target.value }))
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setVendorModalOpen(false)}
              className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={vendorBusy}
              className="rounded-md bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-400"
            >
              {vendorBusy ? 'Saving...' : editingVendor ? 'Save Changes' : 'Create Vendor'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Part Modal */}
      <Modal
        open={partModalOpen}
        title={editingPart ? `Edit Part (${editingPart.PartID})` : 'New Part'}
        subtitle="Unique key enforced on VendorID + PartNumber (case-insensitive)."
        onClose={() => setPartModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handlePartSubmit} className="space-y-3.5">
          {partSubmitError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {partSubmitError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="prt-vendor" className="block text-[11px] font-medium text-slate-700">
                Vendor <span className="text-red-500">*</span>
              </label>
              <select
                id="prt-vendor"
                value={partForm.VendorID}
                onChange={(e) => {
                  setPartForm((prev) => ({ ...prev, VendorID: e.target.value }));
                  if (partErrors.VendorID) {
                    setPartErrors((prev) => ({ ...prev, VendorID: '' }));
                  }
                }}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                <option value="">Select vendor</option>
                {vendors.map((v) => (
                  <option key={v.VendorID} value={v.VendorID}>
                    {v.VendorName}{v.IsRambus ? ' [Rambus]' : ''}
                  </option>
                ))}
              </select>
              {partErrors.VendorID && (
                <p className="mt-1 text-[11px] text-red-600">{partErrors.VendorID}</p>
              )}
            </div>

            <div>
              <label htmlFor="prt-comp" className="block text-[11px] font-medium text-slate-700">
                Component Type <span className="text-red-500">*</span>
              </label>
              <select
                id="prt-comp"
                value={partForm.ComponentType}
                onChange={(e) =>
                  setPartForm((prev) => ({ ...prev, ComponentType: e.target.value }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                {componentTypes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {partErrors.ComponentType && (
                <p className="mt-1 text-[11px] text-red-600">{partErrors.ComponentType}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="prt-number" className="block text-[11px] font-medium text-slate-700">
                Part Number <span className="text-red-500">*</span>
              </label>
              <input
                id="prt-number"
                type="text"
                value={partForm.PartNumber}
                onChange={(e) => {
                  setPartForm((prev) => ({ ...prev, PartNumber: e.target.value }));
                  if (partErrors.PartNumber) {
                    setPartErrors((prev) => ({ ...prev, PartNumber: '' }));
                  }
                }}
                placeholder="e.g. RB5RCD02-8000"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
              {partErrors.PartNumber && (
                <p className="mt-1 text-[11px] text-red-600">{partErrors.PartNumber}</p>
              )}
            </div>

            <div>
              <label htmlFor="prt-family" className="block text-[11px] font-medium text-slate-700">
                Device Family
              </label>
              <input
                id="prt-family"
                type="text"
                value={partForm.DeviceFamily}
                onChange={(e) =>
                  setPartForm((prev) => ({ ...prev, DeviceFamily: e.target.value }))
                }
                placeholder="e.g. DDR5 Gen5, MRDIMM Gen1"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prt-comment" className="block text-[11px] font-medium text-slate-700">
              Part Comment
            </label>
            <textarea
              id="prt-comment"
              rows={2}
              value={partForm.PartComment}
              onChange={(e) =>
                setPartForm((prev) => ({ ...prev, PartComment: e.target.value }))
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setPartModalOpen(false)}
              className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={partBusy}
              className="rounded-md bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-400"
            >
              {partBusy ? 'Saving...' : editingPart ? 'Save Changes' : 'Create Part'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
