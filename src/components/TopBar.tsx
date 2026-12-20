import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Download,
  Upload,
  FlaskConical,
  Menu,
  X,
  FolderKanban,
  Building2,
  Cpu,
} from 'lucide-react';
import type { DatabaseSnapshot } from '../db/types';
import { formatDramProcessNodeDisplay } from '../utils/businessRules';
import { RambusBadge } from './ui/StatusIndicators';

interface TopBarProps {
  snapshot: DatabaseSnapshot;
  onOpenMobileMenu: () => void;
  onExportExcel: () => void;
  onOpenImport: () => void;
  onLoadSampleData: () => void;
  onJumpToProject: (projectId: string) => void;
  onJumpToVendor: (vendorId: string) => void;
  onJumpToPart: (partId: string) => void;
}

export function TopBar({
  snapshot,
  onOpenMobileMenu,
  onExportExcel,
  onOpenImport,
  onLoadSampleData,
  onJumpToProject,
  onJumpToVendor,
  onJumpToPart,
}: TopBarProps) {
  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const vendorById = useMemo(
    () => new Map(snapshot.vendors.map((v) => [v.VendorID, v])),
    [snapshot.vendors],
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { projects: [], vendors: [], parts: [], total: 0 };

    const projects = snapshot.projects
      .filter((p) => {
        const nodeLabel = formatDramProcessNodeDisplay(p.DRAMProcessNode).toLowerCase();
        return (
          p.ProjectID.toLowerCase().includes(q) ||
          p.ProjectName.toLowerCase().includes(q) ||
          p.Platform.toLowerCase().includes(q) ||
          p.MemoryGeneration.toLowerCase().includes(q) ||
          p.ModuleType.toLowerCase().includes(q) ||
          p.Remark.toLowerCase().includes(q) ||
          nodeLabel.includes(q)
        );
      })
      .slice(0, 6);

    const vendors = snapshot.vendors
      .filter(
        (v) =>
          v.VendorID.toLowerCase().includes(q) ||
          v.VendorName.toLowerCase().includes(q) ||
          (q === 'rambus' && v.IsRambus),
      )
      .slice(0, 5);

    const parts = snapshot.parts
      .filter((pt) => {
        const vendor = vendorById.get(pt.VendorID);
        return (
          pt.PartID.toLowerCase().includes(q) ||
          pt.PartNumber.toLowerCase().includes(q) ||
          pt.ComponentType.toLowerCase().includes(q) ||
          pt.DeviceFamily.toLowerCase().includes(q) ||
          (vendor?.VendorName.toLowerCase().includes(q) ?? false)
        );
      })
      .slice(0, 6);

    return {
      projects,
      vendors,
      parts,
      total: projects.length + vendors.length + parts.length,
    };
  }, [query, snapshot.projects, snapshot.vendors, snapshot.parts, vendorById]);

  const handleSelect = (fn: () => void) => {
    fn();
    setDropdownOpen(false);
    setQuery('');
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 lg:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div ref={containerRef} className="relative w-full max-w-md">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder="Global search projects, vendors, parts, platforms..."
            aria-label="Global search"
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3 w-3" />
            </button>
          )}

          {dropdownOpen && query.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-96 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg grid-scroll">
              {searchResults.total === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  No matches found for &ldquo;{query.trim()}&rdquo;
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {searchResults.projects.length > 0 && (
                    <div className="p-1.5">
                      <p className="px-2 py-1 text-[10px] font-semibold text-slate-400">
                        Projects
                      </p>
                      {searchResults.projects.map((p) => (
                        <button
                          key={p.ProjectID}
                          type="button"
                          onClick={() => handleSelect(() => onJumpToProject(p.ProjectID))}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-slate-50"
                        >
                          <FolderKanban className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-slate-900">{p.ProjectName}</p>
                            <p className="truncate font-mono text-[10px] text-slate-500">
                              {p.ProjectID}
                              {p.Platform ? ` · ${p.Platform}` : ''}
                              {p.DRAMProcessNode
                                ? ` · ${formatDramProcessNodeDisplay(p.DRAMProcessNode)}`
                                : ''}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.vendors.length > 0 && (
                    <div className="p-1.5">
                      <p className="px-2 py-1 text-[10px] font-semibold text-slate-400">
                        Vendors
                      </p>
                      {searchResults.vendors.map((v) => (
                        <button
                          key={v.VendorID}
                          type="button"
                          onClick={() => handleSelect(() => onJumpToVendor(v.VendorID))}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-slate-50"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                            <span className="truncate font-medium text-slate-900">
                              {v.VendorName}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {v.VendorID}
                            </span>
                          </span>
                          {v.IsRambus && <RambusBadge />}
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.parts.length > 0 && (
                    <div className="p-1.5">
                      <p className="px-2 py-1 text-[10px] font-semibold text-slate-400">
                        Parts
                      </p>
                      {searchResults.parts.map((pt) => {
                        const vendor = vendorById.get(pt.VendorID);
                        return (
                          <button
                            key={pt.PartID}
                            type="button"
                            onClick={() => handleSelect(() => onJumpToPart(pt.PartID))}
                            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-slate-50"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <Cpu className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                              <div className="min-w-0">
                                <p className="truncate font-mono font-medium text-slate-900">
                                  {pt.PartNumber}
                                </p>
                                <p className="truncate text-[10px] text-slate-500">
                                  {vendor?.VendorName ?? pt.VendorID} · {pt.ComponentType}
                                  {pt.DeviceFamily ? ` · ${pt.DeviceFamily}` : ''}
                                </p>
                              </div>
                            </div>
                            {vendor?.IsRambus && <RambusBadge />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onLoadSampleData}
          className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <FlaskConical className="h-3.5 w-3.5 text-slate-500" />
          <span>Load Sample Data</span>
        </button>

        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Upload className="h-3.5 w-3.5 text-slate-500" />
          <span className="hidden md:inline">Import DB</span>
        </button>

        <button
          type="button"
          onClick={onExportExcel}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export Raw Data (.xlsx)</span>
        </button>
      </div>
    </header>
  );
}
