import { useRef, useState } from 'react';
import { Upload, FileSpreadsheet, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Modal } from './ui/Modal';
import type { DatabaseSnapshot, ImportSummary } from '../db/types';
import { parseAndImportFile } from '../utils/excelIo';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  currentSnapshot: DatabaseSnapshot;
  onApplyImport: (nextSnapshot: DatabaseSnapshot, summary: ImportSummary) => Promise<void>;
}

export function ImportModal({
  open,
  onClose,
  currentSnapshot,
  onApplyImport,
}: ImportModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const resetAndClose = () => {
    setSelectedFile(null);
    setError(null);
    setSummary(null);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
    onClose();
  };

  const handleImport = async () => {
    if (!selectedFile) {
      setError('Select an .xlsx or .csv file to import.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await parseAndImportFile(selectedFile, currentSnapshot, mode);
      await onApplyImport(result.snapshot, result.summary);
      setSummary(result.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse import file.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Import Database (.xlsx / .csv)"
      subtitle="Load records from SKH_Funnel_Manager_V2_Database Excel workbooks or single-sheet CSV files."
      onClose={resetAndClose}
      maxWidthClass="max-w-lg"
    >
      {!summary ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
            <FileSpreadsheet className="mx-auto h-7 w-7 text-slate-400" />
            <p className="mt-2 text-xs font-medium text-slate-700">
              {selectedFile ? selectedFile.name : 'Choose an Excel (.xlsx) or CSV (.csv) file'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Worksheets: PROJECTS, VENDORS, PARTS, PROJECT_BOM, REFERENCE_DATA, STATUS_HISTORY, SNAPSHOTS, RUN_RATE, MARKET_SHARE, ASP, FROZEN_SNAPSHOTS, ACTUAL_SALES, PRICE_PROTECTION, APP_SETTINGS
            </p>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                setSelectedFile(e.target.files?.[0] ?? null);
                setError(null);
              }}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{selectedFile ? 'Change File' : 'Browse File'}</span>
            </button>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-700">Import Mode</legend>
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`flex cursor-pointer flex-col rounded-md border p-2.5 text-xs transition-colors ${
                  mode === 'merge'
                    ? 'border-blue-600 bg-blue-50/60 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="importMode"
                    value="merge"
                    checked={mode === 'merge'}
                    onChange={() => setMode('merge')}
                    className="accent-blue-700"
                  />
                  <span>Merge / Upsert</span>
                </div>
                <span className="mt-1 pl-5 text-[11px] text-slate-500">
                  Update matching IDs and append new rows.
                </span>
              </label>

              <label
                className={`flex cursor-pointer flex-col rounded-md border p-2.5 text-xs transition-colors ${
                  mode === 'replace'
                    ? 'border-blue-600 bg-blue-50/60 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="importMode"
                    value="replace"
                    checked={mode === 'replace'}
                    onChange={() => setMode('replace')}
                    className="accent-blue-700"
                  />
                  <span>Replace Included Sheets</span>
                </div>
                <span className="mt-1 pl-5 text-[11px] text-slate-500">
                  Replace each worksheet present in the file.
                </span>
              </label>
            </div>
          </fieldset>

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={!selectedFile || busy}
              className="rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-slate-300 whitespace-nowrap"
            >
              {busy ? 'Importing...' : 'Run Import'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">Import Complete ({summary.mode})</p>
              <p className="mt-0.5 text-emerald-800">
                Database updated and immutable ID counters synchronized.
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-md border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-left text-[11px] font-medium text-slate-600">
                <tr>
                  <th className="px-3 py-2">Worksheet</th>
                  <th className="px-3 py-2 text-right">Added</th>
                  <th className="px-3 py-2 text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">PROJECTS</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.projectsAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.projectsUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">VENDORS</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.vendorsAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.vendorsUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">PARTS</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.partsAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.partsUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">PROJECT_BOM</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.bomAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.bomUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">REFERENCE_DATA</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.referenceAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-400">—</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">STATUS_HISTORY</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.statusHistoryAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-400">—</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">SNAPSHOTS</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.snapshotsAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.snapshotsUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">RUN_RATE</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.runRatesAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.runRatesUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">MARKET_SHARE</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.marketSharesAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.marketSharesUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">ASP</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.aspsAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.aspsUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">FROZEN_SNAPSHOTS</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.frozenSnapshotsAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-400">—</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">ACTUAL_SALES</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.actualSalesAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.actualSalesUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">PRICE_PROTECTION</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.priceProtectionAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.priceProtectionUpdated}</td>
                </tr>
                <tr>
                  <td className="px-3 py-1.5 font-sans text-slate-800">APP_SETTINGS</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.appSettingsAdded}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700">{summary.appSettingsUpdated}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {summary.errors.length > 0 && (
            <div className="rounded-md border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-800">
              <p className="font-semibold">Errors ({summary.errors.length})</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 max-h-24 overflow-y-auto">
                {summary.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {summary.warnings.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
              <p className="font-semibold">Warnings ({summary.warnings.length})</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 max-h-24 overflow-y-auto">
                {summary.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-md bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
