import {
  FolderKanban,
  Building2,
  Activity,
  DollarSign,
  TrendingUp,
  Receipt,
  Database,
  X,
} from 'lucide-react';

export type ActiveNavSection =
  | 'projects'
  | 'vendors-parts'
  | 'run-rate'
  | 'pricing'
  | 'revenue-outlook'
  | 'actual-sales'
  | 'data-explorer';

interface SidebarProps {
  activeSection: ActiveNavSection;
  onSelectSection: (section: ActiveNavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  projectCount: number;
  vendorCount: number;
  partCount: number;
  bomCount: number;
  actualSalesCount?: number;
  activeSnapshotName?: string;
  closedSnapshotCount?: number;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  projectCount,
  vendorCount,
  partCount,
  bomCount,
  actualSalesCount = 0,
  activeSnapshotName,
  closedSnapshotCount = 0,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-blue-700 text-[11px] font-bold tracking-tight text-white shrink-0">
              SK
            </div>
            <span className="truncate text-sm font-bold tracking-tight text-slate-900">
              SK hynix Funnel
            </span>
          </div>
          <p className="mt-0.5 pl-8 text-[10px] font-medium text-slate-500">
            Manager V2.0
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Main navigation">
        <div>
          <p className="px-2.5 pb-1.5 text-[11px] font-semibold text-slate-400">
            Workspace
          </p>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onSelectSection('projects');
                onCloseMobile();
              }}
              aria-current={activeSection === 'projects' ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeSection === 'projects'
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <FolderKanban
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === 'projects' ? 'text-blue-700' : 'text-slate-400'
                  }`}
                />
                <span>1. Projects</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                {projectCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('vendors-parts');
                onCloseMobile();
              }}
              aria-current={activeSection === 'vendors-parts' ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeSection === 'vendors-parts'
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Building2
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === 'vendors-parts' ? 'text-blue-700' : 'text-slate-400'
                  }`}
                />
                <span>2. Vendors &amp; Parts</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                {partCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('run-rate');
                onCloseMobile();
              }}
              aria-current={activeSection === 'run-rate' ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeSection === 'run-rate'
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Activity
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === 'run-rate' ? 'text-blue-700' : 'text-slate-400'
                  }`}
                />
                <span>3. Run Rate &amp; M/S</span>
              </span>
              <span className="font-mono text-[10px] tabular-nums text-slate-500">
                {activeSnapshotName ? activeSnapshotName.replace('-', ' ') : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('pricing');
                onCloseMobile();
              }}
              aria-current={activeSection === 'pricing' ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeSection === 'pricing'
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <DollarSign
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === 'pricing' ? 'text-blue-700' : 'text-slate-400'
                  }`}
                />
                <span>4. Pricing (ASP)</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                USD
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('revenue-outlook');
                onCloseMobile();
              }}
              aria-current={activeSection === 'revenue-outlook' ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeSection === 'revenue-outlook'
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <TrendingUp
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === 'revenue-outlook' ? 'text-blue-700' : 'text-slate-400'
                  }`}
                />
                <span>5. Revenue Outlook</span>
              </span>
              {closedSnapshotCount > 0 && (
                <span
                  className="font-mono text-[10px] tabular-nums text-slate-500"
                  title={`${closedSnapshotCount} closed historical snapshot(s)`}
                >
                  {closedSnapshotCount} clsd
                </span>
              )}
            </button>
          </div>
        </div>

        <div>
          <p className="px-2.5 pb-1.5 text-[11px] font-semibold text-slate-400">
            Actuals &amp; Audit
          </p>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onSelectSection('actual-sales');
                onCloseMobile();
              }}
              aria-current={activeSection === 'actual-sales' ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeSection === 'actual-sales'
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Receipt
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === 'actual-sales' ? 'text-blue-700' : 'text-slate-400'
                  }`}
                />
                <span>6. Actual Sales</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                {actualSalesCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('data-explorer');
                onCloseMobile();
              }}
              aria-current={activeSection === 'data-explorer' ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeSection === 'data-explorer'
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Database
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === 'data-explorer' ? 'text-blue-700' : 'text-slate-400'
                  }`}
                />
                <span>7. Data Explorer</span>
              </span>
              <span className="font-mono text-[10px] tabular-nums text-slate-500">
                10
              </span>
            </button>
          </div>
        </div>
      </nav>

      <div className="border-t border-slate-200 px-4 py-3 text-[11px] text-slate-500">
        <p className="font-medium text-slate-700 truncate">SKH_Funnel_Manager_V2</p>
        <p className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500">
          {projectCount} Prj · {vendorCount} Vnd · {partCount} Prt · {bomCount} BOM
        </p>
        <p className="mt-1 text-[10px] text-slate-400">
          Dates displayed in Asia/Seoul (KST)
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-56 shrink-0 lg:block">{navContent}</aside>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation drawer"
        >
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-[82vw]">{navContent}</div>
        </div>
      )}
    </>
  );
}
