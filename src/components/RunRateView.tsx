import { Fragment, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Filter,
  Info,
  Lock,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  DatabaseSnapshot,
  ProjectLifeCycle,
  ProjectRecord,
  RunRateRecord,
  SnapshotRecord,
} from '../db/types';
import {
  DRAM_PROCESS_NODE_OPTIONS,
  PROJECT_LIFECYCLE_OPTIONS,
  deriveProjectMpEolFromRunRates,
  formatDramProcessNodeDisplay,
  formatKstDate,
  formatQuarterDisplay,
  sortProjectsForAdjacency,
} from '../utils/businessRules';
import {
  ALL_CANONICAL_QUARTERS,
  createCalculationEngine,
  generateQuarterRange,
  parseQuarter,
} from '../engine/calculations';
import { LifeCycleBadge } from './ui/StatusIndicators';
import { MarketSharePanel } from './MarketSharePanel';

export type RunRateTab = 'run-rate' | 'market-share';

interface RunRateViewProps {
  snapshot: DatabaseSnapshot;
  activeSnapshot: SnapshotRecord | null;
  memoryGenerations: string[];
  moduleTypes: string[];
  onEnsureSnapshot: () => Promise<SnapshotRecord>;
  onUpsertRunRate: (params: {
    SnapshotID: string;
    ProjectID: string;
    ProductionPeriod: string;
    RunRateMu: number | null;
    Source?: string;
    Comment?: string;
  }) => Promise<void>;
  onUpsertMarketShare: (params: {
    SnapshotID: string;
    BOMID: string;
    ProductionPeriod: string;
    MarketShare: number | null;
    Comment?: string;
  }) => Promise<void>;
  onOpenProject: (projectId: string) => void;
  onOpenCloseSnapshotModal?: () => void;
}

interface CellDraft {
  key: string;
  value: string;
}

interface RunRateMetaDrawer {
  projectId: string;
  projectName: string;
  quarter: string;
  record: RunRateRecord | undefined;
  runRateMu: number | null;
  source: string;
  comment: string;
  needsReview: boolean;
}

export function RunRateView({
  snapshot,
  activeSnapshot,
  memoryGenerations,
  moduleTypes,
  onEnsureSnapshot,
  onUpsertRunRate,
  onUpsertMarketShare,
  onOpenProject,
  onOpenCloseSnapshotModal,
}: RunRateViewProps) {
  const [activeTab, setActiveTab] = useState<RunRateTab>('run-rate');

  // Filters
  const [genFilter, setGenFilter] = useState('');
  const [speedFilter, setSpeedFilter] = useState('');
  const [nodeFilter, setNodeFilter] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [platformFilter, setPlatformFilter] = useState('');
  const [remarkFilter, setRemarkFilter] = useState('');
  const [lifeCycleFilter, setLifeCycleFilter] = useState<ProjectLifeCycle | ''>('');
  const [startQuarter, setStartQuarter] = useState('2026-Q1');
  const [endQuarter, setEndQuarter] = useState('2028-Q4');

  const [draft, setDraft] = useState<CellDraft | null>(null);
  const [metaDrawer, setMetaDrawer] = useState<RunRateMetaDrawer | null>(null);
  const [savingMeta, setSavingMeta] = useState(false);
  // Default: ALL groups collapsed
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());

  const quarters = useMemo(() => {
    const list = generateQuarterRange(startQuarter, endQuarter);
    return list.length > 0 ? list : generateQuarterRange('2026-Q1', '2028-Q4');
  }, [startQuarter, endQuarter]);

  // Group quarters by year for Annual Subtotal columns
  const yearGroups = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const q of quarters) {
      const pq = parseQuarter(q);
      if (!pq) continue;
      const arr = map.get(pq.year) ?? [];
      arr.push(q);
      map.set(pq.year, arr);
    }
    return Array.from(map.entries()).map(([year, qs]) => ({ year, quarters: qs }));
  }, [quarters]);

  const speedOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of snapshot.projects) if (p.Speed) set.add(p.Speed);
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [snapshot.projects]);

  const platformOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of snapshot.projects) if (p.Platform) set.add(p.Platform);
    return Array.from(set).sort();
  }, [snapshot.projects]);

  const filteredProjects = useMemo(() => {
    return snapshot.projects.filter((p) => {
      if (genFilter && p.MemoryGeneration !== genFilter) return false;
      if (speedFilter && p.Speed !== speedFilter) return false;
      if (nodeFilter === '__BLANK__' && p.DRAMProcessNode !== '') return false;
      if (nodeFilter && nodeFilter !== '__BLANK__' && p.DRAMProcessNode !== nodeFilter) return false;
      if (moduleFilter && p.ModuleType !== moduleFilter) return false;
      if (platformFilter && p.Platform !== platformFilter) return false;
      if (remarkFilter && !p.Remark.toLowerCase().includes(remarkFilter.toLowerCase())) return false;
      if (lifeCycleFilter && p.LifeCycle !== lifeCycleFilter) return false;
      return true;
    });
  }, [
    snapshot.projects,
    genFilter,
    speedFilter,
    nodeFilter,
    moduleFilter,
    platformFilter,
    remarkFilter,
    lifeCycleFilter,
  ]);

  const hasFilters = Boolean(
    genFilter ||
      speedFilter ||
      nodeFilter ||
      moduleFilter ||
      platformFilter ||
      remarkFilter ||
      lifeCycleFilter,
  );

  // Group filtered projects by "Module Type - Speed"
  const projectGroups = useMemo(() => {
    const map = new Map<
      string,
      { key: string; moduleType: string; speed: string; projects: ProjectRecord[] }
    >();
    for (const p of filteredProjects) {
      const moduleType = (p.ModuleType ?? '').trim() || '—';
      const speed = (p.Speed ?? '').trim() || '—';
      const key = `${moduleType} - ${speed}`;
      const existing = map.get(key);
      if (existing) {
        existing.projects.push(p);
      } else {
        map.set(key, { key, moduleType, speed, projects: [p] });
      }
    }
    return Array.from(map.values())
      .map((g) => ({
        ...g,
        projects: sortProjectsForAdjacency(g.projects),
      }))
      .sort((a, b) => {
        const modCmp = a.moduleType.localeCompare(b.moduleType);
        if (modCmp !== 0) return modCmp;
        const speedA = Number.parseFloat(a.speed);
        const speedB = Number.parseFloat(b.speed);
        if (Number.isFinite(speedA) && Number.isFinite(speedB) && speedA !== speedB) {
          return speedA - speedB;
        }
        return a.speed.localeCompare(b.speed);
      });
  }, [filteredProjects]);

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const expandAllGroups = () => {
    setExpandedGroups(new Set(projectGroups.map((g) => g.key)));
  };

  const collapseAllGroups = () => {
    setExpandedGroups(new Set());
  };

  const allGroupsExpanded =
    projectGroups.length > 0 && projectGroups.every((g) => expandedGroups.has(g.key));
  const anyGroupExpanded = projectGroups.some((g) => expandedGroups.has(g.key));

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

  const commitRunRateCell = async (projectId: string, quarter: string, raw: string) => {
    const trimmed = raw.trim();
    const existing = engine.getRunRateRecord(projectId, quarter);
    if (trimmed === '') {
      if ((existing?.RunRateMu ?? null) === null) return;
      const snapId = await ensureSnapId();
      await onUpsertRunRate({
        SnapshotID: snapId,
        ProjectID: projectId,
        ProductionPeriod: quarter,
        RunRateMu: null,
      });
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return;
    if (existing?.RunRateMu !== null && existing?.RunRateMu !== undefined && existing.RunRateMu === num) {
      return;
    }
    const snapId = await ensureSnapId();
    await onUpsertRunRate({
      SnapshotID: snapId,
      ProjectID: projectId,
      ProductionPeriod: quarter,
      RunRateMu: num,
    });
  };

  const handleSaveMeta = async () => {
    if (!metaDrawer) return;
    setSavingMeta(true);
    try {
      const snapId = await ensureSnapId();
      await onUpsertRunRate({
        SnapshotID: snapId,
        ProjectID: metaDrawer.projectId,
        ProductionPeriod: metaDrawer.quarter,
        RunRateMu: metaDrawer.runRateMu,
        Source: metaDrawer.source,
        Comment: metaDrawer.comment,
      });
      setMetaDrawer(null);
    } finally {
      setSavingMeta(false);
    }
  };

  const resetFilters = () => {
    setGenFilter('');
    setSpeedFilter('');
    setNodeFilter('');
    setModuleFilter('');
    setPlatformFilter('');
    setRemarkFilter('');
    setLifeCycleFilter('');
  };

  const totalColumns = 1 + quarters.length + yearGroups.length;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Run Rate &amp; Market Share
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Quarterly module demand (Mu) and device Market Share (%) with eligibility protection.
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

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('run-rate')}
            className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'run-rate'
                ? 'border-blue-700 text-blue-800'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Project Run Rate (Mu)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('market-share')}
            className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'market-share'
                ? 'border-blue-700 text-blue-800'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Market Share Matrix (%)
          </button>
        </div>

        {activeTab === 'run-rate' && projectGroups.length > 0 && (
          <div className="flex items-center gap-1 pb-1 text-[11px]">
            <button
              type="button"
              onClick={expandAllGroups}
              disabled={allGroupsExpanded}
              className="rounded px-2 py-1 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300 disabled:hover:bg-transparent whitespace-nowrap"
            >
              Expand All
            </button>
            <span className="text-slate-200">|</span>
            <button
              type="button"
              onClick={collapseAllGroups}
              disabled={!anyGroupExpanded}
              className="rounded px-2 py-1 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300 disabled:hover:bg-transparent whitespace-nowrap"
            >
              Collapse All
            </button>
          </div>
        )}
      </div>

      {activeTab === 'market-share' ? (
        <MarketSharePanel
          snapshot={snapshot}
          activeSnapshotId={activeSnapshot?.SnapshotID ?? '__NONE__'}
          defaultStartQuarter={startQuarter}
          defaultEndQuarter={endQuarter}
          onUpsertMarketShare={async (params) => {
            const snapId = await ensureSnapId();
            await onUpsertMarketShare({ ...params, SnapshotID: snapId });
          }}
        />
      ) : (
        <>
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="flex items-center gap-1.5 pr-1 text-[11px] font-medium text-slate-500">
              <Filter className="h-3.5 w-3.5" />
              <span>Filters</span>
            </div>

            <select
              value={genFilter}
              onChange={(e) => setGenFilter(e.target.value)}
              aria-label="Filter Run Rate by Generation"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Gens</option>
              {memoryGenerations.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              value={speedFilter}
              onChange={(e) => setSpeedFilter(e.target.value)}
              aria-label="Filter Run Rate by Speed"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Speeds</option>
              {speedOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={nodeFilter}
              onChange={(e) => setNodeFilter(e.target.value)}
              aria-label="Filter Run Rate by DRAM Process Node"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Nodes</option>
              <option value="__BLANK__">(Blank)</option>
              {DRAM_PROCESS_NODE_OPTIONS.map((n) => (
                <option key={n.code} value={n.code}>
                  {formatDramProcessNodeDisplay(n.code)}
                </option>
              ))}
            </select>

            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              aria-label="Filter Run Rate by Module Type"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Modules</option>
              {moduleTypes.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              aria-label="Filter Run Rate by Platform"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Platforms</option>
              {platformOptions.map((pl) => (
                <option key={pl} value={pl}>
                  {pl}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={remarkFilter}
              onChange={(e) => setRemarkFilter(e.target.value)}
              placeholder="Remark..."
              aria-label="Filter Run Rate by Remark"
              className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            />

            <select
              value={lifeCycleFilter}
              onChange={(e) => setLifeCycleFilter(e.target.value as ProjectLifeCycle | '')}
              aria-label="Filter Run Rate by Life Cycle"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Life Cycles</option>
              {PROJECT_LIFECYCLE_OPTIONS.map((lc) => (
                <option key={lc} value={lc}>
                  {lc}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 border-l border-slate-200 pl-2 text-[11px] text-slate-600">
              <select
                value={startQuarter}
                onChange={(e) => setStartQuarter(e.target.value)}
                aria-label="Run Rate start quarter"
                className="rounded-md border border-slate-200 bg-white px-1.5 py-1 font-mono text-[11px] tabular-nums"
              >
                {ALL_CANONICAL_QUARTERS.map((q) => (
                  <option key={q} value={q}>
                    {formatQuarterDisplay(q)}
                  </option>
                ))}
              </select>
              <span className="text-slate-400">–</span>
              <select
                value={endQuarter}
                onChange={(e) => setEndQuarter(e.target.value)}
                aria-label="Run Rate end quarter"
                className="rounded-md border border-slate-200 bg-white px-1.5 py-1 font-mono text-[11px] tabular-nums"
              >
                {ALL_CANONICAL_QUARTERS.map((q) => (
                  <option key={q} value={q}>
                    {formatQuarterDisplay(q)}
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

          {/* Matrix */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="max-h-[580px] overflow-auto grid-scroll">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="sticky left-0 z-30 w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-200 bg-slate-50 px-2.5 py-2 whitespace-nowrap">
                      Module Type - Speed / Project
                    </th>
                    {yearGroups.map((yg) => (
                      <YearHeaderGroup key={yg.year} year={yg.year} quarters={yg.quarters} />
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.projects.length === 0 ? (
                    <tr>
                      <td colSpan={totalColumns} className="px-4 py-12 text-center">
                        <Activity className="mx-auto h-6 w-6 text-slate-300" />
                        <p className="mt-2 text-xs font-medium text-slate-700">
                          No projects in database yet
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Create a project or click &ldquo;Load Sample Data&rdquo; to populate the Run Rate matrix.
                        </p>
                      </td>
                    </tr>
                  ) : filteredProjects.length === 0 ? (
                    <tr>
                      <td colSpan={totalColumns} className="px-4 py-8 text-center text-xs text-slate-500">
                        No projects match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    projectGroups.map((group) => {
                      const isExpanded = expandedGroups.has(group.key);
                      return (
                        <Fragment key={group.key}>
                          {/* Group Summary Row */}
                          <tr
                            className="bg-slate-50/90 hover:bg-slate-100/80 border-t border-slate-200 cursor-pointer"
                            onClick={() => toggleGroup(group.key)}
                          >
                            <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-2.5 py-2">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleGroup(group.key);
                                  }}
                                  aria-expanded={isExpanded}
                                  aria-label={`${isExpanded ? 'Collapse' : 'Expand'} group ${group.key}`}
                                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:border-blue-600 hover:text-blue-700"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <span className="font-mono text-[11.5px] font-bold text-slate-900 whitespace-nowrap">
                                  {group.key}
                                </span>
                                <span className="ml-1 font-mono text-[10px] text-slate-500 whitespace-nowrap">
                                  ({group.projects.length})
                                </span>
                              </div>
                            </td>

                            {yearGroups.map((yg) => {
                              let groupYrSum = 0;
                              let groupYrHasValue = false;
                              const qCells = yg.quarters.map((q) => {
                                let qSum = 0;
                                let qHasValue = false;
                                let qEligibleCount = 0;

                                for (const p of group.projects) {
                                  const elig = engine.getProjectEligibility(p.ProjectID, q);
                                  if (!elig.eligible) continue;
                                  qEligibleCount += 1;
                                  const rec = engine.getRunRateRecord(p.ProjectID, q);
                                  const val = rec?.RunRateMu ?? null;
                                  if (val !== null) {
                                    qSum += val;
                                    qHasValue = true;
                                    groupYrSum += val;
                                    groupYrHasValue = true;
                                  }
                                }

                                if (qEligibleCount === 0) {
                                  return (
                                    <td
                                      key={q}
                                      className="min-w-[74px] border-r border-slate-200/70 bg-slate-100 px-1.5 py-2 text-right font-mono text-[10.5px] text-slate-400 select-none"
                                    >
                                      N/A
                                    </td>
                                  );
                                }

                                return (
                                  <td
                                    key={q}
                                    className="min-w-[74px] border-r border-slate-200/70 px-1.5 py-2 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-900 whitespace-nowrap"
                                  >
                                    {qHasValue ? qSum.toFixed(2) : <span className="text-slate-300 font-normal">—</span>}
                                  </td>
                                );
                              });

                              return (
                                <YearRowCells
                                  key={yg.year}
                                  quarterCells={qCells}
                                  subtotal={groupYrHasValue ? groupYrSum.toFixed(2) : '—'}
                                  isSummary
                                />
                              );
                            })}
                          </tr>

                          {/* Child Project Rows (only when expanded) */}
                          {isExpanded &&
                            group.projects.map((project) => {
                              const derivedDates = deriveProjectMpEolFromRunRates(
                                project,
                                snapshot.runRates,
                                activeSnapshot?.SnapshotID ?? null,
                              );
                              const eolDisplay = formatQuarterDisplay(derivedDates.eol);

                              return (
                                <tr key={project.ProjectID} className="bg-white hover:bg-slate-50/70">
                                  <td className="sticky left-0 z-10 w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-200 bg-white pl-8 pr-2.5 py-2">
                                    <div className="flex flex-col gap-1">
                                      <button
                                        type="button"
                                        onClick={() => onOpenProject(project.ProjectID)}
                                        className="truncate text-left font-mono text-[11px] font-semibold text-blue-800 hover:underline max-w-[258px]"
                                        title={project.ProjectName}
                                      >
                                        {project.ProjectName}
                                      </button>
                                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-500">
                                        {project.DRAMProcessNode && (
                                          <span className="font-medium text-slate-700">
                                            {formatDramProcessNodeDisplay(project.DRAMProcessNode)}
                                          </span>
                                        )}
                                        {project.Remark && (
                                          <span className="text-slate-600">· {project.Remark}</span>
                                        )}
                                        <span className="font-mono tabular-nums text-slate-400">
                                          · {project.ProjectID}
                                        </span>
                                        {eolDisplay && (
                                          <span className="font-mono tabular-nums text-slate-400">
                                            · EOL {eolDisplay}
                                          </span>
                                        )}
                                        <LifeCycleBadge value={project.LifeCycle} />
                                      </div>
                                    </div>
                                  </td>

                                  {yearGroups.map((yg) => {
                                    let yrSum = 0;
                                    let yrHasValue = false;
                                    const qCells = yg.quarters.map((q) => {
                                      const elig = engine.getProjectEligibility(project.ProjectID, q);
                                      const rec = engine.getRunRateRecord(project.ProjectID, q);
                                      const val = rec?.RunRateMu ?? null;
                                      if (elig.eligible && val !== null) {
                                        yrSum += val;
                                        yrHasValue = true;
                                      }
                                      const cellKey = `${project.ProjectID}::${q}`;
                                      const isEditing = draft?.key === cellKey;
                                      const displayVal = val === null ? '' : String(val);

                                      if (!elig.eligible) {
                                        return (
                                          <td
                                            key={q}
                                            title={`${elig.reason ?? 'Ineligible'}${val !== null ? ` · Protected stored value: ${val} Mu` : ''}`}
                                            className="min-w-[74px] border-r border-slate-100 bg-slate-100 px-1.5 py-1.5 text-right font-mono text-[10.5px] text-slate-400 select-none"
                                          >
                                            N/A
                                          </td>
                                        );
                                      }

                                      return (
                                        <td
                                          key={q}
                                          className={`group relative min-w-[74px] border-r border-slate-100 p-0.5 ${
                                            elig.needsReviewAfterResume ? 'bg-amber-50/60' : ''
                                          }`}
                                        >
                                          <div className="flex items-center">
                                            {elig.needsReviewAfterResume && val !== null && (
                                              <span
                                                title="Project resumed from Cancelled — please review restored forecast value"
                                                className="pl-0.5 text-amber-600 shrink-0"
                                              >
                                                <AlertTriangle className="h-2.5 w-2.5" />
                                              </span>
                                            )}
                                            <input
                                              type="text"
                                              inputMode="decimal"
                                              aria-label={`Run rate Mu for ${project.ProjectName} in ${formatQuarterDisplay(q)}`}
                                              value={isEditing ? draft.value : displayVal}
                                              placeholder="—"
                                              onFocus={() => setDraft({ key: cellKey, value: displayVal })}
                                              onChange={(e) => setDraft({ key: cellKey, value: e.target.value })}
                                              onBlur={async () => {
                                                const raw = isEditing ? draft.value : displayVal;
                                                setDraft(null);
                                                await commitRunRateCell(project.ProjectID, q, raw);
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
                                                  ? 'font-semibold text-slate-700 bg-slate-50'
                                                  : 'bg-transparent text-slate-900'
                                              }`}
                                            />
                                            <button
                                              type="button"
                                              tabIndex={-1}
                                              onClick={() =>
                                                setMetaDrawer({
                                                  projectId: project.ProjectID,
                                                  projectName: project.ProjectName,
                                                  quarter: q,
                                                  record: rec,
                                                  runRateMu: val,
                                                  source: rec?.Source ?? '',
                                                  comment: rec?.Comment ?? '',
                                                  needsReview: elig.needsReviewAfterResume,
                                                })
                                              }
                                              title={
                                                rec?.Source || rec?.Comment
                                                  ? `${rec.Source || '—'}${rec.Comment ? ` · ${rec.Comment}` : ''}`
                                                  : 'Source, Comment & Timestamp'
                                              }
                                              className="mr-0.5 rounded p-0.5 text-slate-300 opacity-0 transition-opacity group-hover:opacity-100 hover:text-blue-700"
                                            >
                                              <Info className="h-2.5 w-2.5" />
                                            </button>
                                            {(rec?.Comment || rec?.Source) && (
                                              <span
                                                aria-hidden="true"
                                                className="pointer-events-none absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-blue-500/70 group-hover:opacity-0"
                                              />
                                            )}
                                          </div>
                                        </td>
                                      );
                                    });

                                    return (
                                      <YearRowCells
                                        key={yg.year}
                                        quarterCells={qCells}
                                        subtotal={yrHasValue ? yrSum.toFixed(2) : '—'}
                                      />
                                    );
                                  })}
                                </tr>
                              );
                            })}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 px-0.5 text-[10.5px] text-slate-500">
            <span>Units: Million modules (<span className="font-mono text-slate-700">Mu</span>). Blank ≠ <span className="font-mono text-slate-700">0</span>.</span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm border border-slate-300 bg-slate-100" />
              Gray <span className="font-mono">N/A</span> = Beyond EOL or Cancelled (stored values protected)
            </span>
            <span className="inline-flex items-center gap-1 text-amber-800">
              <AlertTriangle className="h-3 w-3" />
              Amber = resumed from Cancelled (review restored value)
            </span>
          </div>
        </>
      )}

      {/* Run Rate Metadata Popover */}
      {metaDrawer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Run Rate Cell Metadata"
        >
          <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {metaDrawer.projectName}
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  {metaDrawer.projectId} · {formatQuarterDisplay(metaDrawer.quarter)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMetaDrawer(null)}
                aria-label="Close cell metadata"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-3 p-4 text-xs">
              {metaDrawer.needsReview && (
                <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>This project resumed from Cancelled. Please verify this restored forecast value.</span>
                </div>
              )}
              <div className="flex justify-between font-mono text-[11px] text-slate-600">
                <span>Stored Run Rate:</span>
                <span className="font-semibold text-slate-900">
                  {metaDrawer.runRateMu === null ? 'Blank' : `${metaDrawer.runRateMu} Mu`}
                </span>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700">Source</label>
                <input
                  type="text"
                  value={metaDrawer.source}
                  onChange={(e) =>
                    setMetaDrawer((prev) => (prev ? { ...prev, source: e.target.value } : null))
                  }
                  placeholder="e.g. SK hynix Account Plan"
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700">Comment</label>
                <textarea
                  rows={2}
                  value={metaDrawer.comment}
                  onChange={(e) =>
                    setMetaDrawer((prev) => (prev ? { ...prev, comment: e.target.value } : null))
                  }
                  placeholder="Forecast note..."
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-between font-mono text-[10.5px] text-slate-500">
                <span>Updated (KST): {metaDrawer.record ? formatKstDate(metaDrawer.record.UpdatedAt) : '—'}</span>
                <span>{metaDrawer.record ? `v${metaDrawer.record.RecordVersion}` : 'New'}</span>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-2.5">
                <button
                  type="button"
                  onClick={() => setMetaDrawer(null)}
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
                  {savingMeta ? 'Saving...' : 'Save Metadata'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function YearHeaderGroup({ year, quarters }: { year: number; quarters: string[] }) {
  return (
    <>
      {quarters.map((q) => (
        <th
          key={q}
          className="min-w-[74px] border-r border-slate-100 px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap"
        >
          {formatQuarterDisplay(q)}
        </th>
      ))}
      <th className="min-w-[68px] border-r border-slate-200 bg-slate-100/90 px-2 py-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
        {year} Tot
      </th>
    </>
  );
}

function YearRowCells({
  quarterCells,
  subtotal,
  isSummary = false,
}: {
  quarterCells: React.ReactNode[];
  subtotal: string;
  isSummary?: boolean;
}) {
  return (
    <>
      {quarterCells}
      <td
        className={`border-r border-slate-200 px-2 py-1.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${
          isSummary
            ? 'bg-slate-100 font-bold text-slate-900'
            : 'bg-slate-50 font-semibold text-slate-800'
        }`}
      >
        {subtotal}
      </td>
    </>
  );
}
