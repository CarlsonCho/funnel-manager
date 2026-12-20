import { useMemo, useState } from 'react';
import {
  Plus,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Copy,
  Pencil,
  Trash2,
  FolderOpen,
  Filter,
  FlaskConical,
  Database,
  RotateCcw,
} from 'lucide-react';
import type {
  DramProcessNodeCode,
  ProjectBomRecord,
  ProjectLifeCycle,
  ProjectRecord,
  RunRateRecord,
} from '../db/types';
import {
  DRAM_NODE_ORDER_MAP,
  DRAM_PROCESS_NODE_OPTIONS,
  PROJECT_LIFECYCLE_OPTIONS,
  deriveProjectMpEolFromRunRates,
  formatDramProcessNodeDisplay,
  formatKstDate,
  formatQuarterDisplay,
  sortProjectsForAdjacency,
} from '../utils/businessRules';
import { LifeCycleBadge } from './ui/StatusIndicators';

type SortField =
  | 'default'
  | 'ProjectID'
  | 'ProjectName'
  | 'Speed'
  | 'DRAMProcessNode'
  | 'CurrentMPStart'
  | 'LifeCycle'
  | 'UpdatedAt';

interface ProjectsViewProps {
  projects: ProjectRecord[];
  projectBom: ProjectBomRecord[];
  runRates?: RunRateRecord[];
  activeSnapshotId?: string | null;
  memoryGenerations: string[];
  moduleTypes: string[];
  onNewProject: () => void;
  onEditProject: (project: ProjectRecord) => void;
  onCloneProject: (project: ProjectRecord) => void;
  onDeleteProject: (project: ProjectRecord) => void;
  onOpenProject: (projectId: string) => void;
  onLoadSampleData: () => void;
  onClearDatabase: () => void;
}

export function ProjectsView({
  projects,
  projectBom,
  runRates = [],
  activeSnapshotId = null,
  memoryGenerations,
  moduleTypes,
  onNewProject,
  onEditProject,
  onCloneProject,
  onDeleteProject,
  onOpenProject,
  onLoadSampleData,
  onClearDatabase,
}: ProjectsViewProps) {
  const [search, setSearch] = useState('');
  const [genFilter, setGenFilter] = useState('');
  const [nodeFilter, setNodeFilter] = useState<DramProcessNodeCode | 'ALL'>('ALL');
  const [moduleFilter, setModuleFilter] = useState('');
  const [lifeCycleFilter, setLifeCycleFilter] = useState<ProjectLifeCycle | ''>('');
  const [sortField, setSortField] = useState<SortField>('default');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const bomCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of projectBom) {
      map.set(item.ProjectID, (map.get(item.ProjectID) ?? 0) + 1);
    }
    return map;
  }, [projectBom]);

  const mpEolMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof deriveProjectMpEolFromRunRates>>();
    for (const p of projects) {
      map.set(p.ProjectID, deriveProjectMpEolFromRunRates(p, runRates, activeSnapshotId));
    }
    return map;
  }, [projects, runRates, activeSnapshotId]);

  const hasFilters =
    search.trim() !== '' ||
    genFilter !== '' ||
    nodeFilter !== 'ALL' ||
    moduleFilter !== '' ||
    lifeCycleFilter !== '';

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = projects.filter((p) => {
      if (genFilter && p.MemoryGeneration !== genFilter) return false;
      if (nodeFilter !== 'ALL' && p.DRAMProcessNode !== nodeFilter) return false;
      if (moduleFilter && p.ModuleType !== moduleFilter) return false;
      if (lifeCycleFilter && p.LifeCycle !== lifeCycleFilter) return false;
      if (q) {
        const nodeDisplay = formatDramProcessNodeDisplay(p.DRAMProcessNode).toLowerCase();
        const hit =
          p.ProjectID.toLowerCase().includes(q) ||
          p.ProjectName.toLowerCase().includes(q) ||
          p.Customer.toLowerCase().includes(q) ||
          p.Platform.toLowerCase().includes(q) ||
          p.Remark.toLowerCase().includes(q) ||
          p.Speed.toLowerCase().includes(q) ||
          nodeDisplay.includes(q) ||
          p.ProjectComment.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    if (sortField === 'default') {
      return sortProjectsForAdjacency(filtered);
    }

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortField === 'Speed') {
        return ((Number.parseFloat(a.Speed) || 0) - (Number.parseFloat(b.Speed) || 0)) * dir;
      }
      if (sortField === 'DRAMProcessNode') {
        const oa = DRAM_NODE_ORDER_MAP.get(a.DRAMProcessNode) ?? 99;
        const ob = DRAM_NODE_ORDER_MAP.get(b.DRAMProcessNode) ?? 99;
        return (oa - ob) * dir;
      }
      if (sortField === 'CurrentMPStart') {
        const mpA = mpEolMap.get(a.ProjectID)?.mpStart ?? a.CurrentMPStart ?? '';
        const mpB = mpEolMap.get(b.ProjectID)?.mpStart ?? b.CurrentMPStart ?? '';
        return mpA.localeCompare(mpB) * dir;
      }
      return String(a[sortField] ?? '').localeCompare(String(b[sortField] ?? '')) * dir;
    });
  }, [projects, mpEolMap, search, genFilter, nodeFilter, moduleFilter, lifeCycleFilter, sortField, sortDir]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      if (sortDir === 'asc') setSortDir('desc');
      else {
        setSortField('default');
        setSortDir('asc');
      }
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3 w-3 text-slate-400" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-blue-700" />
    ) : (
      <ArrowDown className="h-3 w-3 text-blue-700" />
    );
  };

  const clearFilters = () => {
    setSearch('');
    setGenFilter('');
    setNodeFilter('ALL');
    setModuleFilter('');
    setLifeCycleFilter('');
    setSortField('default');
    setSortDir('asc');
  };

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-bold tracking-tight text-slate-900">Projects</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            <span className="font-mono tabular-nums">{filteredAndSorted.length}</span> of{' '}
            <span className="font-mono tabular-nums">{projects.length}</span> project(s) · Default order groups Main/Sub variants and DRAM nodes adjacently
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {projects.length > 0 && (
            <button
              type="button"
              onClick={onClearDatabase}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-red-700 whitespace-nowrap"
            >
              Clear DB
            </button>
          )}
          <button
            type="button"
            onClick={onNewProject}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Project</span>
          </button>
        </div>
      </div>

      {/* Empty database state */}
      {projects.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-slate-200 bg-white px-6 py-16 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
            <Database className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-slate-900">
            No projects in SKH_Funnel_Manager_V2_Database yet
          </h2>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
            The live local database starts empty with zero mock business records. Create your first project, import an existing Excel workbook (.xlsx), or load optional sample data strictly for UI testing.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onNewProject}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create First Project</span>
            </button>
            <button
              type="button"
              onClick={onLoadSampleData}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FlaskConical className="h-3.5 w-3.5 text-slate-500" />
              <span>Load Sample Data</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Filter bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 pr-1">
              <Filter className="h-3.5 w-3.5" />
              <span>Filters</span>
            </div>

            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter table..."
              aria-label="Filter projects table"
              className="w-40 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />

            <select
              value={genFilter}
              onChange={(e) => setGenFilter(e.target.value)}
              aria-label="Filter by Memory Generation"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Generations</option>
              {memoryGenerations.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              value={nodeFilter}
              onChange={(e) => setNodeFilter(e.target.value as DramProcessNodeCode | 'ALL')}
              aria-label="Filter by DRAM Process Node"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All DRAM Nodes</option>
              <option value="">(Blank Node)</option>
              {DRAM_PROCESS_NODE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              aria-label="Filter by Module Type"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Module Types</option>
              {moduleTypes.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              value={lifeCycleFilter}
              onChange={(e) => setLifeCycleFilter(e.target.value as ProjectLifeCycle | '')}
              aria-label="Filter by Life Cycle"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Life Cycles</option>
              {PROJECT_LIFECYCLE_OPTIONS.map((lc) => (
                <option key={lc} value={lc}>
                  {lc}
                </option>
              ))}
            </select>

            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* High-density sticky-header table */}
          <div className="flex-1 overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="max-h-[calc(100vh-230px)] overflow-auto grid-scroll">
              <table className="w-full min-w-[980px] border-collapse text-left text-[11.5px]">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-2.5 py-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('ProjectID')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>ID</span>
                        {renderSortIcon('ProjectID')}
                      </button>
                    </th>
                    <th className="px-2.5 py-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('ProjectName')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>ProjectName</span>
                        {renderSortIcon('ProjectName')}
                      </button>
                    </th>
                    {/* Main/Sub Remark and DRAM Process Node intentionally adjacent */}
                    <th className="px-2 py-2 whitespace-nowrap bg-blue-50/50">
                      Remark
                    </th>
                    <th className="px-2 py-2 whitespace-nowrap bg-blue-50/50">
                      <button
                        type="button"
                        onClick={() => toggleSort('DRAMProcessNode')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>DRAM Node</span>
                        {renderSortIcon('DRAMProcessNode')}
                      </button>
                    </th>
                    <th className="px-2 py-2 whitespace-nowrap">Gen / Mod</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('Speed')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Speed</span>
                        {renderSortIcon('Speed')}
                      </button>
                    </th>
                    <th className="px-2 py-2 whitespace-nowrap">Platform</th>
                    <th className="px-2 py-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('CurrentMPStart')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>MP → EOL</span>
                        {renderSortIcon('CurrentMPStart')}
                      </button>
                    </th>
                    <th className="px-2 py-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('LifeCycle')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Life Cycle</span>
                        {renderSortIcon('LifeCycle')}
                      </button>
                    </th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">BOM</th>
                    <th className="px-2 py-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('UpdatedAt')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Updated</span>
                        {renderSortIcon('UpdatedAt')}
                      </button>
                    </th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAndSorted.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-10 text-center text-xs text-slate-500">
                        No projects match the active filters.
                      </td>
                    </tr>
                  ) : (
                    filteredAndSorted.map((project, index) => {
                      const prev = index > 0 ? filteredAndSorted[index - 1] : null;
                      const sameGroupAsPrev =
                        prev !== null &&
                        prev.MemoryGeneration === project.MemoryGeneration &&
                        prev.ModuleType === project.ModuleType &&
                        prev.Speed === project.Speed;
                      const bomCount = bomCountMap.get(project.ProjectID) ?? 0;

                      return (
                        <tr
                          key={project.ProjectID}
                          className={`group transition-colors hover:bg-slate-50/90 ${
                            sameGroupAsPrev ? 'bg-white' : 'border-t border-slate-200 bg-white'
                          }`}
                        >
                          <td className="px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-slate-500 whitespace-nowrap">
                            {project.ProjectID}
                          </td>
                          <td className="px-2.5 py-2 max-w-[235px]">
                            <button
                              type="button"
                              onClick={() => onOpenProject(project.ProjectID)}
                              className="text-left font-medium text-blue-800 hover:text-blue-900 hover:underline truncate block max-w-full"
                              title={`Open ${project.ProjectName} BOM`}
                            >
                              {project.ProjectName}
                            </button>
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap bg-blue-50/20 text-slate-700 font-medium">
                            {project.Remark || <span className="text-slate-300">—</span>}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap bg-blue-50/20 text-slate-800">
                            {project.DRAMProcessNode ? (
                              <span>{formatDramProcessNodeDisplay(project.DRAMProcessNode)}</span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-slate-700">
                            <span>{project.MemoryGeneration}</span>
                            <span className="mx-0.5 text-slate-300">/</span>
                            <span className="font-medium">{project.ModuleType}</span>
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[11px] tabular-nums text-slate-800 whitespace-nowrap">
                            {project.Speed}
                          </td>
                          <td className="px-2 py-2 max-w-[115px] truncate text-slate-600" title={project.Platform}>
                            {project.Platform || <span className="text-slate-300">—</span>}
                          </td>
                          <td
                            className="px-2 py-2 font-mono text-[10.5px] tabular-nums text-slate-700 whitespace-nowrap"
                            title={(() => {
                              const resolved = mpEolMap.get(project.ProjectID);
                              if (!resolved?.isDerivedFromRunRate) return undefined;
                              return `Auto-calculated from Run Rate (> 0): ${formatQuarterDisplay(resolved.mpStart)} – last production ${formatQuarterDisplay(resolved.lastPositiveQuarter)} (EOL ${formatQuarterDisplay(resolved.eol)})`;
                            })()}
                          >
                            {(() => {
                              const resolved = mpEolMap.get(project.ProjectID);
                              const mpDisp = formatQuarterDisplay(resolved?.mpStart ?? project.CurrentMPStart);
                              const eolDisp = formatQuarterDisplay(resolved?.eol ?? project.CurrentEOL);
                              return (
                                <>
                                  <span>{mpDisp || '—'}</span>
                                  <span className="mx-0.5 text-slate-300">→</span>
                                  <span>{eolDisp || '—'}</span>
                                </>
                              );
                            })()}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap">
                            <LifeCycleBadge value={project.LifeCycle} />
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onOpenProject(project.ProjectID)}
                              className="font-medium text-slate-700 hover:text-blue-700 hover:underline"
                            >
                              {bomCount}
                            </button>
                          </td>
                          <td className="px-2 py-2 font-mono text-[10.5px] tabular-nums text-slate-500 whitespace-nowrap">
                            {formatKstDate(project.UpdatedAt)}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-0">
                              <button
                                type="button"
                                onClick={() => onOpenProject(project.ProjectID)}
                                aria-label={`Open BOM for ${project.ProjectName}`}
                                title="Open BOM"
                                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditProject(project)}
                                aria-label={`Edit ${project.ProjectName}`}
                                title="Edit"
                                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onCloneProject(project)}
                                aria-label={`Clone ${project.ProjectName}`}
                                title="Clone"
                                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteProject(project)}
                                aria-label={`Delete ${project.ProjectName}`}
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
        </>
      )}
    </div>
  );
}
