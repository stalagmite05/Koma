import {
  DesktopWatchedFileDescriptor,
  addDesktopWatchFolder,
  getDesktopWatchFolders,
  isDesktopApp,
  readDesktopWatchFile,
  readDesktopWatchFileRange,
  removeDesktopWatchFolder,
  scanDesktopWatchFolders,
  statDesktopWatchFile,
} from './desktopBridge';
import { reportCrashCode } from './crashCodes';

export interface WatchFolderEntry {
  id: string;
  name: string;
  path?: string;
  source: 'desktop' | 'browser';
  needsPermission?: boolean;
}

export interface WatchedFileItem extends DesktopWatchedFileDescriptor {
  rootId: string;
  file?: File;
}

export interface WatchScanBundle {
  folders: WatchFolderEntry[];
  files: WatchedFileItem[];
  supported: boolean;
}

const WATCH_IMPORTED_STORAGE_KEY = 'koma_watch_imported_v1';
const WATCH_INDEX_BREADCRUMB_KEY = 'koma_indexing_breadcrumb_v1';
const WATCH_SKIPPED_SERIES_KEY = 'koma_watch_skip_v1';
const BROWSER_HANDLES_DB = 'koma-watch-handles-v1';
const BROWSER_HANDLES_STORE = 'handles';
const BROWSER_HANDLES_KEY = 'folders';

export interface IndexingBreadcrumb {
  seriesKey: string;
  title: string;
  startedAt: number;
}

export function loadIndexingBreadcrumb(): IndexingBreadcrumb | null {
  try {
    const raw = localStorage.getItem(WATCH_INDEX_BREADCRUMB_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.seriesKey === 'string' && typeof parsed.title === 'string') {
      return parsed as IndexingBreadcrumb;
    }
    return null;
  } catch {
    return null;
  }
}

export function setIndexingBreadcrumb(info: IndexingBreadcrumb | null): void {
  try {
    if (!info) {
      localStorage.removeItem(WATCH_INDEX_BREADCRUMB_KEY);
    } else {
      localStorage.setItem(WATCH_INDEX_BREADCRUMB_KEY, JSON.stringify(info));
    }
  } catch {
    // Ignore localStorage failures
  }
}

export function loadSkippedWatchSeries(): Record<string, { title: string; skippedAt: number }> {
  try {
    const raw = localStorage.getItem(WATCH_SKIPPED_SERIES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, { title: string; skippedAt: number }>;
    }
    return {};
  } catch {
    return {};
  }
}

export function markWatchSeriesSkipped(seriesKey: string, title: string): void {
  if (!seriesKey) return;
  try {
    const current = loadSkippedWatchSeries();
    current[seriesKey] = { title, skippedAt: Date.now() };
    localStorage.setItem(WATCH_SKIPPED_SERIES_KEY, JSON.stringify(current));
  } catch {
    // Ignore localStorage failures
  }
}

export function clearSkippedWatchSeries(rootId?: string): void {
  try {
    if (!rootId) {
      localStorage.removeItem(WATCH_SKIPPED_SERIES_KEY);
      return;
    }
    const current = loadSkippedWatchSeries();
    const desktopPrefix = `watch::${rootId}`;
    const browserPrefix = `watch-browser::${rootId}`;
    const next: Record<string, { title: string; skippedAt: number }> = {};
    for (const [key, val] of Object.entries(current)) {
      if (key.startsWith(desktopPrefix) || key.startsWith(browserPrefix)) continue;
      next[key] = val;
    }
    localStorage.setItem(WATCH_SKIPPED_SERIES_KEY, JSON.stringify(next));
  } catch {
    // Ignore localStorage failures
  }
}

const ARCHIVE_BOOK_EXTS = new Set([
  '.cbz',
  '.zip',
  '.cbr',
  '.rar',
  '.pdf',
  '.epub',
  '.txt',
  '.md',
  '.markdown',
]);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.webp', '.avif', '.bmp', '.gif']);
const TEMP_DOWNLOAD_EXTS = new Set(['.crdownload', '.part', '.tmp', '.download', '.!ut']);
const SKIPPED_HIDDEN_RE = /^\.(git|svn|hg|vscode|idea|DS_Store|Trash|stfolder|stversions|sync|thumbnails|_)/i;

interface BrowserDirHandle extends FileSystemDirectoryHandle {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

function getExtLower(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

function cleanStem(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return stem.replace(/[_-]+/g, ' ').trim() || base;
}

const COVER_IMAGE_STEM_RE = /^(cover|folder|poster|thumb|thumbnail)$/i;

function isCoverStem(filename: string): boolean {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const dot = base.lastIndexOf('.');
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim();
  return COVER_IMAGE_STEM_RE.test(stem);
}

function basename(dirPath: string): string {
  const parts = dirPath.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || dirPath;
}

export function supportsWatchFolders(): boolean {
  if (isDesktopApp()) return true;
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export function buildWatchFingerprint(file: {
  seriesKey: string;
  relativePath: string;
  size: number;
  mtimeMs: number;
}): string {
  return `${file.seriesKey}::${file.relativePath}::${file.size}::${file.mtimeMs}`;
}

export function loadImportedWatchMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(WATCH_IMPORTED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, number>;
    }
    return {};
  } catch {
    return {};
  }
}

export function markWatchFilesImported(fingerprints: string[]): void {
  if (fingerprints.length === 0) return;
  try {
    const current = loadImportedWatchMap();
    const now = Date.now();
    for (const key of fingerprints) {
      current[key] = now;
    }
    localStorage.setItem(WATCH_IMPORTED_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore localStorage quota failures
  }
}

export function clearWatchFingerprintsForRoot(rootId: string): void {
  try {
    const current = loadImportedWatchMap();
    const desktopPrefix = `watch::${rootId}`;
    const browserPrefix = `watch-browser::${rootId}`;
    const next: Record<string, number> = {};
    for (const [key, val] of Object.entries(current)) {
      if (key.startsWith(desktopPrefix) || key.startsWith(browserPrefix)) {
        continue;
      }
      next[key] = val;
    }
    localStorage.setItem(WATCH_IMPORTED_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore localStorage failures
  }
}

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BROWSER_HANDLES_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BROWSER_HANDLES_STORE)) {
        db.createObjectStore(BROWSER_HANDLES_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readBrowserHandles(): Promise<BrowserDirHandle[]> {
  if (typeof indexedDB === 'undefined') return [];
  let db: IDBDatabase | null = null;
  try {
    db = await openHandlesDb();
    return await new Promise<BrowserDirHandle[]>((resolve) => {
      const tx = db!.transaction(BROWSER_HANDLES_STORE, 'readonly');
      const req = tx.objectStore(BROWSER_HANDLES_STORE).get(BROWSER_HANDLES_KEY);
      req.onsuccess = () => {
        const res = req.result;
        resolve(Array.isArray(res) ? (res as BrowserDirHandle[]) : []);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

async function writeBrowserHandles(handles: BrowserDirHandle[]): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  let db: IDBDatabase | null = null;
  try {
    db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(BROWSER_HANDLES_STORE, 'readwrite');
      tx.objectStore(BROWSER_HANDLES_STORE).put(handles, BROWSER_HANDLES_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB errors
  } finally {
    db?.close();
  }
}

async function walkBrowserDir(
  rootHandle: BrowserDirHandle,
  dirHandle: BrowserDirHandle,
  relParts: string[],
  depth: number,
  out: WatchedFileItem[]
): Promise<void> {
  if (depth > 8) return;
  for await (const [entryName, handle] of dirHandle.entries()) {
    if (SKIPPED_HIDDEN_RE.test(entryName) || entryName === '__MACOSX' || entryName === 'node_modules') {
      continue;
    }
    if (handle.kind === 'directory') {
      await walkBrowserDir(
        rootHandle,
        handle as BrowserDirHandle,
        [...relParts, entryName],
        depth + 1,
        out
      );
      continue;
    }
    if (handle.kind !== 'file') continue;

    const ext = getExtLower(entryName);
    if (TEMP_DOWNLOAD_EXTS.has(ext)) continue;
    const isArchiveOrBook = ARCHIVE_BOOK_EXTS.has(ext);
    const isImage = IMAGE_EXTS.has(ext);
    if (!isArchiveOrBook && !isImage) continue;

    let fileObj: File;
    try {
      fileObj = await (handle as FileSystemFileHandle).getFile();
    } catch {
      continue;
    }
    if (!fileObj || fileObj.size <= 0) continue;

    const parts = [...relParts, entryName];
    const relativePath = parts.join('/');

    let seriesTitle: string;
    let seriesKey: string;
    if (parts.length === 1) {
      if (isImage) {
        seriesTitle = rootHandle.name || 'Manga Folder';
        seriesKey = `watch-browser::${rootHandle.name}`;
      } else {
        seriesTitle = cleanStem(entryName);
        seriesKey = `watch-browser::${rootHandle.name}::${seriesTitle.toLowerCase()}`;
      }
    } else {
      seriesTitle = parts[0];
      seriesKey = `watch-browser::${rootHandle.name}::${parts[0].toLowerCase()}`;
    }

    const parentRelDir = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
    const isCoverImage = isImage && parts.length === 2 && isCoverStem(entryName);
    const nestedPrefix =
      !isImage && parts.length >= 3
        ? parts
            .slice(1, -1)
            .join(' / ')
            .replace(/[_-]+/g, ' ')
            .trim()
        : '';
    const baseStem = cleanStem(entryName);
    const archiveChapterName =
      nestedPrefix && !baseStem.toLowerCase().includes(nestedPrefix.toLowerCase())
        ? `${nestedPrefix} — ${baseStem}`
        : baseStem;
    const imgLeafDir = parts.length >= 2 ? parts[parts.length - 2] : seriesTitle;
    const imgNestedPrefix =
      isImage && parts.length >= 4
        ? parts
            .slice(1, -2)
            .join(' / ')
            .replace(/[_-]+/g, ' ')
            .trim()
        : '';
    const imgChapterName =
      imgNestedPrefix && !imgLeafDir.toLowerCase().includes(imgNestedPrefix.toLowerCase())
        ? `${imgNestedPrefix} — ${imgLeafDir}`
        : imgLeafDir;

    out.push({
      rootId: rootHandle.name,
      rootDir: rootHandle.name,
      fullPath: `${rootHandle.name}/${relativePath}`,
      relativePath,
      name: entryName,
      size: fileObj.size,
      mtimeMs: Math.round(fileObj.lastModified),
      seriesKey,
      seriesTitle,
      isImage,
      isCoverImage,
      chapterGroupKey: isImage && !isCoverImage ? `${seriesKey}::img::${parentRelDir}` : undefined,
      chapterName: isImage ? imgChapterName : archiveChapterName,
      file: fileObj,
    });
  }
}

export async function listWatchFolders(): Promise<WatchFolderEntry[]> {
  if (isDesktopApp()) {
    const dirs = await getDesktopWatchFolders();
    return dirs.map((dir) => ({
      id: dir,
      name: basename(dir),
      path: dir,
      source: 'desktop',
    }));
  }

  if (!supportsWatchFolders()) return [];
  const handles = await readBrowserHandles();
  const entries: WatchFolderEntry[] = [];
  for (const h of handles) {
    let needsPermission = false;
    try {
      const perm = await h.queryPermission?.({ mode: 'read' });
      needsPermission = perm !== 'granted';
    } catch {
      needsPermission = true;
    }
    entries.push({
      id: h.name,
      name: h.name,
      source: 'browser',
      needsPermission,
    });
  }
  return entries;
}

export async function addWatchFolder(): Promise<{
  canceled: boolean;
  added?: WatchFolderEntry;
  folders: WatchFolderEntry[];
}> {
  if (isDesktopApp()) {
    const res = await addDesktopWatchFolder();
    const folders = res.folders.map((dir) => ({
      id: dir,
      name: basename(dir),
      path: dir,
      source: 'desktop' as const,
    }));
    return {
      canceled: res.canceled,
      added: res.added
        ? {
            id: res.added,
            name: basename(res.added),
            path: res.added,
            source: 'desktop',
          }
        : undefined,
      folders,
    };
  }

  if (!supportsWatchFolders()) {
    return { canceled: true, folders: [] };
  }

  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<BrowserDirHandle>;
      }
    ).showDirectoryPicker;
    const handle = await picker({ mode: 'read' });
    const existing = await readBrowserHandles();
    const filtered: BrowserDirHandle[] = [];
    for (const h of existing) {
      const same = typeof h.isSameEntry === 'function' ? await h.isSameEntry(handle) : h.name === handle.name;
      if (!same) filtered.push(h);
    }
    const updated = [...filtered, handle];
    await writeBrowserHandles(updated);
    return {
      canceled: false,
      added: { id: handle.name, name: handle.name, source: 'browser', needsPermission: false },
      folders: await listWatchFolders(),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { canceled: true, folders: await listWatchFolders() };
    }
    throw err;
  }
}

export async function removeWatchFolder(folderId: string): Promise<WatchFolderEntry[]> {
  if (isDesktopApp()) {
    const dirs = await removeDesktopWatchFolder(folderId);
    return dirs.map((dir) => ({
      id: dir,
      name: basename(dir),
      path: dir,
      source: 'desktop',
    }));
  }

  const existing = await readBrowserHandles();
  const next = existing.filter((h) => h.name !== folderId);
  await writeBrowserHandles(next);
  return await listWatchFolders();
}

export async function scanWatchFolders(interactive = false): Promise<WatchScanBundle> {
  if (isDesktopApp()) {
    const res = await scanDesktopWatchFolders();
    const folders: WatchFolderEntry[] = res.folders.map((dir) => ({
      id: dir,
      name: basename(dir),
      path: dir,
      source: 'desktop',
    }));
    const files: WatchedFileItem[] = res.files.map((f) => ({
      ...f,
      rootId: f.rootDir,
    }));
    return { folders, files, supported: true };
  }

  if (!supportsWatchFolders()) {
    return { folders: [], files: [], supported: false };
  }

  const handles = await readBrowserHandles();
  const folders: WatchFolderEntry[] = [];
  const files: WatchedFileItem[] = [];

  for (const handle of handles) {
    let perm: PermissionState = 'prompt';
    try {
      perm = (await handle.queryPermission?.({ mode: 'read' })) ?? 'granted';
      if (perm !== 'granted' && interactive) {
        perm = (await handle.requestPermission?.({ mode: 'read' })) ?? 'denied';
      }
    } catch {
      perm = 'denied';
    }

    const granted = perm === 'granted';
    folders.push({
      id: handle.name,
      name: handle.name,
      source: 'browser',
      needsPermission: !granted,
    });

    if (granted) {
      await walkBrowserDir(handle, handle, [], 0, files);
    }
  }

  return { folders, files, supported: true };
}

const MAX_WATCH_READ_BYTES = 512 * 1024 * 1024; // 512 MB safety guard
const WATCH_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB IPC chunk size
const SINGLE_IPC_READ_LIMIT = 8 * 1024 * 1024;

function toOwnedUint8Array(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export async function loadWatchedFileAsFile(
  item: Pick<
    WatchedFileItem,
    'fullPath' | 'name' | 'mtimeMs' | 'isImage' | 'seriesTitle' | 'chapterName'
  > & { file?: File; size?: number }
): Promise<File> {
  let file: File;
  if (item.file) {
    file = item.file;
  } else {
    const stat = await statDesktopWatchFile(item.fullPath);
    const knownSize = stat?.size ?? item.size ?? 0;
    if (knownSize > MAX_WATCH_READ_BYTES) {
      reportCrashCode('KOMA-3001', `${item.name} (${knownSize} bytes)`);
      throw new Error(`[KOMA-3001] "${item.name}" is too large to open safely in memory (max 512 MB).`);
    }

    if (knownSize > SINGLE_IPC_READ_LIMIT && stat) {
      const parts: BlobPart[] = [];
      for (let offset = 0; offset < knownSize; offset += WATCH_CHUNK_BYTES) {
        const len = Math.min(WATCH_CHUNK_BYTES, knownSize - offset);
        const chunk = await readDesktopWatchFileRange(item.fullPath, offset, len);
        if (chunk.byteLength === 0) break;
        parts.push(toOwnedUint8Array(chunk));
        if (offset + WATCH_CHUNK_BYTES < knownSize) {
          await new Promise((resolve) => window.setTimeout(resolve, 4));
        }
      }
      file = new File(parts, item.name, { lastModified: stat.mtimeMs || item.mtimeMs });
    } else {
      const bytes = await readDesktopWatchFile(item.fullPath);
      file = new File([toOwnedUint8Array(bytes)], item.name, { lastModified: item.mtimeMs });
    }
  }

  // Attach webkitRelativePath when nested so image-folder chapter parsing preserves exact chapter names
  const syntheticRel = item.isImage
    ? `${item.seriesTitle}/${item.chapterName}/${item.name}`
    : `${item.seriesTitle}/${item.name}`;

  try {
    Object.defineProperty(file, 'webkitRelativePath', {
      value: syntheticRel,
      configurable: true,
    });
  } catch {
    // Non-configurable in some environments; ignore safely
  }

  return file;
}
