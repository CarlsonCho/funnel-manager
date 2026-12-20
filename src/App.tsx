import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { funnelDal, DalValidationError } from './db/dal';
import type {
  DatabaseSnapshot,
  ImportSummary,
  PartInput,
  PartRecord,
  ProjectBomInput,
  ProjectBomRecord,
  ProjectInput,
  ProjectRecord,
  ReferenceCategory,
  StatusTransitionInput,
  VendorInput,
  VendorRecord,
} from './db/types';
import {
  buildDefaultReferenceData,
  DEFAULT_COMPONENT_TYPES,
  DEFAULT_MEMORY_GENERATIONS,
  DEFAULT_MODULE_TYPES,
} from './utils/businessRules';
import { exportDatabaseToXlsx } from './utils/excelIo';
import { buildSampleSnapshot } from './utils/sampleData';
import { Sidebar, type ActiveNavSection } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { ProjectsView } from './components/ProjectsView';
import { ProjectDetailView } from './components/ProjectDetailView';
import {
  VendorsPartsView,
  type VendorsPartsTab,
} from './components/VendorsPartsView';
import { RunRateView } from './components/RunRateView';
import { PricingView } from './components/PricingView';
import { RevenueOutlookView } from './components/RevenueOutlookView';
import { ActualSalesView } from './components/ActualSalesView';
import { DataExplorerView } from './components/DataExplorerView';
import { SnapshotClosureModal } from './components/SnapshotClosureModal';
import {
  ProjectFormModal,
  type ProjectModalMode,
} from './components/ProjectFormModal';
import { ImportModal } from './components/ImportModal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { ToastBanner, type ToastMessage } from './components/ui/StatusIndicators';

const EMPTY_SNAPSHOT: DatabaseSnapshot = {
  projects: [],
  vendors: [],
  parts: [],
  projectBom: [],
  referenceData: buildDefaultReferenceData(),
  statusHistory: [],
  snapshots: [],
  runRates: [],
  marketShares: [],
  asps: [],
  frozenSnapshots: [],
  actualSales: [],
  priceProtection: [],
  appSettings: [],
  counters: {
    PRJ: 0,
    VND: 0,
    PRT: 0,
    BOM: 0,
    HST: 0,
    SNP: 0,
    RR: 0,
    MS: 0,
    ASP: 0,
    SEQ: 0,
    FRZ: 0,
    ACT: 0,
    PP: 0,
  },
};

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  destructive: boolean;
  onConfirm: () => Promise<void>;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<DatabaseSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [activeSection, setActiveSection] = useState<ActiveNavSection>('projects');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [vpTab, setVpTab] = useState<VendorsPartsTab>('vendors');
  const [highlightedVpId, setHighlightedVpId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals
  const [projectModal, setProjectModal] = useState<{
    open: boolean;
    mode: ProjectModalMode;
    source: ProjectRecord | null;
  }>({ open: false, mode: 'create', source: null });
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [closeSnapshotModalOpen, setCloseSnapshotModalOpen] = useState(false);
  const [selectedOutlookSnapshotId, setSelectedOutlookSnapshotId] = useState('');
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastCounter = useRef(0);
  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    toastCounter.current += 1;
    const id = toastCounter.current;
    setToast({ id, type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr && curr.id === id ? null : curr));
    }, 4500);
  }, []);

  const refreshSnapshot = useCallback(async () => {
    const data = await funnelDal.loadSnapshot();
    setSnapshot(data);
    return data;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await funnelDal.loadSnapshot();
        if (active) setSnapshot(data);
      } catch (err) {
        if (active) {
          showToast(
            'error',
            err instanceof Error ? err.message : 'Failed to load local database.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [showToast]);

  const refLists = useMemo(() => {
    const getList = (category: ReferenceCategory, fallback: readonly string[]) => {
      const items = snapshot.referenceData
        .filter((r) => r.Category === category)
        .sort((a, b) => a.SortOrder - b.SortOrder)
        .map((r) => r.Code);
      return items.length > 0 ? items : [...fallback];
    };
    return {
      memoryGenerations: getList('MemoryGeneration', DEFAULT_MEMORY_GENERATIONS),
      moduleTypes: getList('ModuleType', DEFAULT_MODULE_TYPES),
      componentTypes: getList('ComponentType', DEFAULT_COMPONENT_TYPES),
    };
  }, [snapshot.referenceData]);

  const selectedProject = useMemo(
    () => snapshot.projects.find((p) => p.ProjectID === selectedProjectId) ?? null,
    [snapshot.projects, selectedProjectId],
  );

  const selectedProjectBom = useMemo(
    () =>
      selectedProject
        ? snapshot.projectBom.filter((b) => b.ProjectID === selectedProject.ProjectID)
        : [],
    [snapshot.projectBom, selectedProject],
  );

  const nextProjectIdPreview = useMemo(
    () => funnelDal.previewNextProjectId(snapshot),
    [snapshot],
  );

  const activeSnapshot = useMemo(
    () => snapshot.snapshots.find((s) => s.SnapshotStatus === 'Current') ?? null,
    [snapshot.snapshots],
  );

  const closedSnapshotCount = useMemo(
    () => snapshot.snapshots.filter((s) => s.SnapshotStatus === 'Closed').length,
    [snapshot.snapshots],
  );

  const handleEnsureSnapshot = useCallback(async () => {
    const snap = await funnelDal.ensureCurrentSnapshot();
    await refreshSnapshot();
    return snap;
  }, [refreshSnapshot]);

  const handleCloseCurrentSnapshot = useCallback(
    async (nextMonth: string) => {
      const result = await funnelDal.closeCurrentSnapshot(nextMonth);
      await refreshSnapshot();
      setSelectedOutlookSnapshotId(result.newCurrentSnapshot.SnapshotID);
      showToast(
        'success',
        `Closed ${result.closedSnapshot.SnapshotName} (${result.frozenRecord.FrozenRevisionID}) and opened ${result.newCurrentSnapshot.SnapshotName} as Current.`,
      );
    },
    [refreshSnapshot, showToast],
  );

  const handleTransitionStatus = useCallback(
    async (input: StatusTransitionInput) => {
      if (input.EntityType === 'Project') {
        await funnelDal.transitionProjectLifeCycle(input);
        await refreshSnapshot();
        showToast('success', `Recorded Life Cycle transition for ${input.EntityID} → ${input.NewStatus}.`);
      } else {
        await funnelDal.transitionBomDesignStatus(input);
        await refreshSnapshot();
        showToast('success', `Recorded Design Status transition for ${input.EntityID} → ${input.NewStatus}.`);
      }
    },
    [refreshSnapshot, showToast],
  );

  const handleUpsertRunRate = useCallback(
    async (params: {
      SnapshotID: string;
      ProjectID: string;
      ProductionPeriod: string;
      RunRateMu: number | null;
      Source?: string;
      Comment?: string;
    }) => {
      try {
        await funnelDal.upsertRunRate(params);
        await refreshSnapshot();
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Unable to save Run Rate.');
        throw err;
      }
    },
    [refreshSnapshot, showToast],
  );

  const handleUpsertMarketShare = useCallback(
    async (params: {
      SnapshotID: string;
      BOMID: string;
      ProductionPeriod: string;
      MarketShare: number | null;
      Comment?: string;
    }) => {
      try {
        await funnelDal.upsertMarketShare(params);
        await refreshSnapshot();
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Unable to save Market Share.');
        throw err;
      }
    },
    [refreshSnapshot, showToast],
  );

  const handleUpsertAsp = useCallback(
    async (params: {
      SnapshotID: string;
      PartID: string;
      ProductionPeriod: string;
      ASPUSD: number | null;
      Comment?: string;
    }) => {
      try {
        await funnelDal.upsertAsp(params);
        await refreshSnapshot();
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Unable to save ASP.');
        throw err;
      }
    },
    [refreshSnapshot, showToast],
  );

  const handleUpsertActualSales = useCallback(
    async (params: {
      PartID: string;
      ProductionPeriod: string;
      DirectUnitsMu: number | null;
      DistiUnitsMu: number | null;
      BaseASPUSD: number | null;
      DistiMargin?: number;
      Comment?: string;
    }) => {
      try {
        await funnelDal.upsertActualSales(params);
        await refreshSnapshot();
        showToast('success', `Saved Actual Sales for ${params.ProductionPeriod}.`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Unable to save Actual Sales.');
        throw err;
      }
    },
    [refreshSnapshot, showToast],
  );

  const handleUpsertPriceProtection = useCallback(
    async (params: {
      ProductionPeriod: string;
      PPAdjustment: number;
      Comment?: string;
    }) => {
      try {
        await funnelDal.upsertPriceProtection(params);
        await refreshSnapshot();
        showToast('success', `Saved Price Protection for ${params.ProductionPeriod}.`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Unable to save Price Protection.');
        throw err;
      }
    },
    [refreshSnapshot, showToast],
  );

  const handleClearPriceProtection = useCallback(
    async (productionPeriod: string) => {
      try {
        await funnelDal.clearPriceProtection(productionPeriod);
        await refreshSnapshot();
        showToast('success', `Cleared Price Protection record for ${productionPeriod}.`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Unable to clear Price Protection.');
        throw err;
      }
    },
    [refreshSnapshot, showToast],
  );

  // Sample Data loader
  const handleLoadSampleData = useCallback(() => {
    const executeLoad = async () => {
      const sample = buildSampleSnapshot();
      const saved = await funnelDal.replaceSnapshot(sample);
      setSnapshot(saved);
      setSelectedProjectId(null);
      setActiveSection('projects');
      showToast(
        'success',
        `Loaded sample test dataset: ${saved.projects.length} projects, ${saved.vendors.length} vendors, ${saved.parts.length} parts, ${saved.projectBom.length} BOM lines.`,
      );
    };

    if (snapshot.projects.length > 0 || snapshot.vendors.length > 0 || snapshot.parts.length > 0) {
      setConfirmState({
        title: 'Replace current database with sample data?',
        message:
          'Loading sample data will replace the records currently stored in this browser. Export to Excel (.xlsx) first if you want to keep your existing data.',
        confirmLabel: 'Replace with Sample Data',
        destructive: true,
        onConfirm: executeLoad,
      });
    } else {
      executeLoad().catch((err) => {
        showToast('error', err instanceof Error ? err.message : 'Failed to load sample data.');
      });
    }
  }, [snapshot.projects.length, snapshot.vendors.length, snapshot.parts.length, showToast]);

  const handleClearDatabase = useCallback(() => {
    setConfirmState({
      title: 'Clear local database?',
      message:
        'This deletes all Projects, Vendors, Parts, and Project BOM records from IndexedDB and restores default reference lists. Export to Excel first to keep a backup.',
      confirmLabel: 'Clear Database',
      destructive: true,
      onConfirm: async () => {
        const empty = await funnelDal.clearDatabase();
        setSnapshot(empty);
        setSelectedProjectId(null);
        showToast('success', 'Database cleared.');
      },
    });
  }, [showToast]);

  const handleExportExcel = useCallback(() => {
    try {
      exportDatabaseToXlsx(snapshot);
      showToast('success', 'Exported SKH_Funnel_Manager_V2_Database (.xlsx).');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed.');
    }
  }, [snapshot, showToast]);

  const handleApplyImport = useCallback(
    async (nextSnapshot: DatabaseSnapshot, summary: ImportSummary) => {
      const saved = await funnelDal.replaceSnapshot(nextSnapshot);
      setSnapshot(saved);
      setSelectedProjectId(null);
      showToast(
        'success',
        `Imported (${summary.mode}): ${summary.projectsAdded + summary.projectsUpdated} projects, ${summary.vendorsAdded + summary.vendorsUpdated} vendors, ${summary.partsAdded + summary.partsUpdated} parts, ${summary.bomAdded + summary.bomUpdated} BOM lines.`,
      );
    },
    [showToast],
  );

  // Project CRUD
  const handleSubmitProject = async (payload: {
    mode: ProjectModalMode;
    sourceProjectId?: string;
    input: ProjectInput;
    copyBom: boolean;
  }) => {
    if (payload.mode === 'create') {
      const created = await funnelDal.createProject(payload.input);
      await refreshSnapshot();
      showToast('success', `Created ${created.ProjectID} (${created.ProjectName}).`);
    } else if (payload.mode === 'edit' && payload.sourceProjectId) {
      const updated = await funnelDal.updateProject(payload.sourceProjectId, payload.input);
      await refreshSnapshot();
      showToast('success', `Updated ${updated.ProjectID}.`);
    } else if (payload.mode === 'clone' && payload.sourceProjectId) {
      const result = await funnelDal.cloneProject(
        payload.sourceProjectId,
        payload.input,
        payload.copyBom,
      );
      await refreshSnapshot();
      setSelectedProjectId(result.project.ProjectID);
      showToast(
        'success',
        `Cloned to ${result.project.ProjectID}${payload.copyBom ? ` with ${result.copiedBom.length} BOM part(s) reset to Not Started` : ''}.`,
      );
    }
  };

  const handleDeleteProject = (project: ProjectRecord) => {
    const bomCount = snapshot.projectBom.filter((b) => b.ProjectID === project.ProjectID).length;
    setConfirmState({
      title: `Delete project ${project.ProjectID}?`,
      message: `Deletes "${project.ProjectName}"${bomCount > 0 ? ` and ${bomCount} associated BOM line(s)` : ''}. This cannot be undone.`,
      confirmLabel: 'Delete Project',
      destructive: true,
      onConfirm: async () => {
        await funnelDal.deleteProject(project.ProjectID);
        await refreshSnapshot();
        if (selectedProjectId === project.ProjectID) setSelectedProjectId(null);
        showToast('success', `Deleted ${project.ProjectID}.`);
      },
    });
  };

  // BOM CRUD
  const handleSaveBomItem = async (bomId: string | null, input: ProjectBomInput) => {
    try {
      if (bomId) {
        await funnelDal.updateBomItem(bomId, input);
        await refreshSnapshot();
        showToast('success', `Updated BOM line ${bomId}.`);
      } else {
        const created = await funnelDal.createBomItem(input);
        await refreshSnapshot();
        showToast('success', `Added ${created.BOMID} to project BOM.`);
      }
    } catch (err) {
      if (err instanceof DalValidationError) throw err;
      showToast('error', err instanceof Error ? err.message : 'Unable to save BOM line.');
      throw err;
    }
  };

  const handleDeleteBomItem = (item: ProjectBomRecord, partLabel: string) => {
    setConfirmState({
      title: `Remove ${partLabel} from BOM?`,
      message: `Deletes BOM line ${item.BOMID} from this project.`,
      confirmLabel: 'Remove',
      destructive: true,
      onConfirm: async () => {
        await funnelDal.deleteBomItem(item.BOMID);
        await refreshSnapshot();
        showToast('success', `Removed ${item.BOMID}.`);
      },
    });
  };

  // Vendor CRUD
  const handleSaveVendor = async (vendorId: string | null, input: VendorInput) => {
    if (vendorId) {
      const updated = await funnelDal.updateVendor(vendorId, input);
      await refreshSnapshot();
      showToast('success', `Updated vendor ${updated.VendorName}.`);
    } else {
      const created = await funnelDal.createVendor(input);
      await refreshSnapshot();
      showToast('success', `Created vendor ${created.VendorName} (${created.VendorID}).`);
    }
  };

  const handleDeleteVendor = (vendor: VendorRecord) => {
    setConfirmState({
      title: `Delete vendor "${vendor.VendorName}"?`,
      message: `Deletes ${vendor.VendorID}. Vendors referenced by existing parts cannot be deleted.`,
      confirmLabel: 'Delete Vendor',
      destructive: true,
      onConfirm: async () => {
        try {
          await funnelDal.deleteVendor(vendor.VendorID);
          await refreshSnapshot();
          showToast('success', `Deleted vendor ${vendor.VendorName}.`);
        } catch (err) {
          showToast('error', err instanceof Error ? err.message : 'Cannot delete vendor.');
        }
      },
    });
  };

  // Part CRUD
  const handleSavePart = async (partId: string | null, input: PartInput) => {
    if (partId) {
      const updated = await funnelDal.updatePart(partId, input);
      await refreshSnapshot();
      showToast('success', `Updated part ${updated.PartNumber}.`);
    } else {
      const created = await funnelDal.createPart(input);
      await refreshSnapshot();
      showToast('success', `Created part ${created.PartNumber} (${created.PartID}).`);
    }
  };

  const handleDeletePart = (part: PartRecord) => {
    setConfirmState({
      title: `Delete part "${part.PartNumber}"?`,
      message: `Deletes ${part.PartID}. Parts currently used in any Project BOM cannot be deleted.`,
      confirmLabel: 'Delete Part',
      destructive: true,
      onConfirm: async () => {
        try {
          await funnelDal.deletePart(part.PartID);
          await refreshSnapshot();
          showToast('success', `Deleted part ${part.PartNumber}.`);
        } catch (err) {
          showToast('error', err instanceof Error ? err.message : 'Cannot delete part.');
        }
      },
    });
  };

  // Reference Data CRUD
  const handleAddReference = async (category: ReferenceCategory, code: string) => {
    await funnelDal.addReferenceItem(category, code);
    await refreshSnapshot();
    showToast('success', `Added "${code}" to ${category}.`);
  };

  const handleRemoveReference = async (category: ReferenceCategory, code: string) => {
    await funnelDal.removeReferenceItem(category, code);
    await refreshSnapshot();
    showToast('success', `Removed "${code}" from ${category}.`);
  };

  const handleRunConfirm = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
    } finally {
      setConfirmBusy(false);
      setConfirmState(null);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => {
          setActiveSection(sec);
          if (sec === 'projects') setSelectedProjectId(null);
          setHighlightedVpId(null);
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        projectCount={snapshot.projects.length}
        vendorCount={snapshot.vendors.length}
        partCount={snapshot.parts.length}
        bomCount={snapshot.projectBom.length}
        actualSalesCount={(snapshot.actualSales ?? []).length}
        activeSnapshotName={activeSnapshot?.SnapshotName}
        closedSnapshotCount={closedSnapshotCount}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          snapshot={snapshot}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onExportExcel={handleExportExcel}
          onOpenImport={() => setImportModalOpen(true)}
          onLoadSampleData={handleLoadSampleData}
          onJumpToProject={(projectId) => {
            setActiveSection('projects');
            setSelectedProjectId(projectId);
          }}
          onJumpToVendor={(vendorId) => {
            setActiveSection('vendors-parts');
            setVpTab('vendors');
            setHighlightedVpId(vendorId);
          }}
          onJumpToPart={(partId) => {
            setActiveSection('vendors-parts');
            setVpTab('parts');
            setHighlightedVpId(partId);
          }}
        />

        <main className="flex-1 p-4 lg:p-5 min-w-0">
          {loading ? (
            <div className="space-y-3">
              <div className="h-7 w-48 animate-pulse rounded bg-slate-200/70" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-slate-200/50" />
              <div className="h-72 w-full animate-pulse rounded-lg bg-slate-200/50" />
            </div>
          ) : activeSection === 'projects' && selectedProject ? (
            <ProjectDetailView
              snapshot={snapshot}
              activeSnapshot={activeSnapshot}
              project={selectedProject}
              allProjects={snapshot.projects}
              bomItems={selectedProjectBom}
              allBomItems={snapshot.projectBom}
              vendors={snapshot.vendors}
              parts={snapshot.parts}
              componentTypes={refLists.componentTypes}
              onBack={() => setSelectedProjectId(null)}
              onEditProject={(prj) =>
                setProjectModal({ open: true, mode: 'edit', source: prj })
              }
              onCloneProject={(prj) =>
                setProjectModal({ open: true, mode: 'clone', source: prj })
              }
              onDeleteProject={handleDeleteProject}
              onSaveBomItem={handleSaveBomItem}
              onDeleteBomItem={handleDeleteBomItem}
              onTransitionStatus={handleTransitionStatus}
              onEnsureSnapshot={handleEnsureSnapshot}
              onUpsertMarketShare={handleUpsertMarketShare}
              onNavigateToParts={() => {
                setActiveSection('vendors-parts');
                setVpTab(snapshot.vendors.length === 0 ? 'vendors' : 'parts');
              }}
            />
          ) : activeSection === 'projects' ? (
            <ProjectsView
              projects={snapshot.projects}
              projectBom={snapshot.projectBom}
              runRates={snapshot.runRates}
              activeSnapshotId={activeSnapshot?.SnapshotID ?? null}
              memoryGenerations={refLists.memoryGenerations}
              moduleTypes={refLists.moduleTypes}
              onNewProject={() =>
                setProjectModal({ open: true, mode: 'create', source: null })
              }
              onEditProject={(prj) =>
                setProjectModal({ open: true, mode: 'edit', source: prj })
              }
              onCloneProject={(prj) =>
                setProjectModal({ open: true, mode: 'clone', source: prj })
              }
              onDeleteProject={handleDeleteProject}
              onOpenProject={(id) => setSelectedProjectId(id)}
              onLoadSampleData={handleLoadSampleData}
              onClearDatabase={handleClearDatabase}
            />
          ) : activeSection === 'run-rate' ? (
            <RunRateView
              snapshot={snapshot}
              activeSnapshot={activeSnapshot}
              memoryGenerations={refLists.memoryGenerations}
              moduleTypes={refLists.moduleTypes}
              onEnsureSnapshot={handleEnsureSnapshot}
              onUpsertRunRate={handleUpsertRunRate}
              onUpsertMarketShare={handleUpsertMarketShare}
              onOpenCloseSnapshotModal={() => setCloseSnapshotModalOpen(true)}
              onOpenProject={(id) => {
                setActiveSection('projects');
                setSelectedProjectId(id);
              }}
            />
          ) : activeSection === 'pricing' ? (
            <PricingView
              snapshot={snapshot}
              activeSnapshot={activeSnapshot}
              componentTypes={refLists.componentTypes}
              onEnsureSnapshot={handleEnsureSnapshot}
              onUpsertAsp={handleUpsertAsp}
              onOpenCloseSnapshotModal={() => setCloseSnapshotModalOpen(true)}
            />
          ) : activeSection === 'revenue-outlook' ? (
            <RevenueOutlookView
              snapshot={snapshot}
              selectedSnapshotId={
                selectedOutlookSnapshotId || activeSnapshot?.SnapshotID || ''
              }
              onSelectSnapshotId={setSelectedOutlookSnapshotId}
              onOpenCloseSnapshotModal={() => setCloseSnapshotModalOpen(true)}
              memoryGenerations={refLists.memoryGenerations}
              moduleTypes={refLists.moduleTypes}
              componentTypes={refLists.componentTypes}
              onLoadSampleData={handleLoadSampleData}
              onOpenProject={(id) => {
                setActiveSection('projects');
                setSelectedProjectId(id);
              }}
            />
          ) : activeSection === 'actual-sales' ? (
            <ActualSalesView
              snapshot={snapshot}
              componentTypes={refLists.componentTypes}
              onUpsertActualSales={handleUpsertActualSales}
              onUpsertPriceProtection={handleUpsertPriceProtection}
              onClearPriceProtection={handleClearPriceProtection}
              onLoadSampleData={handleLoadSampleData}
              onNavigateToParts={() => {
                setActiveSection('vendors-parts');
                setVpTab(snapshot.vendors.length === 0 ? 'vendors' : 'parts');
              }}
            />
          ) : activeSection === 'data-explorer' ? (
            <DataExplorerView
              snapshot={snapshot}
              activeSnapshotId={
                selectedOutlookSnapshotId || activeSnapshot?.SnapshotID || ''
              }
            />
          ) : (
            <VendorsPartsView
              activeTab={vpTab}
              onTabChange={(t) => {
                setVpTab(t);
                setHighlightedVpId(null);
              }}
              highlightedId={highlightedVpId}
              vendors={snapshot.vendors}
              parts={snapshot.parts}
              projectBom={snapshot.projectBom}
              referenceData={snapshot.referenceData}
              componentTypes={refLists.componentTypes}
              onSaveVendor={handleSaveVendor}
              onDeleteVendor={handleDeleteVendor}
              onSavePart={handleSavePart}
              onDeletePart={handleDeletePart}
              onAddReference={handleAddReference}
              onRemoveReference={handleRemoveReference}
            />
          )}
        </main>
      </div>

      {/* Project Create / Edit / Clone Modal */}
      <ProjectFormModal
        open={projectModal.open}
        mode={projectModal.mode}
        sourceProject={projectModal.source}
        sourceBomCount={
          projectModal.source
            ? snapshot.projectBom.filter(
                (b) => b.ProjectID === projectModal.source?.ProjectID,
              ).length
            : 0
        }
        nextProjectIdPreview={nextProjectIdPreview}
        memoryGenerations={refLists.memoryGenerations}
        moduleTypes={refLists.moduleTypes}
        onClose={() => setProjectModal({ open: false, mode: 'create', source: null })}
        onSubmit={handleSubmitProject}
      />

      {/* Import DB Modal */}
      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        currentSnapshot={snapshot}
        onApplyImport={handleApplyImport}
      />

      {/* Monthly Snapshot Closure Modal */}
      <SnapshotClosureModal
        open={closeSnapshotModalOpen}
        snapshot={snapshot}
        currentSnapshot={activeSnapshot}
        onClose={() => setCloseSnapshotModalOpen(false)}
        onConfirmClose={handleCloseCurrentSnapshot}
      />

      {/* Custom Confirmation Dialog */}
      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.title ?? ''}
        message={confirmState?.message ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        busy={confirmBusy}
        onConfirm={handleRunConfirm}
        onCancel={() => {
          if (!confirmBusy) setConfirmState(null);
        }}
      />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
