import { logDesktopCrashCode } from './desktopBridge';

export type CrashCode =
  | 'KOMA-1001'
  | 'KOMA-1002'
  | 'KOMA-1003'
  | 'KOMA-1004'
  | 'KOMA-1005'
  | 'KOMA-1006'
  | 'KOMA-1007'
  | 'KOMA-1008'
  | 'KOMA-1009'
  | 'KOMA-2001'
  | 'KOMA-2002'
  | 'KOMA-2003'
  | 'KOMA-2004'
  | 'KOMA-2005'
  | 'KOMA-2006'
  | 'KOMA-3001'
  | 'KOMA-3002'
  | 'KOMA-3003'
  | 'KOMA-3004'
  | 'KOMA-3005'
  | 'KOMA-4001'
  | 'KOMA-4002'
  | 'KOMA-4003'
  | 'KOMA-5001';

export const CRASH_CODE_LABELS: Record<CrashCode, string> = {
  'KOMA-1001': 'Out of memory',
  'KOMA-1002': 'Renderer crashed',
  'KOMA-1003': 'Renderer terminated unexpectedly',
  'KOMA-1004': 'Window became unresponsive',
  'KOMA-1005': 'Background helper process stopped',
  'KOMA-1006': 'Main process uncaught exception',
  'KOMA-1007': 'Main process unhandled rejection',
  'KOMA-1008': 'Interface runtime error',
  'KOMA-1009': 'Previous launch closed unexpectedly',
  'KOMA-2001': 'Launch indexing interrupted',
  'KOMA-2002': 'Watched folder scan failed',
  'KOMA-2003': 'Watched series indexing failed',
  'KOMA-2004': 'Watched folder monitor error',
  'KOMA-2005': 'Watched file path outside allowed folder',
  'KOMA-2006': 'Folder scanner worker crashed',
  'KOMA-3001': 'Archive exceeds safe memory limit',
  'KOMA-3002': 'CBZ cover preview failed',
  'KOMA-3003': 'Watched file read error',
  'KOMA-3004': 'Chapter load or extraction failed',
  'KOMA-3005': 'Manual file import failed',
  'KOMA-4001': 'Failed to save library data',
  'KOMA-4002': 'Failed to load saved library',
  'KOMA-4003': 'Saved chapter media unavailable',
  'KOMA-5001': 'Desktop auto-updater error',
};

export interface CrashEvent {
  code: CrashCode;
  label: string;
  detail: string;
  timestamp: number;
}

type CrashListener = (event: CrashEvent) => void;
const crashListeners = new Set<CrashListener>();

export function subscribeCrashEvents(listener: CrashListener): () => void {
  crashListeners.add(listener);
  return () => {
    crashListeners.delete(listener);
  };
}

export function formatErrorDetail(err: unknown): string {
  if (err instanceof Error) {
    return `${err.name}: ${err.message}`;
  }
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function reportCrashCode(code: CrashCode, detail?: unknown, silent = false): void {
  const label = CRASH_CODE_LABELS[code] || 'Unexpected error';
  const detailText = detail !== undefined ? formatErrorDetail(detail) : '';
  const summary = detailText ? `${label} — ${detailText}` : label;
  void logDesktopCrashCode(code, summary);

  if (!silent && crashListeners.size > 0) {
    const event: CrashEvent = {
      code,
      label,
      detail: detailText,
      timestamp: Date.now(),
    };
    for (const listener of crashListeners) {
      try {
        listener(event);
      } catch {
        // Ignore subscriber errors
      }
    }
  }
}

export function withCrashCode(code: CrashCode, message: string): string {
  return message.includes(code) ? message : `[${code}] ${message}`;
}
