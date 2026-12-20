import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import type { DeviceDesignStatus, ProjectLifeCycle } from '../../db/types';
import {
  DEVICE_DESIGN_STATUS_STYLES,
  PROJECT_LIFECYCLE_STYLES,
} from '../../utils/businessRules';

export function LifeCycleBadge({ value }: { value: ProjectLifeCycle }) {
  const style = PROJECT_LIFECYCLE_STYLES[value] ?? PROJECT_LIFECYCLE_STYLES.Identified;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${style.bgClass} ${style.textClass} ${style.borderClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${style.dotClass}`} aria-hidden="true" />
      <span>{value}</span>
    </span>
  );
}

export function DesignStatusBadge({ value }: { value: DeviceDesignStatus }) {
  const style = DEVICE_DESIGN_STATUS_STYLES[value] ?? DEVICE_DESIGN_STATUS_STYLES['Not Started'];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${style.bgClass} ${style.textClass} ${style.borderClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${style.dotClass}`} aria-hidden="true" />
      <span>{value}</span>
    </span>
  );
}

export function RambusBadge() {
  return (
    <span className="inline-flex items-center rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold tracking-tight text-blue-800 whitespace-nowrap shrink-0">
      Rambus
    </span>
  );
}

export interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  const isError = toast.type === 'error';
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-[60] flex max-w-md items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs shadow-lg ${
        isError
          ? 'border-red-200 bg-red-50 text-red-900'
          : 'border-slate-200 bg-white text-slate-900'
      }`}
    >
      {isError ? (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
      ) : (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
      )}
      <span className="flex-1 leading-relaxed">{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="rounded p-0.5 text-slate-400 hover:bg-black/5 hover:text-slate-700"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
