import type { DataStorageAdapter } from './adapter';
import { IndexedDbStorageAdapter } from './indexedDbAdapter';
import type {
  ActualSalesRecord,
  AppSettingRecord,
  AspRecord,
  DatabaseSnapshot,
  DeviceDesignStatus,
  FrozenSnapshotPayload,
  FrozenSnapshotRecord,
  IdCounters,
  MarketShareRecord,
  PartInput,
  PartRecord,
  PriceProtectionRecord,
  ProjectBomInput,
  ProjectBomRecord,
  ProjectInput,
  ProjectLifeCycle,
  ProjectRecord,
  ReferenceCategory,
  ReferenceDataRecord,
  RunRateRecord,
  SnapshotRecord,
  StatusHistoryRecord,
  StatusTransitionInput,
  VendorInput,
  VendorRecord,
} from './types';
import {
  buildClonedBomInputs,
  buildDefaultReferenceData,
  formatEntityId,
  generateProjectName,
  getUtcNowIso,
  isValidDeviceDesignStatus,
  isValidProjectLifeCycle,
  isValidQuarter,
  normalizeDramProcessNode,
  normalizeQuarter,
  parseEntityIdNumber,
  validateBomInput,
  validatePartInput,
  validateProjectInput,
  validateVendorInput,
} from '../utils/businessRules';
import {
  CALC_VERSION,
  evaluateBomEligibility,
  evaluateProjectEligibility,
  formatSnapshotMonthName,
  getCurrentSnapshotMonth,
  isBomTransitionCrossingEligibility,
  isProjectCancellationTransition,
  parseQuarter,
} from '../engine/calculations';
import { getNextSnapshotMonth, validateSnapshotIntegrity } from '../engine/outlook';
import { DEFAULT_DISTI_MARGIN, roundPp6 } from '../engine/actuals';

export class DalValidationError extends Error {
  readonly fieldErrors: Record<string, string>;

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = 'DalValidationError';
    this.fieldErrors = fieldErrors;
  }
}

function makeOperationId(): string {
  return `OP-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export class FunnelDataAccessLayer {
  private readonly adapter: DataStorageAdapter;

  constructor(adapter: DataStorageAdapter = new IndexedDbStorageAdapter()) {
    this.adapter = adapter;
  }

  get adapterName(): string {
    return this.adapter.adapterName;
  }

  async loadSnapshot(): Promise<DatabaseSnapshot> {
    const snapshot = await this.adapter.loadSnapshot();
    const synced = this.syncCountersFromRecords(snapshot);
    return { ...snapshot, counters: synced };
  }

  async replaceSnapshot(snapshot: DatabaseSnapshot): Promise<DatabaseSnapshot> {
    const syncedCounters = this.syncCountersFromRecords(snapshot);
    const next: DatabaseSnapshot = {
      ...snapshot,
      statusHistory: snapshot.statusHistory ?? [],
      snapshots: snapshot.snapshots ?? [],
      runRates: snapshot.runRates ?? [],
      marketShares: snapshot.marketShares ?? [],
      asps: snapshot.asps ?? [],
      frozenSnapshots: snapshot.frozenSnapshots ?? [],
      actualSales: snapshot.actualSales ?? [],
      priceProtection: snapshot.priceProtection ?? [],
      appSettings: snapshot.appSettings ?? [],
      counters: syncedCounters,
    };
    await this.adapter.saveSnapshot(next);
    return next;
  }

  async clearDatabase(): Promise<DatabaseSnapshot> {
    await this.adapter.clearAll();
    return this.loadSnapshot();
  }

  syncCountersFromRecords(snapshot: DatabaseSnapshot): IdCounters {
    const c = snapshot.counters ?? ({} as Partial<IdCounters>);
    let maxPrj = c.PRJ ?? 0;
    let maxVnd = c.VND ?? 0;
    let maxPrt = c.PRT ?? 0;
    let maxBom = c.BOM ?? 0;
    let maxHst = c.HST ?? 0;
    let maxSnp = c.SNP ?? 0;
    let maxRr = c.RR ?? 0;
    let maxMs = c.MS ?? 0;
    let maxAsp = c.ASP ?? 0;
    let maxSeq = c.SEQ ?? 0;
    let maxFrz = c.FRZ ?? 0;
    let maxAct = c.ACT ?? 0;
    let maxPp = c.PP ?? 0;

    for (const p of snapshot.projects ?? []) {
      maxPrj = Math.max(maxPrj, parseEntityIdNumber(p.ProjectID, 'PRJ'));
    }
    for (const v of snapshot.vendors ?? []) {
      maxVnd = Math.max(maxVnd, parseEntityIdNumber(v.VendorID, 'VND'));
    }
    for (const pt of snapshot.parts ?? []) {
      maxPrt = Math.max(maxPrt, parseEntityIdNumber(pt.PartID, 'PRT'));
    }
    for (const b of snapshot.projectBom ?? []) {
      maxBom = Math.max(maxBom, parseEntityIdNumber(b.BOMID, 'BOM'));
    }
    for (const h of snapshot.statusHistory ?? []) {
      maxHst = Math.max(maxHst, parseEntityIdNumber(h.HistoryID, 'HST'));
      maxSeq = Math.max(maxSeq, Number(h.RecordedSequence) || 0);
    }
    for (const s of snapshot.snapshots ?? []) {
      maxSnp = Math.max(maxSnp, parseEntityIdNumber(s.SnapshotID, 'SNP'));
    }
    for (const r of snapshot.runRates ?? []) {
      maxRr = Math.max(maxRr, parseEntityIdNumber(r.RunRateID, 'RR'));
    }
    for (const m of snapshot.marketShares ?? []) {
      maxMs = Math.max(maxMs, parseEntityIdNumber(m.MarketShareID, 'MS'));
    }
    for (const a of snapshot.asps ?? []) {
      maxAsp = Math.max(maxAsp, parseEntityIdNumber(a.ASPID, 'ASP'));
    }
    for (const f of snapshot.frozenSnapshots ?? []) {
      maxFrz = Math.max(maxFrz, parseEntityIdNumber(f.FrozenRevisionID, 'FRZ'));
    }
    for (const act of snapshot.actualSales ?? []) {
      maxAct = Math.max(maxAct, parseEntityIdNumber(act.ActualSalesID, 'ACT'));
    }
    for (const pp of snapshot.priceProtection ?? []) {
      maxPp = Math.max(maxPp, parseEntityIdNumber(pp.PriceProtectionID, 'PP'));
    }

    return {
      PRJ: maxPrj,
      VND: maxVnd,
      PRT: maxPrt,
      BOM: maxBom,
      HST: maxHst,
      SNP: maxSnp,
      RR: maxRr,
      MS: maxMs,
      ASP: maxAsp,
      SEQ: maxSeq,
      FRZ: maxFrz,
      ACT: maxAct,
      PP: maxPp,
    };
  }

  previewNextProjectId(snapshot: DatabaseSnapshot): string {
    const counters = this.syncCountersFromRecords(snapshot);
    return formatEntityId('PRJ', counters.PRJ + 1);
  }

  /**
   * Ensures exactly one "Current" snapshot exists when needed (defaulting to current month).
   * Never creates fake closed historical snapshots.
   */
  async ensureCurrentSnapshot(preferredMonth?: string): Promise<SnapshotRecord> {
    const snapshot = await this.loadSnapshot();
    const existingCurrent = snapshot.snapshots.find((s) => s.SnapshotStatus === 'Current');
    if (existingCurrent) return existingCurrent;

    const counters = this.syncCountersFromRecords(snapshot);
    counters.SNP += 1;
    const month = preferredMonth ?? getCurrentSnapshotMonth();
    const now = getUtcNowIso();
    const current: SnapshotRecord = {
      SnapshotID: formatEntityId('SNP', counters.SNP),
      SnapshotName: formatSnapshotMonthName(month),
      SnapshotMonth: month,
      SnapshotStatus: 'Current',
      CreatedAt: now,
      ClosedAt: '',
      CalcVersion: CALC_VERSION,
      StatusHistorySequence: counters.SEQ,
      FrozenRevisionID: '',
      RecordVersion: 1,
    };

    await this.adapter.saveSnapshotRecord(current);
    await this.adapter.saveCounters(counters);
    return current;
  }

  /**
   * Validates integrity, freezes an immutable snapshot payload for the closing Current snapshot,
   * marks it Closed (read-only forever), creates the next Current snapshot, and copies active
   * RunRate / MarketShare / ASP rows forward into the new Current snapshot.
   */
  async closeCurrentSnapshot(nextMonthOverride?: string): Promise<{
    closedSnapshot: SnapshotRecord;
    newCurrentSnapshot: SnapshotRecord;
    frozenRecord: FrozenSnapshotRecord;
  }> {
    const db = await this.loadSnapshot();
    const current = db.snapshots.find((s) => s.SnapshotStatus === 'Current');
    if (!current) {
      throw new DalValidationError('No active Current snapshot found to close.');
    }

    const report = validateSnapshotIntegrity(db, current.SnapshotID);
    if (!report.valid) {
      const sample = report.blockingErrors
        .slice(0, 3)
        .map((e) => `${e.entity} ${e.id}: ${e.message}`)
        .join('; ');
      throw new DalValidationError(
        `Snapshot closure blocked by ${report.blockingErrors.length} integrity error(s): ${sample}`,
        { integrity: sample },
      );
    }

    const counters = this.syncCountersFromRecords(db);
    const now = getUtcNowIso();
    counters.FRZ += 1;
    const frozenRevisionId = formatEntityId('FRZ', counters.FRZ);

    const closingRunRates = db.runRates.filter((r) => r.SnapshotID === current.SnapshotID);
    const closingMarketShares = db.marketShares.filter(
      (m) => m.SnapshotID === current.SnapshotID,
    );
    const closingAsps = db.asps.filter((a) => a.SnapshotID === current.SnapshotID);

    const frozenPayload: FrozenSnapshotPayload = {
      projects: structuredClone(db.projects),
      vendors: structuredClone(db.vendors),
      parts: structuredClone(db.parts),
      projectBom: structuredClone(db.projectBom),
      statusHistory: structuredClone(db.statusHistory),
      runRates: structuredClone(closingRunRates),
      marketShares: structuredClone(closingMarketShares),
      asps: structuredClone(closingAsps),
    };

    const frozenRecord: FrozenSnapshotRecord = {
      FrozenRevisionID: frozenRevisionId,
      SnapshotID: current.SnapshotID,
      SnapshotMonth: current.SnapshotMonth,
      ClosedAt: now,
      CalcVersion: CALC_VERSION,
      StatusHistorySequence: counters.SEQ,
      PayloadJSON: JSON.stringify(frozenPayload),
    };

    const closedSnapshot: SnapshotRecord = {
      ...current,
      SnapshotStatus: 'Closed',
      ClosedAt: now,
      CalcVersion: CALC_VERSION,
      StatusHistorySequence: counters.SEQ,
      FrozenRevisionID: frozenRevisionId,
      RecordVersion: current.RecordVersion + 1,
    };

    const nextMonth =
      nextMonthOverride && /^\d{4}-\d{2}$/.test(nextMonthOverride.trim())
        ? nextMonthOverride.trim()
        : getNextSnapshotMonth(current.SnapshotMonth);

    counters.SNP += 1;
    const newCurrentSnapshot: SnapshotRecord = {
      SnapshotID: formatEntityId('SNP', counters.SNP),
      SnapshotName: formatSnapshotMonthName(nextMonth),
      SnapshotMonth: nextMonth,
      SnapshotStatus: 'Current',
      CreatedAt: now,
      ClosedAt: '',
      CalcVersion: CALC_VERSION,
      StatusHistorySequence: counters.SEQ,
      FrozenRevisionID: '',
      RecordVersion: 1,
    };

    // Roll forward editable forecast baselines to the new Current snapshot
    const nextRunRates: RunRateRecord[] = closingRunRates.map((r) => {
      counters.RR += 1;
      return {
        ...r,
        RunRateID: formatEntityId('RR', counters.RR),
        SnapshotID: newCurrentSnapshot.SnapshotID,
        UpdatedAt: now,
        RecordVersion: 1,
      };
    });

    const nextMarketShares: MarketShareRecord[] = closingMarketShares.map((m) => {
      counters.MS += 1;
      return {
        ...m,
        MarketShareID: formatEntityId('MS', counters.MS),
        SnapshotID: newCurrentSnapshot.SnapshotID,
        UpdatedAt: now,
        RecordVersion: 1,
      };
    });

    const nextAsps: AspRecord[] = closingAsps.map((a) => {
      counters.ASP += 1;
      return {
        ...a,
        ASPID: formatEntityId('ASP', counters.ASP),
        SnapshotID: newCurrentSnapshot.SnapshotID,
        UpdatedAt: now,
        RecordVersion: 1,
      };
    });

    const updatedDb: DatabaseSnapshot = {
      ...db,
      snapshots: [
        ...db.snapshots.map((s) => (s.SnapshotID === current.SnapshotID ? closedSnapshot : s)),
        newCurrentSnapshot,
      ],
      runRates: [...db.runRates, ...nextRunRates],
      marketShares: [...db.marketShares, ...nextMarketShares],
      asps: [...db.asps, ...nextAsps],
      frozenSnapshots: [...(db.frozenSnapshots ?? []), frozenRecord],
      counters,
    };

    await this.adapter.saveSnapshot(updatedDb);
    return { closedSnapshot, newCurrentSnapshot, frozenRecord };
  }

  private buildHistoryEntry(
    counters: IdCounters,
    params: {
      EntityType: 'Project' | 'BOM';
      EntityID: string;
      RecordType: 'Created' | 'Transition' | 'Checkpoint' | 'Correction';
      PreviousStatus: string;
      NewStatus: string;
      EffectiveQuarter: string;
      StateJSON: Record<string, unknown>;
      SupersedesHistoryID?: string;
      OperationID?: string;
      RecordedAt?: string;
    },
  ): StatusHistoryRecord {
    counters.HST += 1;
    counters.SEQ += 1;
    return {
      HistoryID: formatEntityId('HST', counters.HST),
      EntityType: params.EntityType,
      EntityID: params.EntityID,
      RecordType: params.RecordType,
      PreviousStatus: params.PreviousStatus,
      NewStatus: params.NewStatus,
      EffectiveQuarter: normalizeQuarter(params.EffectiveQuarter),
      RecordedAt: params.RecordedAt ?? getUtcNowIso(),
      RecordedSequence: counters.SEQ,
      SupersedesHistoryID: params.SupersedesHistoryID ?? '',
      StateJSON: JSON.stringify(params.StateJSON),
      OperationID: params.OperationID ?? makeOperationId(),
    };
  }

  async createProject(input: ProjectInput): Promise<ProjectRecord> {
    const cleaned: ProjectInput = {
      Customer: input.Customer.trim() || 'SK hynix',
      MemoryGeneration: input.MemoryGeneration.trim(),
      Speed: input.Speed.trim(),
      DRAMProcessNode: normalizeDramProcessNode(input.DRAMProcessNode),
      ModuleType: input.ModuleType.trim(),
      Platform: input.Platform.trim(),
      Remark: input.Remark.trim(),
      OriginalMPStart: normalizeQuarter(input.OriginalMPStart),
      CurrentMPStart: normalizeQuarter(input.CurrentMPStart),
      OriginalEOL: normalizeQuarter(input.OriginalEOL),
      CurrentEOL: normalizeQuarter(input.CurrentEOL),
      LifeCycle: input.LifeCycle || 'Identified',
      LifeCycleEffectiveQuarter: normalizeQuarter(input.LifeCycleEffectiveQuarter),
      ProjectComment: input.ProjectComment.trim(),
    };

    const validation = validateProjectInput(cleaned);
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted project fields.', validation.errors);
    }
    if (cleaned.LifeCycle === 'Cancelled' && !cleaned.LifeCycleEffectiveQuarter) {
      throw new DalValidationError('Effective quarter is required when creating a Cancelled project.', {
        LifeCycleEffectiveQuarter: 'Required for Cancelled projects (YYYY-Q#).',
      });
    }

    const snapshot = await this.loadSnapshot();
    const counters = this.syncCountersFromRecords(snapshot);
    counters.PRJ += 1;

    const now = getUtcNowIso();
    const record: ProjectRecord = {
      ProjectID: formatEntityId('PRJ', counters.PRJ),
      ...cleaned,
      ProjectName: generateProjectName(cleaned),
      CreatedAt: now,
      UpdatedAt: now,
      RecordVersion: 1,
    };

    const historyEntry = this.buildHistoryEntry(counters, {
      EntityType: 'Project',
      EntityID: record.ProjectID,
      RecordType: 'Created',
      PreviousStatus: '',
      NewStatus: record.LifeCycle,
      EffectiveQuarter: record.LifeCycleEffectiveQuarter || record.CurrentMPStart || '',
      RecordedAt: now,
      StateJSON: {
        ProjectName: record.ProjectName,
        CurrentEOL: record.CurrentEOL,
        Comment: record.ProjectComment,
      },
    });

    await this.adapter.saveProject(record);
    await this.adapter.appendStatusHistory(historyEntry);
    await this.adapter.saveCounters(counters);
    return record;
  }

  async updateProject(projectId: string, input: ProjectInput): Promise<ProjectRecord> {
    const snapshot = await this.loadSnapshot();
    const existing = snapshot.projects.find((p) => p.ProjectID === projectId);
    if (!existing) {
      throw new DalValidationError(`Project ${projectId} not found.`);
    }

    const cleaned: ProjectInput = {
      Customer: input.Customer.trim(),
      MemoryGeneration: input.MemoryGeneration.trim(),
      Speed: input.Speed.trim(),
      DRAMProcessNode: normalizeDramProcessNode(input.DRAMProcessNode),
      ModuleType: input.ModuleType.trim(),
      Platform: input.Platform.trim(),
      Remark: input.Remark.trim(),
      OriginalMPStart: normalizeQuarter(input.OriginalMPStart),
      CurrentMPStart: normalizeQuarter(input.CurrentMPStart),
      OriginalEOL: normalizeQuarter(input.OriginalEOL),
      CurrentEOL: normalizeQuarter(input.CurrentEOL),
      LifeCycle: input.LifeCycle,
      LifeCycleEffectiveQuarter: normalizeQuarter(input.LifeCycleEffectiveQuarter),
      ProjectComment: input.ProjectComment.trim(),
    };

    const validation = validateProjectInput(cleaned);
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted project fields.', validation.errors);
    }

    const lcChanged = existing.LifeCycle !== cleaned.LifeCycle;
    const lcEffChanged =
      existing.LifeCycleEffectiveQuarter !== cleaned.LifeCycleEffectiveQuarter;

    if (
      isProjectCancellationTransition(existing.LifeCycle, cleaned.LifeCycle) &&
      !cleaned.LifeCycleEffectiveQuarter
    ) {
      throw new DalValidationError(
        cleaned.LifeCycle === 'Cancelled'
          ? 'Effective quarter is required when cancelling a project.'
          : 'Effective quarter is required when resuming a cancelled project.',
        { LifeCycleEffectiveQuarter: 'Required canonical YYYY-Q# quarter.' },
      );
    }

    const now = getUtcNowIso();
    const updated: ProjectRecord = {
      ...existing,
      ...cleaned,
      ProjectID: existing.ProjectID,
      ProjectName: generateProjectName(cleaned),
      CreatedAt: existing.CreatedAt,
      UpdatedAt: now,
      RecordVersion: existing.RecordVersion + 1,
    };

    const counters = this.syncCountersFromRecords(snapshot);
    await this.adapter.saveProject(updated);

    if (lcChanged || lcEffChanged) {
      const historyEntry = this.buildHistoryEntry(counters, {
        EntityType: 'Project',
        EntityID: updated.ProjectID,
        RecordType: 'Transition',
        PreviousStatus: existing.LifeCycle,
        NewStatus: updated.LifeCycle,
        EffectiveQuarter: updated.LifeCycleEffectiveQuarter,
        RecordedAt: now,
        StateJSON: {
          CurrentEOL: updated.CurrentEOL,
          Comment: updated.ProjectComment,
        },
      });
      await this.adapter.appendStatusHistory(historyEntry);
      await this.adapter.saveCounters(counters);
    }

    return updated;
  }

  async transitionProjectLifeCycle(
    input: StatusTransitionInput,
  ): Promise<{ project: ProjectRecord; history: StatusHistoryRecord }> {
    const snapshot = await this.loadSnapshot();
    const existing = snapshot.projects.find((p) => p.ProjectID === input.EntityID);
    if (!existing) {
      throw new DalValidationError(`Project ${input.EntityID} not found.`);
    }
    if (!isValidProjectLifeCycle(input.NewStatus)) {
      throw new DalValidationError('Select a valid Project Life Cycle.', {
        NewStatus: 'Invalid life cycle status.',
      });
    }

    const effQuarter = normalizeQuarter(input.EffectiveQuarter);
    if (effQuarter && !isValidQuarter(effQuarter)) {
      throw new DalValidationError('Use canonical YYYY-Q# format.', {
        EffectiveQuarter: 'Use YYYY-Q# (e.g. 2026-Q4).',
      });
    }
    if (
      isProjectCancellationTransition(existing.LifeCycle, input.NewStatus) &&
      !effQuarter
    ) {
      throw new DalValidationError(
        input.NewStatus === 'Cancelled'
          ? 'Effective quarter is required when changing LifeCycle to Cancelled.'
          : 'Effective quarter is required when resuming from Cancelled.',
        { EffectiveQuarter: 'Required canonical YYYY-Q# quarter.' },
      );
    }

    const now = getUtcNowIso();
    const updated: ProjectRecord = {
      ...existing,
      LifeCycle: input.NewStatus as ProjectLifeCycle,
      LifeCycleEffectiveQuarter: effQuarter || existing.LifeCycleEffectiveQuarter,
      UpdatedAt: now,
      RecordVersion: existing.RecordVersion + 1,
    };

    const counters = this.syncCountersFromRecords(snapshot);
    const historyEntry = this.buildHistoryEntry(counters, {
      EntityType: 'Project',
      EntityID: existing.ProjectID,
      RecordType: input.RecordType ?? 'Transition',
      PreviousStatus: existing.LifeCycle,
      NewStatus: input.NewStatus,
      EffectiveQuarter: effQuarter,
      SupersedesHistoryID: input.SupersedesHistoryID,
      RecordedAt: now,
      StateJSON: {
        Comment: (input.Comment ?? '').trim(),
        CurrentEOL: existing.CurrentEOL,
      },
    });

    await this.adapter.saveProject(updated);
    await this.adapter.appendStatusHistory(historyEntry);
    await this.adapter.saveCounters(counters);
    return { project: updated, history: historyEntry };
  }

  async cloneProject(
    sourceProjectId: string,
    overrideInput: ProjectInput,
    copyBom: boolean,
  ): Promise<{ project: ProjectRecord; copiedBom: ProjectBomRecord[] }> {
    const snapshot = await this.loadSnapshot();
    const source = snapshot.projects.find((p) => p.ProjectID === sourceProjectId);
    if (!source) {
      throw new DalValidationError(`Source project ${sourceProjectId} not found.`);
    }

    const cleaned: ProjectInput = {
      Customer: overrideInput.Customer.trim() || 'SK hynix',
      MemoryGeneration: overrideInput.MemoryGeneration.trim(),
      Speed: overrideInput.Speed.trim(),
      DRAMProcessNode: normalizeDramProcessNode(overrideInput.DRAMProcessNode),
      ModuleType: overrideInput.ModuleType.trim(),
      Platform: overrideInput.Platform.trim(),
      Remark: overrideInput.Remark.trim(),
      OriginalMPStart: normalizeQuarter(overrideInput.OriginalMPStart),
      CurrentMPStart: normalizeQuarter(overrideInput.CurrentMPStart),
      OriginalEOL: normalizeQuarter(overrideInput.OriginalEOL),
      CurrentEOL: normalizeQuarter(overrideInput.CurrentEOL),
      LifeCycle: overrideInput.LifeCycle || 'Identified',
      LifeCycleEffectiveQuarter: normalizeQuarter(overrideInput.LifeCycleEffectiveQuarter),
      ProjectComment: overrideInput.ProjectComment.trim(),
    };

    const validation = validateProjectInput(cleaned);
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted clone fields.', validation.errors);
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.PRJ += 1;
    const now = getUtcNowIso();
    const opId = makeOperationId();
    const newProject: ProjectRecord = {
      ProjectID: formatEntityId('PRJ', counters.PRJ),
      ...cleaned,
      ProjectName: generateProjectName(cleaned),
      CreatedAt: now,
      UpdatedAt: now,
      RecordVersion: 1,
    };

    const newHistory: StatusHistoryRecord[] = [
      this.buildHistoryEntry(counters, {
        EntityType: 'Project',
        EntityID: newProject.ProjectID,
        RecordType: 'Created',
        PreviousStatus: '',
        NewStatus: newProject.LifeCycle,
        EffectiveQuarter: newProject.LifeCycleEffectiveQuarter || newProject.CurrentMPStart || '',
        RecordedAt: now,
        OperationID: opId,
        StateJSON: {
          ClonedFrom: sourceProjectId,
          ProjectName: newProject.ProjectName,
        },
      }),
    ];

    const copiedBom: ProjectBomRecord[] = [];
    if (copyBom) {
      const sourceBom = snapshot.projectBom.filter((b) => b.ProjectID === sourceProjectId);
      const clonedInputs = buildClonedBomInputs(newProject.ProjectID, sourceBom);
      for (const bomInput of clonedInputs) {
        counters.BOM += 1;
        const bomRecord: ProjectBomRecord = {
          BOMID: formatEntityId('BOM', counters.BOM),
          ProjectID: newProject.ProjectID,
          PartID: bomInput.PartID,
          ComponentDemandGroup: bomInput.ComponentDemandGroup,
          QtyPerModule: bomInput.QtyPerModule,
          DesignStatus: 'Not Started',
          DesignStatusEffectiveQuarter: '',
          DesignStatusLastUpdated: now,
          DeviceComment: '',
          CreatedAt: now,
          UpdatedAt: now,
          RecordVersion: 1,
        };
        copiedBom.push(bomRecord);
        newHistory.push(
          this.buildHistoryEntry(counters, {
            EntityType: 'BOM',
            EntityID: bomRecord.BOMID,
            RecordType: 'Created',
            PreviousStatus: '',
            NewStatus: 'Not Started',
            EffectiveQuarter: '',
            RecordedAt: now,
            OperationID: opId,
            StateJSON: {
              ClonedFromProject: sourceProjectId,
              PartID: bomRecord.PartID,
              QtyPerModule: bomRecord.QtyPerModule,
            },
          }),
        );
      }
    }

    const nextSnapshot: DatabaseSnapshot = {
      ...snapshot,
      projects: [...snapshot.projects, newProject],
      projectBom: [...snapshot.projectBom, ...copiedBom],
      statusHistory: [...snapshot.statusHistory, ...newHistory],
      counters,
    };
    await this.adapter.saveSnapshot(nextSnapshot);
    return { project: newProject, copiedBom };
  }

  async deleteProject(projectId: string): Promise<void> {
    const snapshot = await this.loadSnapshot();
    const removedBomIds = new Set(
      snapshot.projectBom.filter((b) => b.ProjectID === projectId).map((b) => b.BOMID),
    );
    await this.adapter.saveSnapshot({
      ...snapshot,
      projects: snapshot.projects.filter((p) => p.ProjectID !== projectId),
      projectBom: snapshot.projectBom.filter((b) => b.ProjectID !== projectId),
      runRates: snapshot.runRates.filter((r) => r.ProjectID !== projectId),
      marketShares: snapshot.marketShares.filter((m) => !removedBomIds.has(m.BOMID)),
      // Keep STATUS_HISTORY strictly append-only
      statusHistory: snapshot.statusHistory,
    });
  }

  async createVendor(input: VendorInput): Promise<VendorRecord> {
    const snapshot = await this.loadSnapshot();
    const cleaned: VendorInput = {
      VendorName: input.VendorName.trim(),
      IsRambus: Boolean(input.IsRambus),
      VendorComment: input.VendorComment.trim(),
    };
    const validation = validateVendorInput(cleaned, snapshot.vendors);
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted vendor fields.', validation.errors);
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.VND += 1;
    const now = getUtcNowIso();
    const record: VendorRecord = {
      VendorID: formatEntityId('VND', counters.VND),
      ...cleaned,
      CreatedAt: now,
      UpdatedAt: now,
      RecordVersion: 1,
    };
    await this.adapter.saveVendor(record);
    await this.adapter.saveCounters(counters);
    return record;
  }

  async updateVendor(vendorId: string, input: VendorInput): Promise<VendorRecord> {
    const snapshot = await this.loadSnapshot();
    const existing = snapshot.vendors.find((v) => v.VendorID === vendorId);
    if (!existing) {
      throw new DalValidationError(`Vendor ${vendorId} not found.`);
    }
    const cleaned: VendorInput = {
      VendorName: input.VendorName.trim(),
      IsRambus: Boolean(input.IsRambus),
      VendorComment: input.VendorComment.trim(),
    };
    const validation = validateVendorInput(cleaned, snapshot.vendors, vendorId);
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted vendor fields.', validation.errors);
    }
    const updated: VendorRecord = {
      ...existing,
      ...cleaned,
      VendorID: existing.VendorID,
      CreatedAt: existing.CreatedAt,
      UpdatedAt: getUtcNowIso(),
      RecordVersion: existing.RecordVersion + 1,
    };
    await this.adapter.saveVendor(updated);
    return updated;
  }

  async deleteVendor(vendorId: string): Promise<void> {
    const snapshot = await this.loadSnapshot();
    const linkedParts = snapshot.parts.filter((p) => p.VendorID === vendorId);
    if (linkedParts.length > 0) {
      throw new DalValidationError(
        `Cannot delete vendor because ${linkedParts.length} part(s) still reference it. Delete or reassign those parts first.`,
      );
    }
    await this.adapter.deleteVendor(vendorId);
  }

  async createPart(input: PartInput): Promise<PartRecord> {
    const snapshot = await this.loadSnapshot();
    const cleaned: PartInput = {
      VendorID: input.VendorID.trim(),
      PartNumber: input.PartNumber.trim(),
      ComponentType: input.ComponentType.trim(),
      DeviceFamily: input.DeviceFamily.trim(),
      PartComment: input.PartComment.trim(),
    };
    const validation = validatePartInput(cleaned, snapshot.parts, snapshot.vendors);
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted part fields.', validation.errors);
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.PRT += 1;
    const now = getUtcNowIso();
    const record: PartRecord = {
      PartID: formatEntityId('PRT', counters.PRT),
      ...cleaned,
      CreatedAt: now,
      UpdatedAt: now,
      RecordVersion: 1,
    };
    await this.adapter.savePart(record);
    await this.adapter.saveCounters(counters);
    return record;
  }

  async updatePart(partId: string, input: PartInput): Promise<PartRecord> {
    const snapshot = await this.loadSnapshot();
    const existing = snapshot.parts.find((p) => p.PartID === partId);
    if (!existing) {
      throw new DalValidationError(`Part ${partId} not found.`);
    }
    const cleaned: PartInput = {
      VendorID: input.VendorID.trim(),
      PartNumber: input.PartNumber.trim(),
      ComponentType: input.ComponentType.trim(),
      DeviceFamily: input.DeviceFamily.trim(),
      PartComment: input.PartComment.trim(),
    };
    const validation = validatePartInput(cleaned, snapshot.parts, snapshot.vendors, partId);
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted part fields.', validation.errors);
    }
    const updated: PartRecord = {
      ...existing,
      ...cleaned,
      PartID: existing.PartID,
      CreatedAt: existing.CreatedAt,
      UpdatedAt: getUtcNowIso(),
      RecordVersion: existing.RecordVersion + 1,
    };
    await this.adapter.savePart(updated);
    return updated;
  }

  async deletePart(partId: string): Promise<void> {
    const snapshot = await this.loadSnapshot();
    const linkedBom = snapshot.projectBom.filter((b) => b.PartID === partId);
    if (linkedBom.length > 0) {
      throw new DalValidationError(
        `Cannot delete part because it is used in ${linkedBom.length} project BOM line(s). Remove it from those BOMs first.`,
      );
    }
    await this.adapter.deletePart(partId);
  }

  async createBomItem(input: ProjectBomInput): Promise<ProjectBomRecord> {
    const snapshot = await this.loadSnapshot();
    const cleaned: ProjectBomInput = {
      ProjectID: input.ProjectID.trim(),
      PartID: input.PartID.trim(),
      ComponentDemandGroup: input.ComponentDemandGroup.trim(),
      QtyPerModule: Number(input.QtyPerModule),
      DesignStatus: input.DesignStatus || 'Not Started',
      DesignStatusEffectiveQuarter: normalizeQuarter(input.DesignStatusEffectiveQuarter),
      DeviceComment: input.DeviceComment.trim(),
    };
    const validation = validateBomInput(
      cleaned,
      snapshot.projectBom,
      snapshot.projects,
      snapshot.parts,
    );
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted BOM fields.', validation.errors);
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.BOM += 1;
    const now = getUtcNowIso();
    const record: ProjectBomRecord = {
      BOMID: formatEntityId('BOM', counters.BOM),
      ...cleaned,
      DesignStatusLastUpdated: now, // Created => set timestamp
      CreatedAt: now,
      UpdatedAt: now,
      RecordVersion: 1,
    };

    const historyEntry = this.buildHistoryEntry(counters, {
      EntityType: 'BOM',
      EntityID: record.BOMID,
      RecordType: 'Created',
      PreviousStatus: '',
      NewStatus: record.DesignStatus,
      EffectiveQuarter: record.DesignStatusEffectiveQuarter,
      RecordedAt: now,
      StateJSON: {
        ProjectID: record.ProjectID,
        PartID: record.PartID,
        QtyPerModule: record.QtyPerModule,
      },
    });

    await this.adapter.saveBomItem(record);
    await this.adapter.appendStatusHistory(historyEntry);
    await this.adapter.saveCounters(counters);
    return record;
  }

  async updateBomItem(bomId: string, input: ProjectBomInput): Promise<ProjectBomRecord> {
    const snapshot = await this.loadSnapshot();
    const existing = snapshot.projectBom.find((b) => b.BOMID === bomId);
    if (!existing) {
      throw new DalValidationError(`BOM entry ${bomId} not found.`);
    }
    const cleaned: ProjectBomInput = {
      ProjectID: existing.ProjectID,
      PartID: input.PartID.trim(),
      ComponentDemandGroup: input.ComponentDemandGroup.trim(),
      QtyPerModule: Number(input.QtyPerModule),
      DesignStatus: input.DesignStatus,
      DesignStatusEffectiveQuarter: normalizeQuarter(input.DesignStatusEffectiveQuarter),
      DeviceComment: input.DeviceComment.trim(),
    };
    const validation = validateBomInput(
      cleaned,
      snapshot.projectBom,
      snapshot.projects,
      snapshot.parts,
      bomId,
    );
    if (!validation.valid) {
      throw new DalValidationError('Please fix the highlighted BOM fields.', validation.errors);
    }

    const statusActuallyChanged = existing.DesignStatus !== cleaned.DesignStatus;
    if (
      isBomTransitionCrossingEligibility(existing.DesignStatus, cleaned.DesignStatus) &&
      !cleaned.DesignStatusEffectiveQuarter
    ) {
      throw new DalValidationError(
        'Effective quarter is required when transitioning between eligible and non-eligible Design Status groups.',
        { DesignStatusEffectiveQuarter: 'Required canonical YYYY-Q# quarter.' },
      );
    }

    const now = getUtcNowIso();
    // Phase 2 strict rule: DesignStatusLastUpdated updates ONLY when created or DesignStatus actually changes.
    // Do NOT update when saving same status, or editing comments, QtyPerModule, EffectiveQuarter, M/S, or ASP.
    const updated: ProjectBomRecord = {
      ...existing,
      ...cleaned,
      BOMID: existing.BOMID,
      DesignStatusLastUpdated: statusActuallyChanged ? now : existing.DesignStatusLastUpdated,
      CreatedAt: existing.CreatedAt,
      UpdatedAt: now,
      RecordVersion: existing.RecordVersion + 1,
    };

    await this.adapter.saveBomItem(updated);

    if (statusActuallyChanged) {
      const counters = this.syncCountersFromRecords(snapshot);
      const historyEntry = this.buildHistoryEntry(counters, {
        EntityType: 'BOM',
        EntityID: updated.BOMID,
        RecordType: 'Transition',
        PreviousStatus: existing.DesignStatus,
        NewStatus: updated.DesignStatus,
        EffectiveQuarter: updated.DesignStatusEffectiveQuarter,
        RecordedAt: now,
        StateJSON: {
          ProjectID: updated.ProjectID,
          PartID: updated.PartID,
          QtyPerModule: updated.QtyPerModule,
        },
      });
      await this.adapter.appendStatusHistory(historyEntry);
      await this.adapter.saveCounters(counters);
    }

    return updated;
  }

  async transitionBomDesignStatus(
    input: StatusTransitionInput,
  ): Promise<{ bom: ProjectBomRecord; history: StatusHistoryRecord }> {
    const snapshot = await this.loadSnapshot();
    const existing = snapshot.projectBom.find((b) => b.BOMID === input.EntityID);
    if (!existing) {
      throw new DalValidationError(`BOM entry ${input.EntityID} not found.`);
    }
    if (!isValidDeviceDesignStatus(input.NewStatus)) {
      throw new DalValidationError('Select a valid Design Status.', {
        NewStatus: 'Invalid design status.',
      });
    }

    const effQuarter = normalizeQuarter(input.EffectiveQuarter);
    if (effQuarter && !isValidQuarter(effQuarter)) {
      throw new DalValidationError('Use canonical YYYY-Q# format.', {
        EffectiveQuarter: 'Use YYYY-Q# (e.g. 2026-Q4).',
      });
    }

    const crossing = isBomTransitionCrossingEligibility(existing.DesignStatus, input.NewStatus);
    if (crossing && !effQuarter) {
      throw new DalValidationError(
        'Effective quarter is required when crossing between eligible (Qualifying/Qualified/MP) and non-eligible (Not Started/EOL/Dropped) groups.',
        { EffectiveQuarter: 'Required canonical YYYY-Q# quarter.' },
      );
    }

    const statusActuallyChanged = existing.DesignStatus !== input.NewStatus;
    const now = getUtcNowIso();
    const updated: ProjectBomRecord = {
      ...existing,
      DesignStatus: input.NewStatus as DeviceDesignStatus,
      DesignStatusEffectiveQuarter: effQuarter || existing.DesignStatusEffectiveQuarter,
      // Strict preservation rule
      DesignStatusLastUpdated: statusActuallyChanged ? now : existing.DesignStatusLastUpdated,
      UpdatedAt: now,
      RecordVersion: existing.RecordVersion + 1,
    };

    const counters = this.syncCountersFromRecords(snapshot);
    const historyEntry = this.buildHistoryEntry(counters, {
      EntityType: 'BOM',
      EntityID: existing.BOMID,
      RecordType: input.RecordType ?? 'Transition',
      PreviousStatus: existing.DesignStatus,
      NewStatus: input.NewStatus,
      EffectiveQuarter: effQuarter,
      SupersedesHistoryID: input.SupersedesHistoryID,
      RecordedAt: now,
      StateJSON: {
        Comment: (input.Comment ?? '').trim(),
        ProjectID: existing.ProjectID,
        PartID: existing.PartID,
      },
    });

    await this.adapter.saveBomItem(updated);
    await this.adapter.appendStatusHistory(historyEntry);
    await this.adapter.saveCounters(counters);
    return { bom: updated, history: historyEntry };
  }

  async deleteBomItem(bomId: string): Promise<void> {
    const snapshot = await this.loadSnapshot();
    await this.adapter.saveSnapshot({
      ...snapshot,
      projectBom: snapshot.projectBom.filter((b) => b.BOMID !== bomId),
      marketShares: snapshot.marketShares.filter((m) => m.BOMID !== bomId),
      // Keep STATUS_HISTORY append-only
      statusHistory: snapshot.statusHistory,
    });
  }

  /**
   * Upserts a RUN_RATE cell for the active snapshot.
   * Strictly enforces quarter eligibility (blocks edits to Beyond Project EOL / Project Cancelled).
   */
  async upsertRunRate(params: {
    SnapshotID: string;
    ProjectID: string;
    ProductionPeriod: string;
    RunRateMu: number | null;
    Source?: string;
    Comment?: string;
  }): Promise<RunRateRecord> {
    const parsedQ = parseQuarter(params.ProductionPeriod);
    if (!parsedQ) {
      throw new DalValidationError('Invalid ProductionPeriod. Use YYYY-Q#.');
    }
    if (params.RunRateMu !== null && (!Number.isFinite(params.RunRateMu) || params.RunRateMu < 0)) {
      throw new DalValidationError('Run Rate (Mu) must be blank or a non-negative number.');
    }

    const snapshot = await this.loadSnapshot();
    const project = snapshot.projects.find((p) => p.ProjectID === params.ProjectID);
    if (!project) {
      throw new DalValidationError(`Project ${params.ProjectID} not found.`);
    }

    const elig = evaluateProjectEligibility(project, parsedQ.period, snapshot.statusHistory);
    if (!elig.eligible) {
      throw new DalValidationError(
        `Cannot modify Run Rate for ${parsedQ.period}: ${elig.reason ?? 'Not eligible'}. Stored values remain protected.`,
      );
    }

    const snap = snapshot.snapshots.find((s) => s.SnapshotID === params.SnapshotID);
    if (snap?.SnapshotStatus === 'Closed') {
      throw new DalValidationError('Cannot modify Run Rate in a Closed snapshot.');
    }

    const existing = snapshot.runRates.find(
      (r) =>
        r.SnapshotID === params.SnapshotID &&
        r.ProjectID === params.ProjectID &&
        r.ProductionPeriod === parsedQ.period,
    );

    const now = getUtcNowIso();
    if (existing) {
      const updated: RunRateRecord = {
        ...existing,
        RunRateMu: params.RunRateMu,
        Source: params.Source !== undefined ? params.Source.trim() : existing.Source,
        Comment: params.Comment !== undefined ? params.Comment.trim() : existing.Comment,
        UpdatedAt: now,
        RecordVersion: existing.RecordVersion + 1,
      };
      await this.adapter.saveRunRate(updated);
      return updated;
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.RR += 1;
    const created: RunRateRecord = {
      RunRateID: formatEntityId('RR', counters.RR),
      SnapshotID: params.SnapshotID,
      ProjectID: params.ProjectID,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      RunRateMu: params.RunRateMu,
      Source: (params.Source ?? '').trim(),
      Comment: (params.Comment ?? '').trim(),
      UpdatedAt: now,
      RecordVersion: 1,
    };
    await this.adapter.saveRunRate(created);
    await this.adapter.saveCounters(counters);
    return created;
  }

  /**
   * Upserts a MARKET_SHARE cell (internal decimal fraction 0.00-1.00 or null for blank).
   * Strictly enforces both Project AND BOM device eligibility.
   */
  async upsertMarketShare(params: {
    SnapshotID: string;
    BOMID: string;
    ProductionPeriod: string;
    MarketShare: number | null;
    Comment?: string;
  }): Promise<MarketShareRecord> {
    const parsedQ = parseQuarter(params.ProductionPeriod);
    if (!parsedQ) {
      throw new DalValidationError('Invalid ProductionPeriod. Use YYYY-Q#.');
    }
    if (
      params.MarketShare !== null &&
      (!Number.isFinite(params.MarketShare) || params.MarketShare < 0 || params.MarketShare > 1)
    ) {
      throw new DalValidationError(
        'Market Share must be blank or between 0% and 100% (0.00–1.00).',
      );
    }

    const snapshot = await this.loadSnapshot();
    const bom = snapshot.projectBom.find((b) => b.BOMID === params.BOMID);
    if (!bom) {
      throw new DalValidationError(`BOM line ${params.BOMID} not found.`);
    }
    const project = snapshot.projects.find((p) => p.ProjectID === bom.ProjectID);
    if (!project) {
      throw new DalValidationError(`Parent project ${bom.ProjectID} not found.`);
    }

    const prjElig = evaluateProjectEligibility(project, parsedQ.period, snapshot.statusHistory);
    if (!prjElig.eligible) {
      throw new DalValidationError(
        `Cannot modify Market Share for ${parsedQ.period}: ${prjElig.reason}.`,
      );
    }
    const bomElig = evaluateBomEligibility(bom, parsedQ.period, snapshot.statusHistory);
    if (!bomElig.eligible) {
      throw new DalValidationError(
        `Cannot modify Market Share for ${parsedQ.period}: ${bomElig.reason}.`,
      );
    }

    const snap = snapshot.snapshots.find((s) => s.SnapshotID === params.SnapshotID);
    if (snap?.SnapshotStatus === 'Closed') {
      throw new DalValidationError('Cannot modify Market Share in a Closed snapshot.');
    }

    const existing = snapshot.marketShares.find(
      (m) =>
        m.SnapshotID === params.SnapshotID &&
        m.BOMID === params.BOMID &&
        m.ProductionPeriod === parsedQ.period,
    );

    const now = getUtcNowIso();
    if (existing) {
      const updated: MarketShareRecord = {
        ...existing,
        MarketShare: params.MarketShare,
        Comment: params.Comment !== undefined ? params.Comment.trim() : existing.Comment,
        UpdatedAt: now,
        RecordVersion: existing.RecordVersion + 1,
      };
      await this.adapter.saveMarketShare(updated);
      return updated;
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.MS += 1;
    const created: MarketShareRecord = {
      MarketShareID: formatEntityId('MS', counters.MS),
      SnapshotID: params.SnapshotID,
      BOMID: params.BOMID,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      MarketShare: params.MarketShare,
      Comment: (params.Comment ?? '').trim(),
      UpdatedAt: now,
      RecordVersion: 1,
    };
    await this.adapter.saveMarketShare(created);
    await this.adapter.saveCounters(counters);
    return created;
  }

  /**
   * Upserts a global Part ASP cell (USD/unit or null for blank).
   * Remains editable independently of project-level eligibility.
   */
  async upsertAsp(params: {
    SnapshotID: string;
    PartID: string;
    ProductionPeriod: string;
    ASPUSD: number | null;
    Comment?: string;
  }): Promise<AspRecord> {
    const parsedQ = parseQuarter(params.ProductionPeriod);
    if (!parsedQ) {
      throw new DalValidationError('Invalid ProductionPeriod. Use YYYY-Q#.');
    }
    if (params.ASPUSD !== null && (!Number.isFinite(params.ASPUSD) || params.ASPUSD < 0)) {
      throw new DalValidationError('ASP (USD/unit) must be blank or a non-negative number.');
    }

    const snapshot = await this.loadSnapshot();
    if (!snapshot.parts.some((p) => p.PartID === params.PartID)) {
      throw new DalValidationError(`Part ${params.PartID} not found.`);
    }
    const snap = snapshot.snapshots.find((s) => s.SnapshotID === params.SnapshotID);
    if (snap?.SnapshotStatus === 'Closed') {
      throw new DalValidationError('Cannot modify ASP in a Closed snapshot.');
    }

    const existing = snapshot.asps.find(
      (a) =>
        a.SnapshotID === params.SnapshotID &&
        a.PartID === params.PartID &&
        a.ProductionPeriod === parsedQ.period,
    );

    const now = getUtcNowIso();
    if (existing) {
      const updated: AspRecord = {
        ...existing,
        ASPUSD: params.ASPUSD,
        Comment: params.Comment !== undefined ? params.Comment.trim() : existing.Comment,
        UpdatedAt: now,
        RecordVersion: existing.RecordVersion + 1,
      };
      await this.adapter.saveAsp(updated);
      return updated;
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.ASP += 1;
    const created: AspRecord = {
      ASPID: formatEntityId('ASP', counters.ASP),
      SnapshotID: params.SnapshotID,
      PartID: params.PartID,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      ASPUSD: params.ASPUSD,
      Comment: (params.Comment ?? '').trim(),
      UpdatedAt: now,
      RecordVersion: 1,
    };
    await this.adapter.saveAsp(created);
    await this.adapter.saveCounters(counters);
    return created;
  }

  /**
   * Upserts an Actual Sales record keyed by (PartID + ProductionPeriod).
   * Independent from forecast snapshots.
   */
  async upsertActualSales(params: {
    PartID: string;
    ProductionPeriod: string;
    DirectUnitsMu: number | null;
    DistiUnitsMu: number | null;
    BaseASPUSD: number | null;
    DistiMargin?: number;
    Comment?: string;
  }): Promise<ActualSalesRecord> {
    const parsedQ = parseQuarter(params.ProductionPeriod);
    if (!parsedQ) {
      throw new DalValidationError('ProductionPeriod must use canonical YYYY-Q# format.', {
        ProductionPeriod: 'Invalid quarter format.',
      });
    }
    if (params.DirectUnitsMu !== null && (!Number.isFinite(params.DirectUnitsMu) || params.DirectUnitsMu < 0)) {
      throw new DalValidationError('Direct Units must be blank or >= 0.', {
        DirectUnitsMu: 'Must be >= 0.',
      });
    }
    if (params.DistiUnitsMu !== null && (!Number.isFinite(params.DistiUnitsMu) || params.DistiUnitsMu < 0)) {
      throw new DalValidationError('Disti Units must be blank or >= 0.', {
        DistiUnitsMu: 'Must be >= 0.',
      });
    }
    if (params.BaseASPUSD !== null && (!Number.isFinite(params.BaseASPUSD) || params.BaseASPUSD < 0)) {
      throw new DalValidationError('Base ASP must be blank or >= 0.', {
        BaseASPUSD: 'Must be >= 0.',
      });
    }
    const margin = params.DistiMargin !== undefined ? params.DistiMargin : DEFAULT_DISTI_MARGIN;
    if (!Number.isFinite(margin) || margin < 0 || margin > 1) {
      throw new DalValidationError('Disti Margin must be between 0% and 100% (decimal 0.00–1.00).', {
        DistiMargin: 'Must be 0.00–1.00.',
      });
    }

    const snapshot = await this.loadSnapshot();
    const part = snapshot.parts.find((p) => p.PartID === params.PartID);
    if (!part) {
      throw new DalValidationError(`Part ${params.PartID} does not exist.`);
    }

    const existing = (snapshot.actualSales ?? []).find(
      (a) => a.PartID === params.PartID && a.ProductionPeriod === parsedQ.period,
    );
    const now = getUtcNowIso();

    if (existing) {
      const updated: ActualSalesRecord = {
        ...existing,
        DirectUnitsMu: params.DirectUnitsMu,
        DistiUnitsMu: params.DistiUnitsMu,
        BaseASPUSD: params.BaseASPUSD,
        DistiMargin: margin,
        Comment: params.Comment !== undefined ? params.Comment.trim() : existing.Comment,
        UpdatedAt: now,
        RecordVersion: existing.RecordVersion + 1,
      };
      await this.adapter.saveActualSales(updated);
      return updated;
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.ACT += 1;
    const created: ActualSalesRecord = {
      ActualSalesID: formatEntityId('ACT', counters.ACT),
      PartID: params.PartID,
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      DirectUnitsMu: params.DirectUnitsMu,
      DistiUnitsMu: params.DistiUnitsMu,
      BaseASPUSD: params.BaseASPUSD,
      DistiMargin: margin,
      Comment: (params.Comment ?? '').trim(),
      UpdatedAt: now,
      RecordVersion: 1,
    };
    await this.adapter.saveActualSales(created);
    await this.adapter.saveCounters(counters);
    return created;
  }

  async deleteActualSalesRecord(actualSalesId: string): Promise<void> {
    await this.adapter.deleteActualSales(actualSalesId);
  }

  /**
   * Upserts an account-level Price Protection record keyed uniquely by ProductionPeriod.
   * Preserves up to 6 decimal places and distinguishes explicit 0 from missing record.
   */
  async upsertPriceProtection(params: {
    ProductionPeriod: string;
    PPAdjustment: number;
    Comment?: string;
  }): Promise<PriceProtectionRecord> {
    const parsedQ = parseQuarter(params.ProductionPeriod);
    if (!parsedQ) {
      throw new DalValidationError('ProductionPeriod must use canonical YYYY-Q# format.', {
        ProductionPeriod: 'Invalid quarter format.',
      });
    }
    if (!Number.isFinite(params.PPAdjustment)) {
      throw new DalValidationError('Price Protection adjustment must be a valid number.', {
        PPAdjustment: 'Enter a numeric value in USD millions (e.g. -0.019437 or 0).',
      });
    }
    const rounded = roundPp6(params.PPAdjustment);

    const snapshot = await this.loadSnapshot();
    const existing = (snapshot.priceProtection ?? []).find(
      (p) => p.ProductionPeriod === parsedQ.period,
    );
    const now = getUtcNowIso();

    if (existing) {
      const updated: PriceProtectionRecord = {
        ...existing,
        PPAdjustment: rounded,
        Comment: params.Comment !== undefined ? params.Comment.trim() : existing.Comment,
        UpdatedAt: now,
        RecordVersion: existing.RecordVersion + 1,
      };
      await this.adapter.savePriceProtection(updated);
      return updated;
    }

    const counters = this.syncCountersFromRecords(snapshot);
    counters.PP += 1;
    const created: PriceProtectionRecord = {
      PriceProtectionID: formatEntityId('PP', counters.PP),
      ProductionYear: parsedQ.year,
      ProductionQuarter: parsedQ.quarter,
      ProductionPeriod: parsedQ.period,
      PPAdjustment: rounded,
      Comment: (params.Comment ?? '').trim(),
      UpdatedAt: now,
      RecordVersion: 1,
    };
    await this.adapter.savePriceProtection(created);
    await this.adapter.saveCounters(counters);
    return created;
  }

  /** Removes the Price Protection record for a quarter (returning it to "no adjustment record"). */
  async clearPriceProtection(productionPeriod: string): Promise<void> {
    const parsedQ = parseQuarter(productionPeriod);
    if (!parsedQ) return;
    const snapshot = await this.loadSnapshot();
    const existing = (snapshot.priceProtection ?? []).find(
      (p) => p.ProductionPeriod === parsedQ.period,
    );
    if (existing) {
      await this.adapter.deletePriceProtection(existing.PriceProtectionID);
    }
  }

  async upsertAppSetting(
    key: string,
    value: string,
    description = '',
  ): Promise<AppSettingRecord> {
    const trimmedKey = key.trim();
    if (!trimmedKey) {
      throw new DalValidationError('Setting key cannot be blank.');
    }
    const rec: AppSettingRecord = {
      Key: trimmedKey,
      Value: value,
      Description: description,
      UpdatedAt: getUtcNowIso(),
    };
    await this.adapter.saveAppSetting(rec);
    return rec;
  }

  async addReferenceItem(category: ReferenceCategory, code: string): Promise<ReferenceDataRecord[]> {
    const trimmed = code.trim();
    if (!trimmed) {
      throw new DalValidationError('Value cannot be blank.');
    }
    if (category === 'DRAMProcessNode') {
      throw new DalValidationError('DRAM Process Node list is standardized and cannot be altered.');
    }
    const snapshot = await this.loadSnapshot();
    const current = snapshot.referenceData.length
      ? snapshot.referenceData
      : buildDefaultReferenceData();
    const exists = current.some(
      (item) =>
        item.Category === category && item.Code.toLowerCase() === trimmed.toLowerCase(),
    );
    if (exists) {
      throw new DalValidationError(`"${trimmed}" already exists in ${category}.`);
    }
    const maxSort = current
      .filter((item) => item.Category === category)
      .reduce((acc, item) => Math.max(acc, item.SortOrder), 0);

    const next: ReferenceDataRecord[] = [
      ...current,
      {
        id: `${category}::${trimmed}`,
        Category: category,
        Code: trimmed,
        DisplayLabel: trimmed,
        SortOrder: maxSort + 1,
      },
    ];
    await this.adapter.saveReferenceData(next);
    return next;
  }

  async removeReferenceItem(
    category: ReferenceCategory,
    code: string,
  ): Promise<ReferenceDataRecord[]> {
    if (category === 'DRAMProcessNode') {
      throw new DalValidationError('DRAM Process Node list is standardized and cannot be altered.');
    }
    const snapshot = await this.loadSnapshot();
    const next = snapshot.referenceData.filter(
      (item) => !(item.Category === category && item.Code === code),
    );
    await this.adapter.saveReferenceData(next);
    return next;
  }
}

export const funnelDal = new FunnelDataAccessLayer();
