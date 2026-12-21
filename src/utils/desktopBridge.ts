export type DesktopUpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; version?: string }
  | { state: 'downloading'; percent: number }
  | { state: 'downloaded'; version?: string }
  | { state: 'up-to-date'; version?: string }
  | { state: 'error'; message: string };

interface KomaDesktopApi {
  isDesktopApp?: boolean;
  platform?: string;
  getAppVersion?: () => Promise<string>;
  getStoragePath?: () => Promise<string>;
  openStorageFolder?: () => Promise<boolean>;
  checkForAppUpdates?: () => Promise<{ started: boolean; reason?: string }>;
  installAppUpdate?: () => Promise<void>;
  onAppUpdateStatus?: (cb: (status: DesktopUpdateStatus) => void) => () => void;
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
