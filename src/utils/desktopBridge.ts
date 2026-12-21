export type DesktopUpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; version?: string }
  | { state: 'downloading'; percent: number }
  | { state: 'downloaded'; version?: string }
  | { state: 'up-to-date'; version?: string }
  | { state: 'error'; message: string };

export interface DesktopWatchedFileDescriptor {
  rootDir: string;
  fullPath: string;
  relativePath: string;
  name: string;
  size: number;
  mtimeMs: number;
  seriesKey: string;
  seriesTitle: string;
  isImage: boolean;
  isCoverImage?: boolean;
  chapterGroupKey?: string;
  chapterName: string;
}

export interface DesktopWatchScanResult {
  folders: string[];
  files: DesktopWatchedFileDescriptor[];
}

export interface DesktopWatchAddResult {
  canceled: boolean;
  added?: string;
  folders: string[];
}

interface KomaDesktopApi {
  isDesktopApp?: boolean;
  platform?: string;
  getAppVersion?: () => Promise<string>;
  getStoragePath?: () => Promise<string>;
  openStorageFolder?: () => Promise<boolean>;
  openFolderPath?: (folderPath: string) => Promise<boolean>;
  checkForAppUpdates?: () => Promise<{ started: boolean; reason?: string }>;
  installAppUpdate?: () => Promise<void>;
  onAppUpdateStatus?: (cb: (status: DesktopUpdateStatus) => void) => () => void;
  getWatchFolders?: () => Promise<string[]>;
  addWatchFolder?: () => Promise<DesktopWatchAddResult>;
  removeWatchFolder?: (folderPath: string) => Promise<string[]>;
  scanWatchFolders?: () => Promise<DesktopWatchScanResult>;
  statWatchFile?: (filePath: string) => Promise<{ size: number; mtimeMs: number }>;
  readWatchFileRange?: (
    filePath: string,
    offset: number,
    length: number
  ) => Promise<Uint8Array>;
  peekWatchCbz?: (
    filePath: string
  ) => Promise<{ comicInfoXml?: string; coverBytes?: Uint8Array; coverName?: string } | null>;
  readWatchFile?: (filePath: string) => Promise<Uint8Array>;
  logCrashCode?: (code: string, detail?: string) => Promise<void>;
  setBootStep?: (step: string | null) => Promise<void>;
  getSafeMode?: () => Promise<boolean>;
  onWatchFolderChanged?: (cb: (payload: { rootDir: string }) => void) => () => void;
}

function getBridge(): KomaDesktopApi | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { komaDesktop?: KomaDesktopApi }).komaDesktop;
  return api?.isDesktopApp ? api : null;
}

export function isDesktopApp(): boolean {
  return Boolean(getBridge());
}

export async function getDesktopVersion(): Promise<string | null> {
  const api = getBridge();
  if (!api?.getAppVersion) return null;
  try {
    return await api.getAppVersion();
  } catch {
    return null;
  }
}

export async function getDesktopStoragePath(): Promise<string | null> {
  const api = getBridge();
  if (!api?.getStoragePath) return null;
  try {
    return await api.getStoragePath();
  } catch {
    return null;
  }
}

export async function openDesktopStorageFolder(): Promise<boolean> {
  const api = getBridge();
  if (!api?.openStorageFolder) return false;
  try {
    return await api.openStorageFolder();
  } catch {
    return false;
  }
}

export async function openDesktopFolderPath(folderPath: string): Promise<boolean> {
  const api = getBridge();
  if (!api?.openFolderPath) return false;
  try {
    return await api.openFolderPath(folderPath);
  } catch {
    return false;
  }
}

export async function checkForDesktopUpdates(): Promise<{ started: boolean; reason?: string }> {
  const api = getBridge();
  if (!api?.checkForAppUpdates) {
    return { started: false, reason: 'Only available inside the Koma desktop app.' };
  }
  try {
    return await api.checkForAppUpdates();
  } catch (err) {
    return {
      started: false,
      reason: err instanceof Error ? err.message : 'Unable to check for updates.',
    };
  }
}

export async function installDesktopUpdate(): Promise<void> {
  const api = getBridge();
  if (!api?.installAppUpdate) return;
  await api.installAppUpdate();
}

export function subscribeDesktopUpdateStatus(
  cb: (status: DesktopUpdateStatus) => void
): () => void {
  const api = getBridge();
  if (!api?.onAppUpdateStatus) return () => {};
  return api.onAppUpdateStatus(cb);
}

export async function getDesktopWatchFolders(): Promise<string[]> {
  const api = getBridge();
  if (!api?.getWatchFolders) return [];
  try {
    return await api.getWatchFolders();
  } catch {
    return [];
  }
}

export async function addDesktopWatchFolder(): Promise<DesktopWatchAddResult> {
  const api = getBridge();
  if (!api?.addWatchFolder) return { canceled: true, folders: [] };
  return await api.addWatchFolder();
}

export async function removeDesktopWatchFolder(folderPath: string): Promise<string[]> {
  const api = getBridge();
  if (!api?.removeWatchFolder) return [];
  try {
    return await api.removeWatchFolder(folderPath);
  } catch {
    return [];
  }
}

export async function scanDesktopWatchFolders(): Promise<DesktopWatchScanResult> {
  const api = getBridge();
  if (!api?.scanWatchFolders) return { folders: [], files: [] };
  return await api.scanWatchFolders();
}

export async function statDesktopWatchFile(
  filePath: string
): Promise<{ size: number; mtimeMs: number } | null> {
  const api = getBridge();
  if (!api?.statWatchFile) return null;
  try {
    return await api.statWatchFile(filePath);
  } catch {
    return null;
  }
}

export async function readDesktopWatchFileRange(
  filePath: string,
  offset: number,
  length: number
): Promise<Uint8Array> {
  const api = getBridge();
  if (!api?.readWatchFileRange) {
    throw new Error('Chunked watch file reading is unavailable.');
  }
  return await api.readWatchFileRange(filePath, offset, length);
}

export async function peekDesktopWatchCbz(
  filePath: string
): Promise<{ comicInfoXml?: string; coverBytes?: Uint8Array; coverName?: string } | null> {
  const api = getBridge();
  if (!api?.peekWatchCbz) return null;
  try {
    return await api.peekWatchCbz(filePath);
  } catch {
    return null;
  }
}

export async function readDesktopWatchFile(filePath: string): Promise<Uint8Array> {
  const api = getBridge();
  if (!api?.readWatchFile) {
    throw new Error('Watch file reading is only available in the desktop app.');
  }
  return await api.readWatchFile(filePath);
}

export async function logDesktopCrashCode(code: string, detail?: string): Promise<void> {
  const api = getBridge();
  if (!api?.logCrashCode) return;
  try {
    await api.logCrashCode(code, detail);
  } catch {
    // Never let crash logging trigger another error
  }
}

export async function setDesktopBootStep(step: string | null): Promise<void> {
  const api = getBridge();
  if (!api?.setBootStep) return;
  try {
    await api.setBootStep(step);
  } catch {
    // Non-fatal trace write
  }
}

export async function getDesktopSafeMode(): Promise<boolean> {
  const api = getBridge();
  if (!api?.getSafeMode) return false;
  try {
    return Boolean(await api.getSafeMode());
  } catch {
    return false;
  }
}

export function subscribeWatchFolderChanged(
  cb: (payload: { rootDir: string }) => void
): () => void {
  const api = getBridge();
  if (!api?.onWatchFolderChanged) return () => {};
  return api.onWatchFolderChanged(cb);
}

