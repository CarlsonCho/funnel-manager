import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  CompletenessIssue,
  CompletenessIssueType,
  CompletenessSeverity,
} from '../engine/outlook';

interface DataCompletenessPanelProps {
  issues: CompletenessIssue[];
  quartersLabel: string;
  isClosed: boolean;
  onOpenProject?: (projectId: string) => void;
}

const ALL_ISSUE_TYPES: readonly CompletenessIssueType[] = [
  'Missing Eligible Run Rate',
  'Missing Eligible Market Share',
  'Missing Applicable ASP',
  'M/S Allocation Mismatch',
  'Missing Design Status',
  'Missing Effective Quarter',
  'Conflicting QtyPerModule',
  'Excluded Period Run Rate',
] as const;

export function DataCompletenessPanel({
  issues,
  quartersLabel,
  isClosed,
  onOpenProject,
}: DataCompletenessPanelProps) {
  const [severityFilter, setSeverityFilter] = useState<CompletenessSeverity | ''>('');
  const [typeFilter, setTypeFilter] = useState<CompletenessIssueType | ''>('');
  const [searchQuery, setSearchQuery] = useState('');

  const counts = useMemo(() => {
    let error = 0;
    let warning = 0;
    let info = 0;
    for (const item of issues) {
      if (item.severity === 'Error') error += 1;
      else if (item.severity === 'Warning') warning += 1;
      else info += 1;
    }
    return { total: issues.length, error, warning, info };
  }, [issues]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return issues.filter((item) => {
      if (severityFilter && item.severity !== severityFilter) return false;
      if (typeFilter && item.issueType !== typeFilter) return false;
      if (q) {
        const hay = `${item.projectId} ${item.projectName} ${item.partNumber} ${item.demandGroup} ${item.quarter} ${item.reason} ${item.detail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [issues, severityFilter, typeFilter, searchQuery]);

  const hasFilters = Boolean(severityFilter || typeFilter || searchQuery);

  return (
    <div className="space-y-4">
      {/* Compact Severity Summary Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setSeverityFilter('')}
          className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
            severityFilter === ''
              ? 'border-blue-600 bg-blue-50/40'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-medium text-slate-500">All Open Issues</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900">
            {counts.total}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSeverityFilter(severityFilter === 'Error' ? '' : 'Error')}
          className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
            severityFilter === 'Error'
              ? 'border-red-500 bg-red-50/60'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-red-700">
            <AlertCircle className="h-3.5 w-3.5" />
            <span>Errors</span>
          </p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-red-800">
            {counts.error}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSeverityFilter(severityFilter === 'Warning' ? '' : 'Warning')}
          className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
            severityFilter === 'Warning'
              ? 'border-amber-500 bg-amber-50/60'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Warnings</span>
          </p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-amber-800">
            {counts.warning}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSeverityFilter(severityFilter === 'Info' ? '' : 'Info')}
          className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
            severityFilter === 'Info'
              ? 'border-slate-500 bg-slate-100'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
            <Info className="h-3.5 w-3.5" />
            <span>Info (Excluded Values)</span>
          </p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-800">
            {counts.info}
          </p>
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search project, part, quarter, reason..."
              aria-label="Filter completeness issues"
              className="w-72 rounded-md border border-slate-200 bg-slate-50 py-1 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as CompletenessSeverity | '')}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="">All Severities</option>
            <option value="Error">Error</option>
            <option value="Warning">Warning</option>
            <option value="Info">Info</option>
          </select>

          <select
            aria-label="Filter by issue type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as CompletenessIssueType | '')}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="">All Issue Types</option>
            {ALL_ISSUE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSeverityFilter('');
                setTypeFilter('');
                setSearchQuery('');
              }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <p className="text-[11px] text-slate-500 font-mono tabular-nums">
          {filtered.length} / {issues.length} shown · {quartersLabel}
        </p>
      </div>

      {/* Diagnostic Table (read-only audit, never auto-modifies data) */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white grid-scroll">
        <table className="w-full min-w-[920px] text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-medium text-slate-600">
            <tr>
              <th className="px-3 py-2 w-24">Severity</th>
              <th className="px-3 py-2 w-48">Issue Type</th>
              <th className="px-3 py-2 w-64">Project</th>
              <th className="px-3 py-2 w-24">Quarter</th>
              <th className="px-3 py-2 w-28 text-right">Stored Value</th>
              <th className="px-3 py-2 w-44">Exclusion / Reason</th>
              <th className="px-3 py-2">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center">
                  <div className="flex flex-col items-center gap-1.5 text-slate-500">
                    <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                    <p className="text-xs font-medium text-slate-700">
                      {issues.length === 0
                        ? 'No data completeness issues detected for this range.'
                        : 'No issues match your current filters.'}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              filtered.map((item) => {
                const sevClass =
                  item.severity === 'Error'
                    ? 'text-red-700'
                    : item.severity === 'Warning'
                      ? 'text-amber-700'
                      : 'text-slate-600';
                const SevIcon =
                  item.severity === 'Error'
                    ? AlertCircle
                    : item.severity === 'Warning'
                      ? AlertTriangle
                      : Info;
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1 font-medium ${sevClass}`}>
                        <SevIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>{item.severity}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">
                      {item.issueType}
                    </td>
                    <td className="px-3 py-2 max-w-[260px]">
                      {onOpenProject && !isClosed && item.projectId ? (
                        <button
                          type="button"
                          onClick={() => onOpenProject(item.projectId)}
                          className="block max-w-full truncate text-left font-medium text-blue-700 hover:underline"
                          title={item.projectName}
                        >
                          {item.projectName}
                        </button>
                      ) : (
                        <div className="truncate font-medium text-slate-900" title={item.projectName}>
                          {item.projectName}
                        </div>
                      )}
                      <div className="font-mono text-[10px] text-slate-500">
                        {item.projectId}
                        {item.demandGroup ? ` · ${item.demandGroup}` : ''}
                        {item.partNumber ? ` · ${item.partNumber}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {item.quarter || '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {item.storedValue || '—'}
                    </td>
                    <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                      {item.reason}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-slate-500 leading-snug">
                      {item.detail}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500">
        Diagnostics are read-only and never auto-modify stored records. Excluded-period forecasts remain preserved in the database.
      </p>
    </div>
  );
}
