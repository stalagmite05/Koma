/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AniListTrackerModal } from './components/AniListTrackerModal';
import { AniListUserImportModal } from './components/AniListUserImportModal';
import { BrowseView } from './components/BrowseView';
import { CrashPopup } from './components/CrashPopup';
import { LibraryView } from './components/LibraryView';
import { NovelReaderView } from './components/NovelReaderView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { ReaderView } from './components/ReaderView';
import { SeriesEditModal, type SeriesEditPatch } from './components/SeriesEditModal';
import { SeriesOverviewModal } from './components/SeriesOverviewModal';
import { SettingsModal } from './components/SettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StatsView } from './components/StatsView';
import { StorageExplorerModal } from './components/StorageExplorerModal';
import { TopBar } from './components/TopBar';
import {
  DesktopUpdateStatus,
  getDesktopSafeMode,
  installDesktopUpdate,
  isDesktopApp,
  peekDesktopWatchCbz,
  setDesktopBootStep,
  subscribeDesktopUpdateStatus,
  subscribeWatchFolderChanged,
} from './utils/desktopBridge';
import { reportCrashCode, withCrashCode } from './utils/crashCodes';
import {
  WatchFolderEntry,
  WatchedFileItem,
  addWatchFolder,
  buildWatchFingerprint,
  clearSkippedWatchSeries,
  clearWatchFingerprintsForRoot,
  listWatchFolders,
  loadImportedWatchMap,
  loadIndexingBreadcrumb,
  loadSkippedWatchSeries,
  loadWatchedFileAsFile,
  markWatchFilesImported,
  markWatchSeriesSkipped,
  removeWatchFolder,
  scanWatchFolders,
  setIndexingBreadcrumb,
  supportsWatchFolders,
} from './utils/watchFolders';
import {
  ActiveView,
  Bookmark,
  Chapter,
  DEFAULT_KEYBINDS,
  DEFAULT_READER_SETTINGS,
  DEFAULT_READING_GOALS,
  EMPTY_READING_STATS,
  GlossaryEntry,
  Highlight,
  HighlightColor,
  KeybindAction,
  KeybindMap,
  ReaderSettings,
  ReadingGoals,
  ReadingStats,
  ReadingStatus,
  Series,
  SeriesMeta,
  WatchedChapterFileRef,
} from './types/reader';
import {
  AniListBrowseItem,
  AniListSearchResult,
  AniListUserListEntry,
  checkAniListUpdates,
  formatAniListFormat,
} from './utils/anilist';
import {
  importLocalFiles,
  naturalCompare,
  nextUniqueId,
} from './utils/cbzParser';
import { parseComicInfoXml, type ParsedComicInfo } from './utils/comicInfo';
import {
  loadChapterMedia,
  loadPersistedLocalSeries,
  persistCustomCover,
  persistLocalSeries,
  removePersistedLocalSeries,
} from './utils/idbStore';
import { importLightNovelFiles } from './utils/novelParser';
import {
  importCbrFiles,
  importPdfFiles,
} from './utils/pdfCbrParser';
import {
  ProgressMap,
  SeriesMetaMap,
  downloadBackupJson,
  getTodayKey,
  loadBookmarks,
  loadGlossary,
  loadHighlights,
  loadKeybinds,
  loadProgressMap,
  loadReaderSettings,
  loadReadingStats,
  loadSeriesMetaMap,
  parseBackupJson,
  saveBookmarks,
  saveGlossary,
  saveHighlights,
  saveKeybinds,
  saveProgressMap,
  saveReaderSettings,
  saveReadingStats,
  saveSeriesMetaMap,
} from './utils/storage';

interface ReaderTarget {
  seriesId: string;
  chapterId: string;
  pageIndex: number;
  pageRatio: number;
  jumpNonce: number;
}

function applySeriesMeta(series: Series, meta?: SeriesMeta): Series {
  if (!meta) return series;
  const hiddenSet = new Set(meta.hiddenChapterIds ?? []);
  const nameOverrides = meta.chapterNameOverrides ?? {};
  let chapters = series.chapters
    .filter((ch) => !hiddenSet.has(ch.id))
    .map((ch) => (nameOverrides[ch.id] ? { ...ch, name: nameOverrides[ch.id] } : ch));

  if (meta.chapterOrder && meta.chapterOrder.length > 0) {
    const idxMap = new Map(meta.chapterOrder.map((id, idx) => [id, idx]));
    chapters = [...chapters].sort((a, b) => {
      const posA = idxMap.has(a.id) ? idxMap.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const posB = idxMap.has(b.id) ? idxMap.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return posA - posB;
    });
  }

  return {
    ...series,
    title: meta.titleOverride || series.title,
    author: meta.authorOverride || series.author,
    description: meta.descriptionOverride ?? series.description,
    coverUrl: meta.coverUrlOverride || series.coverUrl,
    chapters,
  };
}

function normalizeMatchKey(value: string): string {
  return value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

async function downscaleCoverBlob(blob: Blob, maxWidth = 420): Promise<Blob> {
  if (typeof document === 'undefined') return blob;
  // Never decode oversized images into huge full-res RGBA bitmaps during thumbnailing
  if (blob.size > 12 * 1024 * 1024) return blob;
  const maxHeight = Math.round(maxWidth * 1.6);

  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      try {
        bitmap = await createImageBitmap(blob, {
          resizeWidth: maxWidth,
          resizeQuality: 'medium',
        });
      } catch {
        bitmap = await createImageBitmap(blob);
      }
      const { width, height } = bitmap;
      if (width <= 0 || height <= 0) return blob;
      if (width <= maxWidth && height <= maxHeight && blob.size <= 350 * 1024) {
        return blob;
      }
      const scale = Math.min(1, maxWidth / width, maxHeight / height);
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return blob;
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      const resized = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((out) => resolve(out), 'image/webp', 0.82)
      );
      canvas.width = 0;
      canvas.height = 0;
      return resized && resized.size > 0 ? resized : blob;
    } catch {
      return blob;
    } finally {
      try {
        bitmap?.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  return blob;
}

function mergeDuplicateLocalSeries(
  items: Series[],
  customCovers?: Map<string, string>
): {
  deduped: Series[];
  removedIds: string[];
  updatedSeries: Series[];
} {
  const deduped: Series[] = [];
  const removedIds: string[] = [];
  const updatedIds = new Set<string>();

  for (const item of items) {
    if (!item.isLocal) {
      deduped.push(item);
      continue;
    }

    const itemTitleKey = normalizeMatchKey(item.title);
    const matchIdx = deduped.findIndex((prev) => {
      if (!prev.isLocal) return false;
      if (item.watchKey && prev.watchKey && prev.watchKey === item.watchKey) return true;
      return normalizeMatchKey(prev.title) === itemTitleKey;
    });

    if (matchIdx === -1) {
      deduped.push(item);
      continue;
    }

    const existing = deduped[matchIdx];
    const chapterMap = new Map<string, Series['chapters'][number]>();
    for (const ch of existing.chapters) {
      chapterMap.set(normalizeMatchKey(ch.name), ch);
    }
    let addedFromDup = false;
    for (const ch of item.chapters) {
      const k = normalizeMatchKey(ch.name);
      if (!chapterMap.has(k)) {
        chapterMap.set(k, ch);
        addedFromDup = true;
      }
    }

    const mergedChapters = Array.from(chapterMap.values()).sort((a, b) =>
      naturalCompare(a.name, b.name)
    );
    const preferDupCover =
      customCovers?.has(item.id) && !customCovers?.has(existing.id);

    deduped[matchIdx] = {
      ...existing,
      watchKey: existing.watchKey || item.watchKey,
      coverUrl: preferDupCover ? item.coverUrl : existing.coverUrl || item.coverUrl,
      chapters: addedFromDup ? mergedChapters : existing.chapters,
    };
    removedIds.push(item.id);
    if (addedFromDup || (!existing.watchKey && item.watchKey) || preferDupCover) {
      updatedIds.add(existing.id);
    }
  }

  return {
    deduped,
    removedIds,
    updatedSeries: deduped.filter((s) => updatedIds.has(s.id)),
  };
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>(ActiveView.Library);
  const [seriesList, setSeriesList] = useState<Series[]>([]);
  const [progressMap, setProgressMap] = useState<ProgressMap>(() => loadProgressMap());
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(() => loadBookmarks());
  const [highlights, setHighlights] = useState<Highlight[]>(() => loadHighlights());
  const [glossary, setGlossary] = useState<GlossaryEntry[]>(() => loadGlossary());
  const [seriesMetaMap, setSeriesMetaMap] = useState<SeriesMetaMap>(() => loadSeriesMetaMap());
  const [settings, setSettings] = useState<ReaderSettings>(() => loadReaderSettings());
  const [stats, setStats] = useState<ReadingStats>(() => loadReadingStats());
  const [keybinds, setKeybinds] = useState<KeybindMap>(() => loadKeybinds());
  const [editingSeriesId, setEditingSeriesId] = useState<string | null>(null);
  const [overviewSeriesId, setOverviewSeriesId] = useState<string | null>(null);
  const [trackingSeriesId, setTrackingSeriesId] = useState<string | null>(null);
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showStorageExplorer, setShowStorageExplorer] = useState(false);
  const [showAniListUserImport, setShowAniListUserImport] = useState(false);
  const [isZenMode, setIsZenMode] = useState(false);
  const [desktopUpdateStatus, setDesktopUpdateStatus] = useState<DesktopUpdateStatus>({ state: 'idle' });
  const [dismissedUpdateBanner, setDismissedUpdateBanner] = useState(false);

  const [readerTarget, setReaderTarget] = useState<ReaderTarget>({
    seriesId: '',
    chapterId: '',
    pageIndex: 0,
    pageRatio: 0,
    jumpNonce: 0,
  });

  const [isImporting, setIsImporting] = useState(false);
  const [importStatus, setImportStatus] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [watchFolders, setWatchFolders] = useState<WatchFolderEntry[]>([]);
  const [isScanningWatch, setIsScanningWatch] = useState(false);
  const [isLocalHydrated, setIsLocalHydrated] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const localObjectUrlsRef = useRef<Map<string, string[]>>(new Map());
  const customCoverUrlsRef = useRef<Map<string, string>>(new Map());
  const loadedWatchChaptersRef = useRef<
    { seriesId: string; chapterId: string; urls: string[] }[]
  >([]);
  const hydratingChapterPromisesRef = useRef<Map<string, Promise<Chapter | null>>>(new Map());
  const openChapterSeqRef = useRef(0);
  const seriesListRef = useRef<Series[]>(seriesList);
  const progressSaveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seenPagesRef = useRef<Set<string>>(new Set());
  const watchScanInFlightRef = useRef(false);
  const watchRescanPendingRef = useRef(false);

  useEffect(() => {
    seriesListRef.current = seriesList;
  }, [seriesList]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // Track series whose chapter blobs still live inline in legacy IndexedDB format so we never
  // run an OOM-prone automatic startup migration or accidentally overwrite their inline chapters.
  const legacySeriesIdsRef = useRef<Set<string>>(new Set());

  // Hydrate lightweight series metadata and covers from IndexedDB in a single pass on startup
  useEffect(() => {
    let cancelled = false;

    (async () => {
      void setDesktopBootStep('renderer:mount');
      const safeMode = await getDesktopSafeMode();
      if (cancelled) return;
      void setDesktopBootStep(safeMode ? 'renderer:idb:start:safe-mode' : 'renderer:idb:start');
      const { seriesList: savedLocal, urlMap, customCovers, legacyMigrationIds, skippedIds } =
        await loadPersistedLocalSeries();
      legacySeriesIdsRef.current = new Set(legacyMigrationIds);
      void setDesktopBootStep(
        `renderer:idb:done (${savedLocal.length} series, ${customCovers.size} covers, ${legacyMigrationIds.length} legacy, ${skippedIds.length} skipped)`
      );
      if (skippedIds.length > 0) {
        showToast(
          withCrashCode(
            'KOMA-4002',
            `Skipped ${skippedIds.length} oversized saved ${skippedIds.length === 1 ? 'record' : 'records'} to prevent out-of-memory crash`
          )
        );
      }
      if (cancelled) {
        urlMap.forEach((urls) => urls.forEach((u) => URL.revokeObjectURL(u)));
        customCovers.forEach((u) => URL.revokeObjectURL(u));
        return;
      }

      urlMap.forEach((urls, id) => localObjectUrlsRef.current.set(id, urls));
      customCovers.forEach((u, id) => customCoverUrlsRef.current.set(id, u));

      if (savedLocal.length > 0 || customCovers.size > 0) {
        const existingIds = new Set(seriesListRef.current.map((s) => s.id));
        const combined = [
          ...savedLocal.filter((s) => !existingIds.has(s.id)),
          ...seriesListRef.current,
        ].map((s) =>
          customCovers.has(s.id) ? { ...s, coverUrl: customCovers.get(s.id)! } : s
        );

        const { deduped, removedIds, updatedSeries } = mergeDuplicateLocalSeries(
          combined,
          customCovers
        );
        if (!safeMode) {
          const legacySet = legacySeriesIdsRef.current;
          for (const dupId of removedIds) {
            if (!legacySet.has(dupId)) {
              void removePersistedLocalSeries(dupId);
            }
          }
          for (const updated of updatedSeries) {
            if (!legacySet.has(updated.id)) {
              void persistLocalSeries(updated);
            }
          }
        }

        seriesListRef.current = deduped;
        setSeriesList(deduped);
        void setDesktopBootStep(`renderer:shelf-set (${deduped.length} series)`);

        const firstReadable = deduped.find((s) => s.isLocal && s.chapters.length > 0);
        if (firstReadable) {
          setReaderTarget((prev) =>
            prev.seriesId
              ? prev
              : {
                  seriesId: firstReadable.id,
                  chapterId: firstReadable.chapters[0].id,
                  pageIndex: 0,
                  pageRatio: 0,
                  jumpNonce: prev.jumpNonce,
                }
          );
        }
      }
      setIsLocalHydrated(true);
      void setDesktopBootStep('renderer:hydrated');
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Listen to Electron desktop auto-update status when packaged as .exe
  useEffect(() => {
    return subscribeDesktopUpdateStatus((status) => {
      setDesktopUpdateStatus(status);
      if (status.state === 'downloaded') {
        setDismissedUpdateBanner(false);
      }
    });
  }, []);

  // Revoke Object URLs on unmount
  useEffect(() => {
    const urlMap = localObjectUrlsRef.current;
    const coverMap = customCoverUrlsRef.current;
    const watchChapters = loadedWatchChaptersRef.current;
    return () => {
      urlMap.forEach((urls) => urls.forEach((u) => URL.revokeObjectURL(u)));
      coverMap.forEach((u) => URL.revokeObjectURL(u));
      watchChapters.forEach((entry) => entry.urls.forEach((u) => URL.revokeObjectURL(u)));
      if (progressSaveTimerRef.current) window.clearTimeout(progressSaveTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Prevent stray file drops outside LibraryView from navigating/reloading Chromium
  useEffect(() => {
    const preventFileNavigation = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventFileNavigation);
    window.addEventListener('drop', preventFileNavigation);
    return () => {
      window.removeEventListener('dragover', preventFileNavigation);
      window.removeEventListener('drop', preventFileNavigation);
    };
  }, []);

  // Persist lightweight state to localStorage
  useEffect(() => saveBookmarks(bookmarks), [bookmarks]);
  useEffect(() => saveHighlights(highlights), [highlights]);
  useEffect(() => saveGlossary(glossary), [glossary]);
  useEffect(() => saveSeriesMetaMap(seriesMetaMap), [seriesMetaMap]);
  useEffect(() => saveReaderSettings(settings), [settings]);
  useEffect(() => saveReadingStats(stats), [stats]);
  useEffect(() => saveKeybinds(keybinds), [keybinds]);

  // Global '?' shortcut to open keyboard shortcuts outside reader inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showShortcuts || showSettings) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === keybinds.showHelp || (e.key === '?' && activeView !== ActiveView.Reader)) {
        e.preventDefault();
        setShowShortcuts(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, keybinds.showHelp, showShortcuts, showSettings]);

  // Ensure Zen mode resets if user leaves reader view
  useEffect(() => {
    if (activeView !== ActiveView.Reader && isZenMode) {
      setIsZenMode(false);
    }
  }, [activeView, isZenMode]);

  // Track active reading time every 5 seconds while inside Reader view
  useEffect(() => {
    if (activeView !== ActiveView.Reader) return;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      const series = seriesList.find((s) => s.id === readerTarget.seriesId);
      const chapter = series?.chapters.find((c) => c.id === readerTarget.chapterId);
      if (!series || !chapter) return;

      const today = getTodayKey();
      const deltaSec = 5;
      setStats((prev) => {
        const nextDaily = {
          ...prev.dailySeconds,
          [today]: (prev.dailySeconds[today] ?? 0) + deltaSec,
        };
        const existingIdx = prev.recentSessions.findIndex(
          (sess) =>
            sess.seriesId === series.id &&
            sess.chapterId === chapter.id &&
            sess.dateKey === today
        );
        let nextSessions = [...prev.recentSessions];
        if (existingIdx >= 0) {
          const updated = {
            ...nextSessions[existingIdx],
            durationSec: nextSessions[existingIdx].durationSec + deltaSec,
            endedAt: Date.now(),
          };
          nextSessions.splice(existingIdx, 1);
          nextSessions = [updated, ...nextSessions];
        } else {
          nextSessions = [
            {
              id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              seriesId: series.id,
              seriesTitle: series.title,
              chapterId: chapter.id,
              chapterName: chapter.name,
              mediaType: series.mediaType,
              pagesRead: 0,
              wordsRead: 0,
              durationSec: deltaSec,
              dateKey: today,
              endedAt: Date.now(),
            },
            ...nextSessions,
          ].slice(0, 40);
        }

        return {
          ...prev,
          totalSecondsRead: prev.totalSecondsRead + deltaSec,
          dailySeconds: nextDaily,
          recentSessions: nextSessions,
        };
      });
    }, 5000);

    return () => window.clearInterval(interval);
  }, [activeView, readerTarget.seriesId, readerTarget.chapterId, seriesList]);

  const orderedSeriesList = useMemo(
    () => seriesList.map((s) => applySeriesMeta(s, seriesMetaMap[s.id])),
    [seriesList, seriesMetaMap]
  );
  const allCollections = useMemo(() => {
    const activeIds = new Set(seriesList.map((s) => s.id));
    return Array.from(
      new Set(
        Object.entries(seriesMetaMap)
          .filter(([id]) => activeIds.has(id))
          .flatMap(([, m]) => m.collections ?? [])
      )
    ).sort();
  }, [seriesList, seriesMetaMap]);

  const parseFilesToResult = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files);
    const hasNovelFile = list.some((f) => /\.(epub|txt|md|markdown)$/i.test(f.name));
    const hasPdfFile = list.some((f) => /\.pdf$/i.test(f.name));

    if (hasNovelFile) {
      setImportStatus('Parsing light novel…');
      return await importLightNovelFiles(list, (msg) => setImportStatus(msg));
    }
    if (hasPdfFile) {
      setImportStatus('Rendering PDF pages…');
      return await importPdfFiles(
        list.filter((f) => /\.pdf$/i.test(f.name)),
        (msg) => setImportStatus(msg)
      );
    }

    // Sniff magic bytes for comic archives so .rar files and misnamed RAR/ZIP archives extract cleanly
    const rarArchiveFiles: File[] = [];
    const zipOrOtherFiles: File[] = [];
    for (const f of list) {
      if (/\.(cbz|zip|cbr|rar)$/i.test(f.name)) {
        try {
          const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
          const isRarSig =
            head.length >= 4 &&
            head[0] === 0x52 &&
            head[1] === 0x61 &&
            head[2] === 0x72 &&
            head[3] === 0x21;
          const isZipSig = head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b;
          if (isRarSig || (!isZipSig && /\.(cbr|rar)$/i.test(f.name))) {
            rarArchiveFiles.push(f);
            continue;
          }
        } catch {
          if (/\.(cbr|rar)$/i.test(f.name)) {
            rarArchiveFiles.push(f);
            continue;
          }
        }
      }
      zipOrOtherFiles.push(f);
    }

    const hasNonRarZip = zipOrOtherFiles.some((f) => /\.(cbz|zip|cbr|rar)$/i.test(f.name));
    if (rarArchiveFiles.length > 0 && !hasNonRarZip) {
      setImportStatus('Extracting RAR archive…');
      return await importCbrFiles(rarArchiveFiles, (msg) => setImportStatus(msg));
    }
    setImportStatus('Scanning archives…');
    return await importLocalFiles(list, (msg) => setImportStatus(msg));
  }, []);

  const hydrateWatchedChapter = useCallback(
    async (seriesId: string, chapterId: string): Promise<Chapter | null> => {
      const series = seriesListRef.current.find((s) => s.id === seriesId);
      const chapter = series?.chapters.find((c) => c.id === chapterId);
      if (!series || !chapter) return null;

      const isAlreadyHydrated =
        chapter.pages.length > 0 || (chapter.blocks && chapter.blocks.length > 0);
      if (isAlreadyHydrated) {
        // Touch LRU entry if this is a cached watch chapter
        const existingIdx = loadedWatchChaptersRef.current.findIndex(
          (e) => e.seriesId === seriesId && e.chapterId === chapterId
        );
        if (existingIdx >= 0) {
          const [entry] = loadedWatchChaptersRef.current.splice(existingIdx, 1);
          loadedWatchChaptersRef.current.push(entry);
        }
        return chapter;
      }

      if (
        (!chapter.watchSource || chapter.watchSource.files.length === 0) &&
        !chapter.hasPersistedMedia
      ) {
        return chapter;
      }

      const lockKey = `${seriesId}::${chapterId}`;
      const pending = hydratingChapterPromisesRef.current.get(lockKey);
      if (pending) return pending;

      const loadPromise = (async (): Promise<Chapter | null> => {
        try {
          setIsImporting(true);
          setImportStatus(`Loading ${chapter.name}…`);

          let hydratedChapter: Chapter;
          let objectUrls: string[] = [];
          let extractedDirection: Series['defaultDirection'];

          if (chapter.watchSource && chapter.watchSource.files.length > 0) {
            const files = chapter.watchSource.files;
            const fileObjs: File[] = [];
            const CHUNK = 6;
            for (let i = 0; i < files.length; i += CHUNK) {
              const slice = files.slice(i, i + CHUNK);
              const loaded = await Promise.all(slice.map((item) => loadWatchedFileAsFile(item)));
              fileObjs.push(...loaded);
              if (i + CHUNK < files.length) {
                await new Promise((resolve) => window.setTimeout(resolve, 10));
              }
            }

            const res = await parseFilesToResult(fileObjs);
            const extractedComicInfo =
              'comicInfo' in res
                ? (res as { comicInfo?: ParsedComicInfo }).comicInfo
                : undefined;
            extractedDirection = extractedComicInfo?.defaultDirection;
            const extractedNovel = res.series.chapters.find((c) => c.contentType === 'novel');
            const combinedPages = res.series.chapters.flatMap((c) => c.pages);
            objectUrls = res.objectUrls;

            hydratedChapter = extractedNovel
              ? {
                  ...chapter,
                  contentType: 'novel',
                  blocks: extractedNovel.blocks,
                  footnotes: extractedNovel.footnotes,
                  wordCount: extractedNovel.wordCount,
                  illustrationCount: extractedNovel.illustrationCount,
                  pages: [],
                }
              : {
                  ...chapter,
                  pages: combinedPages,
                  estimatedPages:
                    combinedPages.length > 0 ? combinedPages.length : chapter.estimatedPages,
                };
          } else {
            const media = await loadChapterMedia(seriesId, chapterId);
            if (!media || (media.pages.length === 0 && !(media.blocks && media.blocks.length > 0))) {
              reportCrashCode('KOMA-4003', `Missing chapter media: ${seriesId}/${chapterId} (${chapter.name})`);
              showToast(withCrashCode('KOMA-4003', `Could not load "${chapter.name}" from saved storage.`));
              return null;
            }
            objectUrls = media.objectUrls;
            hydratedChapter = {
              ...chapter,
              pages: media.pages,
              blocks: media.blocks,
              estimatedPages:
                media.pages.length > 0 ? media.pages.length : chapter.estimatedPages,
              hasPersistedMedia: true,
            };
          }

          // Maintain a small LRU cache of at most 3 hydrated lazy chapters in RAM
          const evictedTargets: { seriesId: string; chapterId: string }[] = [];
          loadedWatchChaptersRef.current = loadedWatchChaptersRef.current.filter(
            (e) => !(e.seriesId === seriesId && e.chapterId === chapterId)
          );
          loadedWatchChaptersRef.current.push({
            seriesId,
            chapterId,
            urls: objectUrls,
          });
          while (loadedWatchChaptersRef.current.length > 3) {
            const oldest = loadedWatchChaptersRef.current.shift();
            if (oldest) {
              oldest.urls.forEach((u) => URL.revokeObjectURL(u));
              evictedTargets.push({
                seriesId: oldest.seriesId,
                chapterId: oldest.chapterId,
              });
            }
          }

          let lazyCoverUrl: string | undefined;
          const targetSeriesNow = seriesListRef.current.find((s) => s.id === seriesId);
          const needsCoverUpgrade =
            Boolean(targetSeriesNow) &&
            (!targetSeriesNow?.coverUrl ||
              targetSeriesNow.coverUrl.startsWith('data:image/svg+xml')) &&
            hydratedChapter.pages.length > 0 &&
            Boolean(hydratedChapter.pages[0]?.url);
          if (needsCoverUpgrade) {
            try {
              const firstUrl = hydratedChapter.pages[0].url;
              const resp = await fetch(firstUrl);
              const rawBlob = await resp.blob();
              const thumbBlob = await downscaleCoverBlob(rawBlob, 420);
              const thumbFile = new File([thumbBlob], 'cover.webp', {
                type: thumbBlob.type || 'image/webp',
              });
              const oldCustom = customCoverUrlsRef.current.get(seriesId);
              if (oldCustom) URL.revokeObjectURL(oldCustom);
              lazyCoverUrl = URL.createObjectURL(thumbFile);
              customCoverUrlsRef.current.set(seriesId, lazyCoverUrl);
              void persistCustomCover(seriesId, thumbFile);
            } catch {
              // Best-effort cover generation only
            }
          }

          const evictedSet = new Set(
            evictedTargets.map((t) => `${t.seriesId}::${t.chapterId}`)
          );
          const applyChapterUpdates = (list: Series[]): Series[] =>
            list.map((s) => {
              const touchesTarget = s.id === seriesId;
              const touchesEvicted = evictedTargets.some((t) => t.seriesId === s.id);
              if (!touchesTarget && !touchesEvicted) return s;
              const nextDirection =
                touchesTarget && !s.defaultDirection && extractedDirection
                  ? extractedDirection
                  : s.defaultDirection;
              const nextCover = touchesTarget && lazyCoverUrl ? lazyCoverUrl : s.coverUrl;
              return {
                ...s,
                coverUrl: nextCover,
                defaultDirection: nextDirection,
                chapters: s.chapters.map((c) => {
                  if (s.id === seriesId && c.id === chapterId) return hydratedChapter;
                  if (evictedSet.has(`${s.id}::${c.id}`) && (c.watchSource || c.hasPersistedMedia)) {
                    return {
                      ...c,
                      pages: [],
                      blocks: undefined,
                      estimatedPages:
                        c.pages.length > 0 ? c.pages.length : c.estimatedPages,
                    };
                  }
                  return c;
                }),
              };
            });

          seriesListRef.current = applyChapterUpdates(seriesListRef.current);
          setSeriesList(applyChapterUpdates);
          return hydratedChapter;
        } catch (err) {
          reportCrashCode('KOMA-3004', `Chapter "${chapter.name}": ${err instanceof Error ? err.message : err}`);
          showToast(
            withCrashCode(
              'KOMA-3004',
              err instanceof Error
                ? err.message
                : `Could not open "${chapter.name}" from disk.`
            )
          );
          return null;
        } finally {
          hydratingChapterPromisesRef.current.delete(lockKey);
          if (hydratingChapterPromisesRef.current.size === 0 && !watchScanInFlightRef.current) {
            setIsImporting(false);
            setImportStatus('');
          }
        }
      })();

      hydratingChapterPromisesRef.current.set(lockKey, loadPromise);
      return loadPromise;
    },
    [parseFilesToResult, showToast]
  );

  const handleOpenChapter = useCallback(
    async (seriesId: string, chapterId: string, pageIndex = 0, pageRatio = 0) => {
      const seq = ++openChapterSeqRef.current;
      const initialSeries = seriesListRef.current.find((s) => s.id === seriesId);
      const initialChapter = initialSeries?.chapters.find((c) => c.id === chapterId);

      if (
        (initialChapter?.watchSource || initialChapter?.hasPersistedMedia) &&
        initialChapter.pages.length === 0 &&
        (!initialChapter.blocks || initialChapter.blocks.length === 0)
      ) {
        const hydrated = await hydrateWatchedChapter(seriesId, chapterId);
        if (seq !== openChapterSeqRef.current) return;
        if (
          !hydrated ||
          (hydrated.pages.length === 0 && (!hydrated.blocks || hydrated.blocks.length === 0))
        ) {
          return;
        }
      }

      if (seq !== openChapterSeqRef.current) return;
      const series = seriesListRef.current.find((s) => s.id === seriesId);
      const chapter = series?.chapters.find((c) => c.id === chapterId);
      const resolvedPageIndex =
        pageIndex < 0
          ? Math.max(
              0,
              chapter?.contentType === 'novel'
                ? (chapter.blocks?.length ?? 1) - 1
                : (chapter?.pages.length ?? 1) - 1
            )
          : pageIndex;

      // Apply ComicInfo.xml default reading direction (e.g., Manga RTL) when present
      if (series?.defaultDirection) {
        setSettings((prev) => ({ ...prev, readingDirection: series.defaultDirection! }));
      }

      setReaderTarget((prev) => ({
        seriesId,
        chapterId,
        pageIndex: resolvedPageIndex,
        pageRatio,
        jumpNonce: prev.jumpNonce + 1,
      }));
      setActiveView(ActiveView.Reader);

      if (series && chapter) {
        setProgressMap((prev) => {
          const existing = prev[seriesId];
          const updated: ProgressMap = {
            ...prev,
            [seriesId]: {
              seriesId,
              chapterId,
              chapterName: chapter.name,
              pageIndex: resolvedPageIndex,
              pageRatio,
              completedChapterIds: existing?.completedChapterIds ?? [],
              updatedAt: Date.now(),
            },
          };
          saveProgressMap(updated);
          return updated;
        });
      }
    },
    [hydrateWatchedChapter]
  );

  const handleProgressChange = useCallback(
    (pageIndex: number, pageRatio: number) => {
      const { seriesId, chapterId } = readerTarget;
      const series = seriesList.find((s) => s.id === seriesId);
      const chapter = series?.chapters.find((c) => c.id === chapterId);
      if (!series || !chapter) return;

      // Record unique pages / paragraphs visited into stats
      const visitKey = `${seriesId}:${chapterId}:${pageIndex}`;
      if (!seenPagesRef.current.has(visitKey)) {
        seenPagesRef.current.add(visitKey);
        const today = getTodayKey();
        let wordsDelta = 0;
        if (chapter.contentType === 'novel') {
          const blk = chapter.blocks?.[pageIndex];
          if (blk && (blk.type === 'paragraph' || blk.type === 'blockquote')) {
            wordsDelta = blk.runs
              .map((r) => r.text)
              .join(' ')
              .trim()
              .split(/\s+/)
              .filter(Boolean).length;
          }
        }
        setStats((prev) => {
          const nextSessions = [...prev.recentSessions];
          const existingIdx = nextSessions.findIndex(
            (sess) =>
              sess.seriesId === series.id &&
              sess.chapterId === chapter.id &&
              sess.dateKey === today
          );
          if (existingIdx >= 0) {
            nextSessions[existingIdx] = {
              ...nextSessions[existingIdx],
              pagesRead:
                nextSessions[existingIdx].pagesRead + (chapter.contentType === 'images' ? 1 : 0),
              wordsRead: nextSessions[existingIdx].wordsRead + wordsDelta,
              endedAt: Date.now(),
            };
          }
          return {
            ...prev,
            totalPagesRead: prev.totalPagesRead + (chapter.contentType === 'images' ? 1 : 0),
            totalWordsRead: prev.totalWordsRead + wordsDelta,
            recentSessions: nextSessions,
          };
        });
      }

      setProgressMap((prev) => {
        const existing = prev[seriesId];
        const next: ProgressMap = {
          ...prev,
          [seriesId]: {
            seriesId,
            chapterId,
            chapterName: chapter.name,
            pageIndex,
            pageRatio,
            completedChapterIds: existing?.completedChapterIds ?? [],
            updatedAt: Date.now(),
          },
        };
        if (progressSaveTimerRef.current) window.clearTimeout(progressSaveTimerRef.current);
        progressSaveTimerRef.current = window.setTimeout(() => saveProgressMap(next), 350);
        return next;
      });
    },
    [readerTarget, seriesList]
  );

  const handleToggleChapterComplete = useCallback(
    (chapterId: string) => {
      const { seriesId } = readerTarget;
      setProgressMap((prev) => {
        const existing = prev[seriesId];
        const currentCompleted = existing?.completedChapterIds ?? [];
        const has = currentCompleted.includes(chapterId);
        const completedChapterIds = has
          ? currentCompleted.filter((id) => id !== chapterId)
          : [...currentCompleted, chapterId];

        const next: ProgressMap = {
          ...prev,
          [seriesId]: {
            seriesId,
            chapterId: existing?.chapterId ?? chapterId,
            chapterName: existing?.chapterName ?? '',
            pageIndex: existing?.pageIndex ?? 0,
            pageRatio: existing?.pageRatio ?? 0,
            completedChapterIds,
            updatedAt: Date.now(),
          },
        };
        saveProgressMap(next);
        showToast(has ? 'Removed read mark' : 'Chapter marked as read');
        return next;
      });
    },
    [readerTarget, showToast]
  );

  const handleMarkChapterComplete = useCallback(
    (chapterId: string) => {
      const { seriesId } = readerTarget;
      setProgressMap((prev) => {
        const existing = prev[seriesId];
        const currentCompleted = existing?.completedChapterIds ?? [];
        if (currentCompleted.includes(chapterId)) return prev;
        const next: ProgressMap = {
          ...prev,
          [seriesId]: {
            seriesId,
            chapterId: existing?.chapterId ?? chapterId,
            chapterName: existing?.chapterName ?? '',
            pageIndex: existing?.pageIndex ?? 0,
            pageRatio: existing?.pageRatio ?? 0,
            completedChapterIds: [...currentCompleted, chapterId],
            updatedAt: Date.now(),
          },
        };
        saveProgressMap(next);
        showToast('Chapter marked as completed');
        return next;
      });
    },
    [readerTarget, showToast]
  );

  const handleLinkTracker = useCallback(
    (seriesId: string, entry: AniListSearchResult) => {
      const localCount = orderedSeriesList.find((s) => s.id === seriesId)?.chapters.length ?? 0;
      const hasNewerThanLocal =
        entry.chapters !== null && localCount > 0 && entry.chapters > localCount;
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId] ?? {
          seriesId,
          status: ReadingStatus.PlanToRead,
          tags: [],
          notes: '',
          favorite: false,
          updatedAt: Date.now(),
        };
        return {
          ...prev,
          [seriesId]: {
            ...existing,
            tracker: {
              provider: 'anilist',
              externalId: entry.id,
              title: entry.title,
              format: entry.format,
              status: entry.status,
              siteUrl: entry.siteUrl,
              knownChapters: hasNewerThanLocal ? localCount : entry.chapters,
              knownVolumes: entry.volumes,
              latestChapters: entry.chapters,
              latestVolumes: entry.volumes,
              hasUpdate: hasNewerThanLocal,
              lastCheckedAt: Date.now(),
            },
            updatedAt: Date.now(),
          },
        };
      });
      showToast(
        hasNewerThanLocal
          ? `Linked to AniList — ${entry.chapters} chapters available`
          : `Linked to ${entry.title}`
      );
    },
    [orderedSeriesList, showToast]
  );

  const handleUnlinkTracker = useCallback(
    (seriesId: string) => {
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId];
        if (!existing) return prev;
        return {
          ...prev,
          [seriesId]: {
            ...existing,
            tracker: undefined,
            updatedAt: Date.now(),
          },
        };
      });
      showToast('AniList tracker unlinked');
    },
    [showToast]
  );

  const handleMarkUpdateSeen = useCallback(
    (seriesId: string) => {
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId];
        if (!existing?.tracker) return prev;
        return {
          ...prev,
          [seriesId]: {
            ...existing,
            tracker: {
              ...existing.tracker,
              knownChapters: existing.tracker.latestChapters,
              knownVolumes: existing.tracker.latestVolumes,
              hasUpdate: false,
            },
            updatedAt: Date.now(),
          },
        };
      });
      showToast('Update acknowledged');
    },
    [showToast]
  );

  const handleCheckSingleUpdate = useCallback(
    async (seriesId: string) => {
      const tracker = seriesMetaMap[seriesId]?.tracker;
      if (!tracker) return;
      try {
        const results = await checkAniListUpdates([tracker.externalId]);
        const latest = results.get(tracker.externalId);
        if (!latest) {
          showToast('Series not found on AniList');
          return;
        }
        const localCount = orderedSeriesList.find((s) => s.id === seriesId)?.chapters.length ?? 0;
        const chIncreased =
          latest.chapters !== null &&
          ((tracker.knownChapters !== null && latest.chapters > tracker.knownChapters) ||
            (tracker.knownChapters === null && latest.chapters > localCount));
        const volIncreased =
          latest.volumes !== null &&
          tracker.knownVolumes !== null &&
          latest.volumes > tracker.knownVolumes;
        const hasUpdate = tracker.hasUpdate || chIncreased || volIncreased;
        setSeriesMetaMap((prev) => {
          const existing = prev[seriesId];
          if (!existing?.tracker) return prev;
          return {
            ...prev,
            [seriesId]: {
              ...existing,
              tracker: {
                ...existing.tracker,
                title: latest.title,
                format: latest.format,
                status: latest.status,
                siteUrl: latest.siteUrl,
                latestChapters: latest.chapters,
                latestVolumes: latest.volumes,
                hasUpdate,
                lastCheckedAt: Date.now(),
              },
              updatedAt: Date.now(),
            },
          };
        });
        showToast(hasUpdate ? 'New update available on AniList' : 'Up to date on AniList');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach AniList';
        showToast(msg);
      }
    },
    [seriesMetaMap, orderedSeriesList, showToast]
  );

  const handleCheckAllUpdates = useCallback(async () => {
    const linked = orderedSeriesList.filter((s) => Boolean(seriesMetaMap[s.id]?.tracker));
    if (linked.length === 0) {
      showToast('Link a series to AniList first to check for updates');
      return;
    }
    setIsCheckingUpdates(true);
    try {
      const ids = Array.from(
        new Set(linked.map((s) => seriesMetaMap[s.id]!.tracker!.externalId))
      );
      const results = await checkAniListUpdates(ids);
      let newUpdates = 0;
      const now = Date.now();
      setSeriesMetaMap((prev) => {
        const next = { ...prev };
        for (const s of linked) {
          const existing = next[s.id];
          const tracker = existing?.tracker;
          if (!existing || !tracker) continue;
          const latest = results.get(tracker.externalId);
          if (!latest) continue;
          const localCount = s.chapters.length;
          const chIncreased =
            latest.chapters !== null &&
            ((tracker.knownChapters !== null && latest.chapters > tracker.knownChapters) ||
              (tracker.knownChapters === null && latest.chapters > localCount));
          const volIncreased =
            latest.volumes !== null &&
            tracker.knownVolumes !== null &&
            latest.volumes > tracker.knownVolumes;
          const hasUpdate = tracker.hasUpdate || chIncreased || volIncreased;
          if (hasUpdate) newUpdates += 1;
          next[s.id] = {
            ...existing,
            tracker: {
              ...tracker,
              title: latest.title,
              format: latest.format,
              status: latest.status,
              siteUrl: latest.siteUrl,
              latestChapters: latest.chapters,
              latestVolumes: latest.volumes,
              hasUpdate,
              lastCheckedAt: now,
            },
            updatedAt: now,
          };
        }
        return next;
      });
      showToast(
        newUpdates > 0
          ? `${newUpdates} ${newUpdates === 1 ? 'series has' : 'series have'} updates on AniList`
          : `All ${linked.length} linked series are up to date`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AniList';
      showToast(msg);
    } finally {
      setIsCheckingUpdates(false);
    }
  }, [orderedSeriesList, seriesMetaMap, showToast]);

  const handleResetSeriesProgress = useCallback(
    (seriesId: string) => {
      setProgressMap((prev) => {
        const next = { ...prev };
        delete next[seriesId];
        saveProgressMap(next);
        return next;
      });
      showToast('Reading progress reset');
    },
    [showToast]
  );

  const handleToggleFavorite = useCallback(
    (seriesId: string) => {
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId] ?? {
          seriesId,
          status: ReadingStatus.PlanToRead,
          tags: [],
          notes: '',
          favorite: false,
          updatedAt: Date.now(),
        };
        const nextFav = !existing.favorite;
        showToast(nextFav ? 'Added to favorites' : 'Removed from favorites');
        return {
          ...prev,
          [seriesId]: {
            ...existing,
            favorite: nextFav,
            updatedAt: Date.now(),
          },
        };
      });
    },
    [showToast]
  );

  const handleToggleUpNext = useCallback(
    (seriesId: string) => {
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId] ?? {
          seriesId,
          status: ReadingStatus.PlanToRead,
          tags: [],
          notes: '',
          updatedAt: Date.now(),
        };
        const nextUp = !existing.upNext;
        showToast(nextUp ? 'Added to Up Next queue' : 'Removed from Up Next queue');
        return {
          ...prev,
          [seriesId]: {
            ...existing,
            upNext: nextUp,
            updatedAt: Date.now(),
          },
        };
      });
    },
    [showToast]
  );

  const handleUpdateGoals = useCallback((goals: ReadingGoals) => {
    setStats((prev) => ({
      ...prev,
      goals,
    }));
  }, []);

  const handleReorderChapters = useCallback(
    (seriesId: string, fromIndex: number, toIndex: number) => {
      const target = orderedSeriesList.find((s) => s.id === seriesId);
      if (!target) return;
      const reordered = [...target.chapters];
      const [moved] = reordered.splice(fromIndex, 1);
      if (!moved) return;
      reordered.splice(toIndex, 0, moved);
      const nextOrder = reordered.map((c) => c.id);

      setSeriesMetaMap((prev) => ({
        ...prev,
        [seriesId]: {
          ...(prev[seriesId] ?? {
            seriesId,
            status: ReadingStatus.PlanToRead,
            tags: [],
            notes: '',
            updatedAt: Date.now(),
          }),
          chapterOrder: nextOrder,
          updatedAt: Date.now(),
        },
      }));

      if (target.isLocal) {
        const updatedSeries = { ...target, chapters: reordered };
        setSeriesList((prev) => prev.map((s) => (s.id === seriesId ? updatedSeries : s)));
        void persistLocalSeries(updatedSeries);
      }
      showToast('Chapters reordered');
    },
    [orderedSeriesList, showToast]
  );

  const handleAddBookmark = useCallback(
    (
      pageIndex: number,
      pageRatio: number,
      label: string,
      thumbnailUrl?: string,
      excerpt?: string,
      isNovel?: boolean
    ) => {
      const series = seriesListRef.current.find((s) => s.id === readerTarget.seriesId);
      const chapter = series?.chapters.find((c) => c.id === readerTarget.chapterId);
      if (!series || !chapter) return;

      const bookmarkId = `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const isBlobThumb = Boolean(thumbnailUrl?.startsWith('blob:'));
      const bm: Bookmark = {
        id: bookmarkId,
        seriesId: series.id,
        seriesTitle: series.title,
        chapterId: chapter.id,
        chapterName: chapter.name,
        pageIndex,
        pageRatio,
        label,
        thumbnailUrl: isBlobThumb ? undefined : thumbnailUrl,
        excerpt,
        isNovel,
        createdAt: Date.now(),
      };
      setBookmarks((prev) => [bm, ...prev]);

      // Convert ephemeral blob: page URL into a small persistent thumbnail data URL
      if (isBlobThumb && thumbnailUrl) {
        const img = new Image();
        img.onload = () => {
          try {
            const maxW = 120;
            const scale = img.naturalWidth > 0 ? Math.min(1, maxW / img.naturalWidth) : 1;
            const w = Math.max(1, Math.round(img.naturalWidth * scale));
            const h = Math.max(1, Math.round(img.naturalHeight * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(img, 0, 0, w, h);
            let dataUrl = canvas.toDataURL('image/webp', 0.72);
            if (!dataUrl.startsWith('data:image/webp')) {
              dataUrl = canvas.toDataURL('image/jpeg', 0.75);
            }
            if (dataUrl.startsWith('data:image/')) {
              setBookmarks((prev) =>
                prev.map((item) =>
                  item.id === bookmarkId ? { ...item, thumbnailUrl: dataUrl } : item
                )
              );
            }
          } catch {
            // Skip thumbnail capture if canvas encoding fails
          }
        };
        img.src = thumbnailUrl;
      }

      showToast(
        isNovel
          ? `Bookmarked ¶${pageIndex + 1} (${Math.round(pageRatio * 100)}%)`
          : `Bookmarked page ${pageIndex + 1} (${Math.round(pageRatio * 100)}%)`
      );
    },
    [readerTarget, showToast]
  );

  const handleDeleteBookmark = useCallback(
    (bookmarkId: string) => {
      setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
      showToast('Bookmark removed');
    },
    [showToast]
  );

  const handleJumpBookmark = useCallback(
    (bm: Bookmark) => {
      const series = seriesListRef.current.find((s) => s.id === bm.seriesId);
      const chapter = series?.chapters.find((c) => c.id === bm.chapterId);
      if (!series || !chapter) {
        showToast('That series is not currently on your shelf.');
        return;
      }
      void handleOpenChapter(bm.seriesId, bm.chapterId, bm.pageIndex, bm.pageRatio);
    },
    [handleOpenChapter, showToast]
  );

  const handleAddHighlight = useCallback(
    (blockIndex: number, text: string, note: string, color: HighlightColor) => {
      const series = seriesListRef.current.find((s) => s.id === readerTarget.seriesId);
      const chapter = series?.chapters.find((c) => c.id === readerTarget.chapterId);
      if (!series || !chapter) return;
      const hl: Highlight = {
        id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        seriesId: series.id,
        seriesTitle: series.title,
        chapterId: chapter.id,
        chapterName: chapter.name,
        blockIndex,
        text,
        note,
        color,
        createdAt: Date.now(),
      };
      setHighlights((prev) => [hl, ...prev]);
      showToast('Highlight saved');
    },
    [readerTarget, showToast]
  );

  const handleDeleteHighlight = useCallback(
    (highlightId: string) => {
      setHighlights((prev) => prev.filter((h) => h.id !== highlightId));
      showToast('Highlight removed');
    },
    [showToast]
  );

  const handleJumpHighlight = useCallback(
    (hl: Highlight) => {
      const series = seriesListRef.current.find((s) => s.id === hl.seriesId);
      const chapter = series?.chapters.find((c) => c.id === hl.chapterId);
      if (!series || !chapter) {
        showToast('That book is not currently on your shelf.');
        return;
      }
      void handleOpenChapter(hl.seriesId, hl.chapterId, hl.blockIndex, 0);
    },
    [handleOpenChapter, showToast]
  );

  const handleAddGlossaryEntry = useCallback(
    (term: string, category: string, note: string) => {
      const entry: GlossaryEntry = {
        id: `gl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        seriesId: readerTarget.seriesId,
        term,
        category,
        note,
        createdAt: Date.now(),
      };
      setGlossary((prev) => [entry, ...prev]);
      showToast(`Added "${term}" to glossary`);
    },
    [readerTarget.seriesId, showToast]
  );

  const handleDeleteGlossaryEntry = useCallback(
    (entryId: string) => {
      setGlossary((prev) => prev.filter((g) => g.id !== entryId));
      showToast('Glossary entry removed');
    },
    [showToast]
  );

  const handleSaveSeriesMeta = useCallback(
    (seriesId: string, patch: SeriesEditPatch) => {
      setSeriesMetaMap((prev) => ({
        ...prev,
        [seriesId]: {
          ...(prev[seriesId] ?? {}),
          seriesId,
          status: patch.status,
          tags: patch.tags,
          collections: patch.collections,
          notes: patch.notes,
          favorite: patch.favorite,
          rating: patch.rating,
          titleOverride: patch.titleOverride,
          authorOverride: patch.authorOverride,
          descriptionOverride: patch.descriptionOverride,
          coverUrlOverride: patch.coverUrlOverride,
          updatedAt: Date.now(),
        },
      }));
      showToast('Series details saved');
    },
    [showToast]
  );

  const handleToggleChapterRead = useCallback(
    (seriesId: string, chapterId: string) => {
      setProgressMap((prev) => {
        const existing = prev[seriesId];
        const currentCompleted = existing?.completedChapterIds ?? [];
        const has = currentCompleted.includes(chapterId);
        const completedChapterIds = has
          ? currentCompleted.filter((id) => id !== chapterId)
          : [...currentCompleted, chapterId];
        const next: ProgressMap = {
          ...prev,
          [seriesId]: {
            seriesId,
            chapterId: existing?.chapterId ?? chapterId,
            chapterName: existing?.chapterName ?? '',
            pageIndex: existing?.pageIndex ?? 0,
            pageRatio: existing?.pageRatio ?? 0,
            completedChapterIds,
            updatedAt: existing?.updatedAt ?? Date.now(),
          },
        };
        saveProgressMap(next);
        showToast(has ? 'Marked chapter as unread' : 'Marked chapter as read');
        return next;
      });
    },
    [showToast]
  );

  const handleSetAllChaptersRead = useCallback(
    (seriesId: string, read: boolean) => {
      const target = orderedSeriesList.find((s) => s.id === seriesId);
      if (!target) return;
      setProgressMap((prev) => {
        const existing = prev[seriesId];
        const completedChapterIds = read ? target.chapters.map((c) => c.id) : [];
        const next: ProgressMap = {
          ...prev,
          [seriesId]: {
            seriesId,
            chapterId: existing?.chapterId ?? target.chapters[0]?.id ?? '',
            chapterName: existing?.chapterName ?? target.chapters[0]?.name ?? '',
            pageIndex: existing?.pageIndex ?? 0,
            pageRatio: existing?.pageRatio ?? 0,
            completedChapterIds,
            updatedAt: Date.now(),
          },
        };
        saveProgressMap(next);
        showToast(read ? 'Marked all chapters as read' : 'Marked all chapters as unread');
        return next;
      });
    },
    [orderedSeriesList, showToast]
  );

  const handleRenameChapter = useCallback(
    (seriesId: string, chapterId: string, newName: string) => {
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId] ?? {
          seriesId,
          status: ReadingStatus.PlanToRead,
          tags: [],
          notes: '',
          updatedAt: Date.now(),
        };
        return {
          ...prev,
          [seriesId]: {
            ...existing,
            chapterNameOverrides: {
              ...(existing.chapterNameOverrides ?? {}),
              [chapterId]: newName,
            },
            updatedAt: Date.now(),
          },
        };
      });
      showToast('Chapter renamed');
    },
    [showToast]
  );

  const handleDeleteChapter = useCallback(
    (seriesId: string, chapterId: string) => {
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId] ?? {
          seriesId,
          status: ReadingStatus.PlanToRead,
          tags: [],
          notes: '',
          updatedAt: Date.now(),
        };
        const hidden = Array.from(new Set([...(existing.hiddenChapterIds ?? []), chapterId]));
        return {
          ...prev,
          [seriesId]: {
            ...existing,
            hiddenChapterIds: hidden,
            updatedAt: Date.now(),
          },
        };
      });
      setProgressMap((prev) => {
        const existing = prev[seriesId];
        if (!existing) return prev;
        const completedChapterIds = existing.completedChapterIds.filter((id) => id !== chapterId);
        const next: ProgressMap = {
          ...prev,
          [seriesId]: {
            ...existing,
            completedChapterIds,
          },
        };
        saveProgressMap(next);
        return next;
      });
      showToast('Chapter removed from series');
    },
    [showToast]
  );

  const handleReplaceCover = useCallback(
    async (seriesId: string, file: File) => {
      const oldUrl = customCoverUrlsRef.current.get(seriesId);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      const nextUrl = URL.createObjectURL(file);
      customCoverUrlsRef.current.set(seriesId, nextUrl);
      setSeriesList((prev) =>
        prev.map((s) => (s.id === seriesId ? { ...s, coverUrl: nextUrl } : s))
      );
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId];
        if (!existing?.coverUrlOverride) return prev;
        return {
          ...prev,
          [seriesId]: { ...existing, coverUrlOverride: undefined, updatedAt: Date.now() },
        };
      });
      await persistCustomCover(seriesId, file);
      showToast('Cover updated');
    },
    [showToast]
  );

  const handleApplyCoverUrl = useCallback(
    (seriesId: string, coverUrl: string) => {
      const clean = coverUrl.trim();
      if (!clean) return;
      setSeriesMetaMap((prev) => {
        const existing = prev[seriesId] ?? {
          seriesId,
          status: ReadingStatus.PlanToRead,
          tags: [],
          notes: '',
          favorite: false,
          updatedAt: Date.now(),
        };
        return {
          ...prev,
          [seriesId]: {
            ...existing,
            coverUrlOverride: clean,
            updatedAt: Date.now(),
          },
        };
      });
      showToast('Cover updated from AniList');
    },
    [showToast]
  );

  const processImportedFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      try {
        setIsImporting(true);
        const result = await parseFilesToResult(list);
        const { series, objectUrls } = result;
        const comicInfo: ParsedComicInfo | undefined =
          'comicInfo' in result ? (result.comicInfo as ParsedComicInfo | undefined) : undefined;
        localObjectUrlsRef.current.set(series.id, objectUrls);
        seriesListRef.current = [series, ...seriesListRef.current];
        setSeriesList((prev) => [series, ...prev]);

        // Auto-seed tags & reading direction from ComicInfo.xml when found
        if (comicInfo) {
          if (comicInfo.tags.length > 0) {
            setSeriesMetaMap((prev) => ({
              ...prev,
              [series.id]: {
                seriesId: series.id,
                status: ReadingStatus.PlanToRead,
                tags: comicInfo.tags,
                notes: '',
                favorite: false,
                updatedAt: Date.now(),
              },
            }));
          }
          if (comicInfo.defaultDirection) {
            setSettings((prev) => ({ ...prev, readingDirection: comicInfo.defaultDirection! }));
          }
        }

        // Save to IndexedDB so imported files persist across refreshes
        void persistLocalSeries(series);

        showToast(
          comicInfo
            ? `Loaded "${series.title}" with ComicInfo.xml metadata`
            : `Loaded "${series.title}" (${series.chapters.length} ${
                series.chapters.length === 1 ? 'chapter' : 'chapters'
              }) — saved offline`
        );
        setReaderTarget((prev) => ({
          seriesId: series.id,
          chapterId: series.chapters[0].id,
          pageIndex: 0,
          pageRatio: 0,
          jumpNonce: prev.jumpNonce + 1,
        }));
        setActiveView(ActiveView.Reader);
      } catch (err) {
        reportCrashCode('KOMA-3005', err);
        showToast(
          withCrashCode(
            'KOMA-3005',
            err instanceof Error ? err.message : 'Could not open those files.'
          )
        );
      } finally {
        setIsImporting(false);
        setImportStatus('');
      }
    },
    [parseFilesToResult, showToast]
  );

  const parseWatchedSeriesGroup = useCallback(
    async (
      items: WatchedFileItem[],
      onBatchProgress?: (completed: number, total: number) => void,
      options?: {
        lazyDesktopComics?: boolean;
        needCoverPeek?: boolean;
        fallbackTitle?: string;
        tracePrefix?: string;
      }
    ) => {
      const lazyDesktopComics = options?.lazyDesktopComics ?? isDesktopApp();
      const needCoverPeek = options?.needCoverPeek ?? true;
      const tracePrefix = options?.tracePrefix;
      const traceStep = async (suffix: string) => {
        if (tracePrefix) {
          await setDesktopBootStep(`${tracePrefix}:${suffix}`);
        }
      };

      const coverItems = items.filter((i) => i.isImage && i.isCoverImage);
      const epubItems = items.filter((i) => /\.epub$/i.test(i.name));
      const textItems = items.filter((i) => /\.(txt|md|markdown)$/i.test(i.name));
      const pdfItems = items.filter((i) => /\.pdf$/i.test(i.name));
      const cbrItems = items.filter((i) => /\.(cbr|rar)$/i.test(i.name));
      const cbzItems = items.filter((i) => /\.(cbz|zip)$/i.test(i.name));
      const chapterImageItems = items.filter((i) => i.isImage && !i.isCoverImage);

      const MAX_AUTO_NOVEL_BYTES = 12 * 1024 * 1024;
      const novelBatches: { items: WatchedFileItem[] }[] = [];
      const comicBatches: {
        items: WatchedFileItem[];
        stampNestedName?: boolean;
        sourceType: 'cbz' | 'cbr' | 'pdf' | 'folder';
      }[] = [];

      // Parse each EPUB individually during watch scan (skip oversized files >12 MB to prevent OOM)
      for (const epubItem of epubItems) {
        if ((epubItem.size || 0) <= MAX_AUTO_NOVEL_BYTES) {
          novelBatches.push({ items: [epubItem] });
        } else {
          reportCrashCode(
            'KOMA-2003',
            `Skipped oversized EPUB during auto-scan (${epubItem.name}: ${epubItem.size} bytes)`
          );
        }
      }
      const looksLikeComicImageFolder =
        chapterImageItems.length > 15 ||
        chapterImageItems.some((img) => img.relativePath.split('/').length >= 3);
      const hasComicArchive =
        pdfItems.length > 0 || cbrItems.length > 0 || cbzItems.length > 0;
      const safeTextItems: WatchedFileItem[] = [];
      for (const t of textItems) {
        if ((t.size || 0) <= MAX_AUTO_NOVEL_BYTES) {
          safeTextItems.push(t);
        } else {
          reportCrashCode(
            'KOMA-2003',
            `Skipped oversized text novel during auto-scan (${t.name}: ${t.size} bytes)`
          );
        }
      }
      if (safeTextItems.length > 0 && !hasComicArchive && !looksLikeComicImageFolder) {
        const safeSiblingImages = chapterImageItems.filter(
          (img) => (img.size || 0) <= 8 * 1024 * 1024
        );
        novelBatches.push({
          items: safeSiblingImages.length > 0 ? [...safeTextItems, ...safeSiblingImages] : safeTextItems,
        });
      }

      for (const item of pdfItems) {
        comicBatches.push({
          items: [item],
          stampNestedName: item.relativePath.split('/').length >= 3,
          sourceType: 'pdf',
        });
      }
      for (const item of cbrItems) {
        comicBatches.push({
          items: [item],
          stampNestedName: item.relativePath.split('/').length >= 3,
          sourceType: 'cbr',
        });
      }
      for (const item of cbzItems) {
        comicBatches.push({
          items: [item],
          stampNestedName: item.relativePath.split('/').length >= 3,
          sourceType: 'cbz',
        });
      }

      const shouldImportImageChapters =
        chapterImageItems.length > 0 &&
        !(textItems.length > 0 && !hasComicArchive && !looksLikeComicImageFolder);

      if (shouldImportImageChapters) {
        const groupedImgs = new Map<string, WatchedFileItem[]>();
        for (const img of chapterImageItems) {
          const gKey = img.chapterGroupKey || `${img.seriesKey}::img`;
          const bucket = groupedImgs.get(gKey) ?? [];
          bucket.push(img);
          groupedImgs.set(gKey, bucket);
        }
        for (const bucket of groupedImgs.values()) {
          bucket.sort((a, b) => naturalCompare(a.relativePath, b.relativePath));
          comicBatches.push({ items: bucket, sourceType: 'folder' });
        }
      }

      const combinedChapters: Series['chapters'] = [];
      const combinedUrls: string[] = [];
      let baseSeries: Series | null = null;
      let comicInfo: ParsedComicInfo | undefined;
      const importedFingerprints: string[] = [];

      const totalSteps =
        novelBatches.length + (lazyDesktopComics ? (comicBatches.length > 0 ? 1 : 0) : comicBatches.length);
      let completedSteps = 0;
      const FILE_LOAD_CHUNK_SIZE = 2;

      // 1. Parse light novels (EPUB / TXT / MD) directly — small & split into chapters internally
      for (let novelIdx = 0; novelIdx < novelBatches.length; novelIdx++) {
        const batch = novelBatches[novelIdx];
        completedSteps += 1;
        onBatchProgress?.(completedSteps, Math.max(1, totalSteps));
        await traceStep(`novel:${novelIdx + 1}/${novelBatches.length}`);
        try {
          const fileObjs: File[] = [];
          for (let i = 0; i < batch.items.length; i += FILE_LOAD_CHUNK_SIZE) {
            const slice = batch.items.slice(i, i + FILE_LOAD_CHUNK_SIZE);
            const loaded = await Promise.all(slice.map((item) => loadWatchedFileAsFile(item)));
            fileObjs.push(...loaded);
            if (i + FILE_LOAD_CHUNK_SIZE < batch.items.length) {
              await new Promise((resolve) => window.setTimeout(resolve, 12));
            }
          }
          await traceStep(`novel-parse:${novelIdx + 1}/${novelBatches.length}`);
          const res = await parseFilesToResult(fileObjs);
          if (!baseSeries) baseSeries = res.series;
          if (!comicInfo && 'comicInfo' in res) {
            comicInfo = (res as { comicInfo?: ParsedComicInfo }).comicInfo;
          }
          combinedChapters.push(...res.series.chapters);
          combinedUrls.push(...res.objectUrls);
          for (const item of batch.items) {
            importedFingerprints.push(buildWatchFingerprint(item));
          }
        } catch {
          // Leave failed/incomplete files unmarked so they retry on next scan
        }
        if (novelIdx + 1 < novelBatches.length) {
          await new Promise((resolve) => window.setTimeout(resolve, 25));
        }
      }
      if (novelBatches.length > 0) {
        await traceStep('novel-done');
      }

      // 2. Desktop watch folders: index comic chapters lazily on disk without unpacking full archives
      if (lazyDesktopComics && comicBatches.length > 0) {
        await traceStep(`lazy-index:${comicBatches.length}`);
        comicBatches.sort((a, b) =>
          naturalCompare(a.items[0]?.chapterName || '', b.items[0]?.chapterName || '')
        );
        for (const batch of comicBatches) {
          const firstItem = batch.items[0];
          const totalBytes = batch.items.reduce((sum, f) => sum + (f.size || 0), 0);
          const mb = totalBytes / (1024 * 1024);
          const sizeLabel =
            mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(totalBytes / 1024))} KB`;
          const subtitle =
            batch.sourceType === 'pdf'
              ? `PDF Document · ${sizeLabel}`
              : batch.sourceType === 'cbr'
              ? `CBR Archive · ${sizeLabel}`
              : batch.sourceType === 'cbz'
              ? `CBZ Archive · ${sizeLabel}`
              : `${batch.items.length} ${batch.items.length === 1 ? 'page' : 'pages'}`;

          const watchRefs: WatchedChapterFileRef[] = batch.items.map((item) => ({
            rootDir: item.rootDir,
            fullPath: item.fullPath,
            relativePath: item.relativePath,
            name: item.name,
            size: item.size,
            mtimeMs: item.mtimeMs,
            seriesKey: item.seriesKey,
            seriesTitle: item.seriesTitle,
            isImage: item.isImage,
            isCoverImage: item.isCoverImage,
            chapterGroupKey: item.chapterGroupKey,
            chapterName: item.chapterName,
          }));

          combinedChapters.push({
            id: nextUniqueId('watch-ch'),
            name: firstItem.chapterName,
            subtitle,
            contentType: 'images',
            pages: [],
            sourceType: batch.sourceType,
            estimatedPages: batch.sourceType === 'folder' ? batch.items.length : undefined,
            watchSource: {
              files: watchRefs,
              stampNestedName: batch.stampNestedName,
            },
          });

          for (const item of batch.items) {
            importedFingerprints.push(buildWatchFingerprint(item));
          }
        }
        completedSteps += 1;
        onBatchProgress?.(completedSteps, Math.max(1, totalSteps));
      } else {
        // Browser FileSystem handles or explicit eager parse: unpack in paced batches
        for (let batchIdx = 0; batchIdx < comicBatches.length; batchIdx++) {
          const batch = comicBatches[batchIdx];
          completedSteps += 1;
          onBatchProgress?.(completedSteps, Math.max(1, totalSteps));
          try {
            const fileObjs: File[] = [];
            for (let i = 0; i < batch.items.length; i += FILE_LOAD_CHUNK_SIZE) {
              const slice = batch.items.slice(i, i + FILE_LOAD_CHUNK_SIZE);
              const loaded = await Promise.all(slice.map((item) => loadWatchedFileAsFile(item)));
              fileObjs.push(...loaded);
              if (i + FILE_LOAD_CHUNK_SIZE < batch.items.length) {
                await new Promise((resolve) => window.setTimeout(resolve, 12));
              }
            }

            const res = await parseFilesToResult(fileObjs);
            if (!baseSeries) baseSeries = res.series;
            if (!comicInfo && 'comicInfo' in res) {
              comicInfo = (res as { comicInfo?: ParsedComicInfo }).comicInfo;
            }
            const parsedChapters =
              batch.stampNestedName && batch.items.length === 1 && res.series.chapters.length === 1
                ? [{ ...res.series.chapters[0], name: batch.items[0].chapterName }]
                : res.series.chapters;
            combinedChapters.push(...parsedChapters);
            combinedUrls.push(...res.objectUrls);
            for (const item of batch.items) {
              importedFingerprints.push(buildWatchFingerprint(item));
            }
          } catch {
            // Leave failed/incomplete files unmarked so they retry on next scan
          }

          if (batchIdx + 1 < comicBatches.length) {
            await new Promise((resolve) => window.setTimeout(resolve, 25));
          }
        }
      }

      combinedChapters.sort((a, b) => naturalCompare(a.name, b.name));

      let coverFile: File | undefined;
      let customCoverUrl: string | undefined;
      const MAX_SAFE_COVER_BYTES = 12 * 1024 * 1024;
      if (coverItems.length > 0) {
        await traceStep('cover-file');
        try {
          if ((coverItems[0].size || 0) <= MAX_SAFE_COVER_BYTES) {
            const rawCover = await loadWatchedFileAsFile(coverItems[0]);
            await traceStep('cover-downscale');
            const thumbBlob = await downscaleCoverBlob(rawCover, 420);
            coverFile = new File([thumbBlob], 'cover.webp', {
              type: thumbBlob.type || rawCover.type || 'image/jpeg',
            });
            customCoverUrl = URL.createObjectURL(coverFile);
          }
          for (const cItem of coverItems) {
            importedFingerprints.push(buildWatchFingerprint(cItem));
          }
        } catch {
          // Ignore unreadable cover file
        }
        await traceStep('cover-done');
      } else if (lazyDesktopComics && needCoverPeek && comicBatches.length > 0) {
        // Peek ONLY via safe native disk CBZ reader or small loose folder image;
        // never launch background WASM/PDF workers during startup watch indexing.
        const firstBatch = comicBatches[0];
        await traceStep(`cover-peek:${firstBatch.sourceType}`);
        try {
          let peekedBlob: Blob | undefined;
          const firstItem = firstBatch.items[0];
          if (firstBatch.sourceType === 'folder') {
            if ((firstItem.size || 0) <= MAX_SAFE_COVER_BYTES) {
              peekedBlob = await loadWatchedFileAsFile(firstItem);
            }
          } else if (firstBatch.sourceType === 'cbz') {
            const nativePeek = await peekDesktopWatchCbz(firstItem.fullPath);
            if (nativePeek?.comicInfoXml && !comicInfo) {
              comicInfo = parseComicInfoXml(nativePeek.comicInfoXml) ?? undefined;
            }
            if (nativePeek?.coverBytes && nativePeek.coverBytes.byteLength > 0) {
              const copy = new Uint8Array(nativePeek.coverBytes.byteLength);
              copy.set(nativePeek.coverBytes);
              const lowerName = (nativePeek.coverName || '').toLowerCase();
              const mime = lowerName.endsWith('.png')
                ? 'image/png'
                : lowerName.endsWith('.webp')
                ? 'image/webp'
                : 'image/jpeg';
              peekedBlob = new Blob([copy], { type: mime });
            }
          }
          if (peekedBlob) {
            await traceStep('cover-downscale');
            const thumbBlob = await downscaleCoverBlob(peekedBlob, 420);
            coverFile = new File([thumbBlob], 'cover.webp', {
              type: thumbBlob.type || peekedBlob.type || 'image/jpeg',
            });
            customCoverUrl = URL.createObjectURL(coverFile);
          }
        } catch {
          // Cover peek is best-effort; fallback below keeps series usable
        }
        await traceStep('cover-done');
      }

      if (!baseSeries && combinedChapters.length > 0) {
        const primaryType = comicBatches[0]?.sourceType;
        const formatLabel =
          primaryType === 'pdf'
            ? 'PDF Document'
            : primaryType === 'cbr'
            ? 'CBR Archive'
            : primaryType === 'cbz'
            ? 'CBZ Archive'
            : 'Local Folder';
        const fallbackTitle =
          comicInfo?.series ||
          comicInfo?.title ||
          options?.fallbackTitle ||
          items[0]?.seriesTitle ||
          'Local Manga';

        let resolvedCoverUrl = customCoverUrl || '';
        if (!resolvedCoverUrl) {
          const initials = fallbackTitle
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase() ?? '')
            .join('') || 'K';
          const safeTitle = fallbackTitle.replace(/[<>&"']/g, '');
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 420"><rect width="300" height="420" fill="#18181B"/><text x="150" y="195" text-anchor="middle" fill="#E11D48" font-family="sans-serif" font-size="64" font-weight="700">${initials}</text><text x="150" y="255" text-anchor="middle" fill="#A1A1AA" font-family="sans-serif" font-size="16">${safeTitle.slice(0, 26)}</text></svg>`;
          resolvedCoverUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        }

        baseSeries = {
          id: nextUniqueId(`watch-${fallbackTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`),
          mediaType: 'comic',
          title: fallbackTitle,
          author: comicInfo?.author || 'Local Library',
          formatLabel,
          coverUrl: resolvedCoverUrl,
          chapters: combinedChapters,
          description:
            comicInfo?.summary ||
            `${combinedChapters.length} ${
              combinedChapters.length === 1 ? 'chapter' : 'chapters'
            } linked from watched folder.`,
          isLocal: true,
          addedAt: Date.now(),
          defaultDirection: comicInfo?.defaultDirection,
          volume: comicInfo?.volume,
        };
      }

      return {
        baseSeries,
        chapters: combinedChapters,
        objectUrls: combinedUrls,
        comicInfo,
        coverFile,
        customCoverUrl,
        importedFingerprints,
      };
    },
    [parseFilesToResult]
  );

  const scanAndAutoImportWatchFolders = useCallback(
    async ({
      silent = true,
      interactive = false,
    }: { silent?: boolean; interactive?: boolean } = {}) => {
      if (watchScanInFlightRef.current) {
        watchRescanPendingRef.current = true;
        return;
      }

      watchScanInFlightRef.current = true;
      setIsScanningWatch(true);
      try {
        const bundle = await scanWatchFolders(interactive);
        setWatchFolders(bundle.folders);

        if (bundle.folders.length === 0) {
          if (!silent) {
            showToast('Add a manga folder first to auto-read new releases');
          }
          return;
        }

        // Circuit-breaker: if the previous launch scan crashed mid-series, skip that series automatically
        const previousBreadcrumb = loadIndexingBreadcrumb();
        if (previousBreadcrumb?.seriesKey) {
          markWatchSeriesSkipped(previousBreadcrumb.seriesKey, previousBreadcrumb.title);
          setIndexingBreadcrumb(null);
          reportCrashCode(
            'KOMA-2001',
            `Previous launch scan interrupted while indexing "${previousBreadcrumb.title}" (${previousBreadcrumb.seriesKey})`
          );
          showToast(
            withCrashCode(
              'KOMA-2001',
              `Skipped "${previousBreadcrumb.title}" after an interrupted launch scan (use Scan Now to retry)`
            )
          );
        }
        const skippedSeriesMap = loadSkippedWatchSeries();

        const importedMap = loadImportedWatchMap();
        const freshFiles = bundle.files.filter((f) => {
          if (f.seriesKey in skippedSeriesMap) return false;
          const fp = buildWatchFingerprint(f);
          if (!(fp in importedMap)) return true;
          // Self-heal: if a matching local series exists in library but this chapter is missing, re-queue it
          if (!f.isCoverImage && !/\.(epub|txt|md|markdown)$/i.test(f.name)) {
            const targetSeries = seriesListRef.current.find(
              (s) =>
                s.watchKey === f.seriesKey ||
                normalizeMatchKey(s.title) === normalizeMatchKey(f.seriesTitle)
            );
            if (targetSeries) {
              const expectedChKey = normalizeMatchKey(f.chapterName);
              const hasChapter = targetSeries.chapters.some(
                (c) => normalizeMatchKey(c.name) === expectedChKey
              );
              if (!hasChapter) return true;
            }
          }
          return false;
        });

        if (freshFiles.length === 0) {
          if (!silent) {
            const needsPerm = bundle.folders.some((f) => f.needsPermission);
            showToast(
              needsPerm
                ? 'Grant folder permission when prompted to scan watched folders'
                : 'Watched folders are up to date'
            );
          }
          return;
        }

        const bySeries = new Map<string, { title: string; items: WatchedFileItem[] }>();
        for (const file of freshFiles) {
          const existingGroup = bySeries.get(file.seriesKey);
          if (existingGroup) {
            existingGroup.items.push(file);
          } else {
            bySeries.set(file.seriesKey, { title: file.seriesTitle, items: [file] });
          }
        }

        setIsImporting(true);
        let newSeriesCount = 0;
        let addedChaptersCount = 0;
        let updatedSeriesCount = 0;
        let lastTitle = '';
        let firstCreatedSeries: Series | null = null;
        let uiDirtyCount = 0;
        let lastUiFlushAt = Date.now();

        const flushSeriesUiBatch = (force = false) => {
          if (uiDirtyCount === 0) return;
          if (!force && uiDirtyCount < 6 && Date.now() - lastUiFlushAt < 450) return;
          setSeriesList([...seriesListRef.current]);
          uiDirtyCount = 0;
          lastUiFlushAt = Date.now();
        };

        try {
          for (const [seriesKey, group] of bySeries.entries()) {
            try {
              setIndexingBreadcrumb({
                seriesKey,
                title: group.title,
                startedAt: Date.now(),
              });
              await setDesktopBootStep(`indexing:${group.title}`);

              const normalizedGroupTitle = normalizeMatchKey(group.title);
              const preExistingSeries = seriesListRef.current.find(
                (s) =>
                  s.watchKey === seriesKey || normalizeMatchKey(s.title) === normalizedGroupTitle
              );
              const hasCoverAlready = Boolean(
                preExistingSeries?.coverUrl &&
                  !preExistingSeries.coverUrl.startsWith('data:image/svg+xml')
              );

              setImportStatus(`Indexing ${group.title}…`);
              const parsed = await parseWatchedSeriesGroup(
                group.items,
                (done, total) => {
                  setImportStatus(
                    total > 1
                      ? `Indexing ${group.title} (${done}/${total})…`
                      : `Indexing ${group.title}…`
                  );
                },
                {
                  lazyDesktopComics: isDesktopApp(),
                  needCoverPeek: !hasCoverAlready,
                  fallbackTitle: group.title,
                  tracePrefix: `indexing:${group.title}`,
                }
              );

              const resolvedCandidateTitle =
                parsed.comicInfo?.series ||
                parsed.comicInfo?.title ||
                group.title ||
                parsed.baseSeries?.title ||
                '';
              const normalizedResolvedTitle = normalizeMatchKey(resolvedCandidateTitle);
              const existingSeries =
                preExistingSeries ??
                seriesListRef.current.find((s) => {
                  if (s.watchKey === seriesKey) return true;
                  const tKey = normalizeMatchKey(s.title);
                  return (
                    tKey === normalizedGroupTitle ||
                    (normalizedResolvedTitle.length > 0 && tKey === normalizedResolvedTitle)
                  );
                });

              if (existingSeries) {
                const existingNames = new Set(
                  existingSeries.chapters.map((c) => normalizeMatchKey(c.name))
                );
                const uniqueNewChapters = parsed.chapters.filter(
                  (ch) => !existingNames.has(normalizeMatchKey(ch.name))
                );

                if (parsed.coverFile && parsed.customCoverUrl) {
                  const oldCustom = customCoverUrlsRef.current.get(existingSeries.id);
                  if (oldCustom) URL.revokeObjectURL(oldCustom);
                  customCoverUrlsRef.current.set(existingSeries.id, parsed.customCoverUrl);
                  await setDesktopBootStep(`indexing:${group.title}:persist-cover`);
                  await persistCustomCover(existingSeries.id, parsed.coverFile);
                }

                if (uniqueNewChapters.length > 0 || parsed.customCoverUrl) {
                  const prevUrls = localObjectUrlsRef.current.get(existingSeries.id) ?? [];
                  localObjectUrlsRef.current.set(existingSeries.id, [
                    ...prevUrls,
                    ...parsed.objectUrls,
                  ]);
                  const nextSeries: Series = {
                    ...existingSeries,
                    watchKey: existingSeries.watchKey || seriesKey,
                    defaultDirection:
                      existingSeries.defaultDirection || parsed.comicInfo?.defaultDirection,
                    coverUrl: parsed.customCoverUrl || existingSeries.coverUrl,
                    chapters:
                      uniqueNewChapters.length > 0
                        ? [...existingSeries.chapters, ...uniqueNewChapters].sort((a, b) =>
                            naturalCompare(a.name, b.name)
                          )
                        : existingSeries.chapters,
                  };
                  seriesListRef.current = seriesListRef.current.map((s) =>
                    s.id === existingSeries.id ? nextSeries : s
                  );
                  uiDirtyCount += 1;
                  if (nextSeries.isLocal && !legacySeriesIdsRef.current.has(nextSeries.id)) {
                    await setDesktopBootStep(`indexing:${group.title}:persist-series`);
                    await persistLocalSeries(nextSeries);
                  }
                  if (uniqueNewChapters.length > 0) {
                    setSeriesMetaMap((prev) => {
                      const meta = prev[existingSeries.id];
                      if (!meta?.chapterOrder || meta.chapterOrder.length === 0) return prev;
                      return {
                        ...prev,
                        [existingSeries.id]: {
                          ...meta,
                          chapterOrder: [
                            ...meta.chapterOrder,
                            ...uniqueNewChapters.map((c) => c.id),
                          ],
                          updatedAt: Date.now(),
                        },
                      };
                    });
                    addedChaptersCount += uniqueNewChapters.length;
                    updatedSeriesCount += 1;
                    lastTitle = existingSeries.title;
                  }
                } else {
                  for (const u of parsed.objectUrls) URL.revokeObjectURL(u);
                }
              } else {
                if (!parsed.baseSeries || parsed.chapters.length === 0) {
                  if (parsed.customCoverUrl) URL.revokeObjectURL(parsed.customCoverUrl);
                  for (const u of parsed.objectUrls) URL.revokeObjectURL(u);
                  setIndexingBreadcrumb(null);
                  continue;
                }

                const resolvedTitle =
                  parsed.comicInfo?.series ||
                  parsed.comicInfo?.title ||
                  group.title ||
                  parsed.baseSeries.title;
                const newSeries: Series = {
                  ...parsed.baseSeries,
                  title: resolvedTitle,
                  watchKey: seriesKey,
                  coverUrl: parsed.customCoverUrl || parsed.baseSeries.coverUrl,
                  chapters: parsed.chapters,
                  isLocal: true,
                  addedAt: Date.now(),
                };

                if (parsed.coverFile && parsed.customCoverUrl) {
                  customCoverUrlsRef.current.set(newSeries.id, parsed.customCoverUrl);
                  await setDesktopBootStep(`indexing:${group.title}:persist-cover`);
                  await persistCustomCover(newSeries.id, parsed.coverFile);
                }

                localObjectUrlsRef.current.set(newSeries.id, parsed.objectUrls);
                seriesListRef.current = [newSeries, ...seriesListRef.current];
                uiDirtyCount += 1;
                await setDesktopBootStep(`indexing:${group.title}:persist-series`);
                await persistLocalSeries(newSeries);

                if (parsed.comicInfo?.tags && parsed.comicInfo.tags.length > 0) {
                  const tags = parsed.comicInfo.tags;
                  setSeriesMetaMap((prev) => ({
                    ...prev,
                    [newSeries.id]: {
                      seriesId: newSeries.id,
                      status: ReadingStatus.PlanToRead,
                      tags,
                      notes: '',
                      favorite: false,
                      updatedAt: Date.now(),
                    },
                  }));
                }

                if (!firstCreatedSeries) firstCreatedSeries = newSeries;
                newSeriesCount += 1;
                addedChaptersCount += newSeries.chapters.length;
                lastTitle = newSeries.title;
              }

              if (parsed.importedFingerprints.length > 0) {
                markWatchFilesImported(parsed.importedFingerprints);
              }
              setIndexingBreadcrumb(null);
              await setDesktopBootStep(`indexing:${group.title}:done`);
              flushSeriesUiBatch(false);

              // Yield between series so Chromium UI, image decoder & GC stay responsive
              await new Promise((resolve) => window.setTimeout(resolve, 35));
            } catch (err) {
              setIndexingBreadcrumb(null);
              reportCrashCode(
                'KOMA-2003',
                `Series "${group.title}" (${seriesKey}): ${err instanceof Error ? err.message : err}`
              );
              // Skip unreadable sub-group without halting remaining series
            }
          }
        } finally {
          setIndexingBreadcrumb(null);
          void setDesktopBootStep(null);
          flushSeriesUiBatch(true);
          if (firstCreatedSeries) {
            const targetFallback = firstCreatedSeries;
            setReaderTarget((prev) =>
              prev.seriesId || targetFallback.chapters.length === 0
                ? prev
                : {
                    seriesId: targetFallback.id,
                    chapterId: targetFallback.chapters[0].id,
                    pageIndex: 0,
                    pageRatio: 0,
                    jumpNonce: prev.jumpNonce,
                  }
            );
          }
        }

        if (newSeriesCount === 1 && updatedSeriesCount === 0) {
          showToast(
            `Auto-imported "${lastTitle}" (${addedChaptersCount} ${
              addedChaptersCount === 1 ? 'chapter' : 'chapters'
            })`
          );
        } else if (newSeriesCount === 0 && updatedSeriesCount === 1) {
          showToast(
            `Auto-added ${addedChaptersCount} ${
              addedChaptersCount === 1 ? 'chapter' : 'chapters'
            } to "${lastTitle}"`
          );
        } else if (addedChaptersCount > 0) {
          const totalSeriesAffected = newSeriesCount + updatedSeriesCount;
          showToast(
            `Auto-imported ${addedChaptersCount} ${
              addedChaptersCount === 1 ? 'chapter' : 'chapters'
            } across ${totalSeriesAffected} series`
          );
        } else if (!silent) {
          showToast('Watched folders scanned — no new readable chapters found');
        }
      } catch (err) {
        reportCrashCode('KOMA-2002', err);
        if (!silent) {
          showToast(
            withCrashCode(
              'KOMA-2002',
              err instanceof Error ? err.message : 'Unable to scan watched folders'
            )
          );
        }
      } finally {
        setIsImporting(false);
        setImportStatus('');
        setIsScanningWatch(false);
        watchScanInFlightRef.current = false;
        if (watchRescanPendingRef.current) {
          watchRescanPendingRef.current = false;
          window.setTimeout(() => {
            void scanAndAutoImportWatchFolders({ silent: true, interactive: false });
          }, 300);
        }
      }
    },
    [parseWatchedSeriesGroup, showToast]
  );

  const handleAddWatchFolder = useCallback(async () => {
    if (!supportsWatchFolders()) {
      folderInputRef.current?.click();
      return;
    }
    try {
      const res = await addWatchFolder();
      setWatchFolders(res.folders);
      if (!res.canceled && res.added) {
        showToast(`Watching "${res.added.name}" for new manga`);
        await scanAndAutoImportWatchFolders({ silent: false, interactive: true });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add watched folder');
    }
  }, [scanAndAutoImportWatchFolders, showToast]);

  const handleRemoveWatchFolder = useCallback(
    async (folderId: string) => {
      const remaining = await removeWatchFolder(folderId);
      setWatchFolders(remaining);
      showToast('Removed watched folder');
    },
    [showToast]
  );

  const handleScanWatchNow = useCallback(
    async (forceRootId?: string) => {
      if (!loadIndexingBreadcrumb()) {
        clearSkippedWatchSeries(forceRootId);
      }
      if (forceRootId) {
        clearWatchFingerprintsForRoot(forceRootId);
      }
      await scanAndAutoImportWatchFolders({ silent: false, interactive: true });
    },
    [scanAndAutoImportWatchFolders]
  );

  // Hydrate watched folder list & run initial startup auto-scan gently after library paints
  useEffect(() => {
    if (!isLocalHydrated) return;
    let active = true;
    let startupScanTimer: number | null = null;

    void Promise.all([listWatchFolders(), getDesktopSafeMode()]).then(([folders, safeMode]) => {
      if (!active) return;
      setWatchFolders(folders);
      if (safeMode) {
        showToast('Safe Mode active — automatic launch scan paused (use Scan Now to run manually)');
        return;
      }
      if (folders.length > 0) {
        startupScanTimer = window.setTimeout(() => {
          if (active) {
            void scanAndAutoImportWatchFolders({ silent: true, interactive: false });
          }
        }, 1200);
      }
    });

    const unsubscribe = subscribeWatchFolderChanged(() => {
      void scanAndAutoImportWatchFolders({ silent: true, interactive: false });
    });

    return () => {
      active = false;
      if (startupScanTimer !== null) {
        window.clearTimeout(startupScanTimer);
      }
      unsubscribe();
    };
  }, [isLocalHydrated, scanAndAutoImportWatchFolders, showToast]);

  const handleAppendChapters = useCallback(
    async (seriesId: string, files: FileList) => {
      if (files.length === 0) return;
      const initialSeries = seriesListRef.current.find((s) => s.id === seriesId);
      if (!initialSeries) return;
      try {
        setIsImporting(true);
        const result = await parseFilesToResult(files);
        const targetSeries = seriesListRef.current.find((s) => s.id === seriesId);
        if (!targetSeries) {
          result.objectUrls.forEach((u) => URL.revokeObjectURL(u));
          return;
        }
        const prevUrls = localObjectUrlsRef.current.get(seriesId) ?? [];
        localObjectUrlsRef.current.set(seriesId, [...prevUrls, ...result.objectUrls]);

        const addedChapters = result.series.chapters;
        const mergeAppended = (list: Series[]) =>
          list.map((s) =>
            s.id === seriesId ? { ...s, chapters: [...s.chapters, ...addedChapters] } : s
          );
        const updatedList = mergeAppended(seriesListRef.current);
        seriesListRef.current = updatedList;
        setSeriesList(mergeAppended);

        const nextSeries = updatedList.find((s) => s.id === seriesId);
        if (nextSeries?.isLocal) {
          void persistLocalSeries(nextSeries);
        }

        // Keep any custom chapter ordering in sync so new chapters appear at the end
        setSeriesMetaMap((prev) => {
          const existing = prev[seriesId];
          if (!existing?.chapterOrder || existing.chapterOrder.length === 0) return prev;
          const addedIds = addedChapters.map((c) => c.id);
          return {
            ...prev,
            [seriesId]: {
              ...existing,
              chapterOrder: [...existing.chapterOrder, ...addedIds],
              updatedAt: Date.now(),
            },
          };
        });

        const title = seriesMetaMap[seriesId]?.titleOverride ?? targetSeries.title;
        showToast(
          `Added ${addedChapters.length} ${
            addedChapters.length === 1 ? 'chapter' : 'chapters'
          } to ${title}`
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not append those chapters.');
      } finally {
        setIsImporting(false);
        setImportStatus('');
      }
    },
    [parseFilesToResult, seriesMetaMap, showToast]
  );

  const handleDeleteSeries = useCallback(
    (seriesId: string) => {
      const currentList = seriesListRef.current;
      const target = currentList.find((s) => s.id === seriesId);
      const remaining = currentList.filter((s) => s.id !== seriesId);

      const urls = localObjectUrlsRef.current.get(seriesId);
      if (urls) {
        urls.forEach((u) => URL.revokeObjectURL(u));
        localObjectUrlsRef.current.delete(seriesId);
      }
      loadedWatchChaptersRef.current = loadedWatchChaptersRef.current.filter((entry) => {
        if (entry.seriesId === seriesId) {
          entry.urls.forEach((u) => URL.revokeObjectURL(u));
          return false;
        }
        return true;
      });
      const coverUrl = customCoverUrlsRef.current.get(seriesId);
      if (coverUrl) {
        URL.revokeObjectURL(coverUrl);
        customCoverUrlsRef.current.delete(seriesId);
      }

      seriesListRef.current = remaining;
      setSeriesList((prev) => prev.filter((s) => s.id !== seriesId));
      void removePersistedLocalSeries(seriesId);

      setProgressMap((prev) => {
        if (!(seriesId in prev)) return prev;
        const next = { ...prev };
        delete next[seriesId];
        saveProgressMap(next);
        return next;
      });
      setSeriesMetaMap((prev) => {
        if (!(seriesId in prev)) return prev;
        const next = { ...prev };
        delete next[seriesId];
        return next;
      });
      setBookmarks((prev) => prev.filter((b) => b.seriesId !== seriesId));
      setHighlights((prev) => prev.filter((h) => h.seriesId !== seriesId));
      setGlossary((prev) => prev.filter((g) => g.seriesId !== seriesId));

      if (overviewSeriesId === seriesId) setOverviewSeriesId(null);
      if (editingSeriesId === seriesId) setEditingSeriesId(null);
      if (trackingSeriesId === seriesId) setTrackingSeriesId(null);

      if (readerTarget.seriesId === seriesId) {
        const nextReadable = remaining.find((s) => s.chapters.length > 0);
        setReaderTarget((prev) => ({
          seriesId: nextReadable?.id ?? '',
          chapterId: nextReadable?.chapters[0]?.id ?? '',
          pageIndex: 0,
          pageRatio: 0,
          jumpNonce: prev.jumpNonce + 1,
        }));
        if (activeView === ActiveView.Reader) {
          setActiveView(ActiveView.Library);
        }
      }

      showToast(target ? `Deleted "${target.title}"` : 'Series deleted');
    },
    [
      activeView,
      editingSeriesId,
      overviewSeriesId,
      readerTarget.seriesId,
      showToast,
      trackingSeriesId,
    ]
  );

  const handleExportBackup = useCallback(() => {
    downloadBackupJson({
      version: 2,
      exportedAt: new Date().toISOString(),
      progressMap,
      bookmarks,
      highlights,
      glossary,
      seriesMeta: seriesMetaMap,
      settings,
      stats,
      keybinds,
    });
    showToast('Backup JSON downloaded');
  }, [progressMap, bookmarks, highlights, glossary, seriesMetaMap, settings, stats, keybinds, showToast]);

  const handleImportBackup = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const backup = parseBackupJson(text);
        setProgressMap(backup.progressMap);
        saveProgressMap(backup.progressMap);
        setBookmarks(backup.bookmarks);
        setHighlights(backup.highlights);
        setGlossary(backup.glossary);
        setSeriesMetaMap(backup.seriesMeta);
        setSettings(backup.settings);
        if (backup.stats) setStats(backup.stats);
        if (backup.keybinds) setKeybinds(backup.keybinds);
        showToast('Backup restored successfully');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not parse backup file.');
      }
    },
    [showToast]
  );

  const handleUpdateKeybind = useCallback(
    (action: KeybindAction, key: string) => {
      setKeybinds((prev) => ({ ...prev, [action]: key }));
      showToast('Shortcut updated');
    },
    [showToast]
  );

  const handleOpenLibrarySeriesByExternalId = useCallback(
    (externalId: number) => {
      const match = Object.values(seriesMetaMap).find(
        (m) => m.tracker?.externalId === externalId
      );
      if (match) {
        setActiveView(ActiveView.Library);
        setOverviewSeriesId(match.seriesId);
      }
    },
    [seriesMetaMap]
  );

  const handleAddBrowseSeries = useCallback(
    (item: AniListBrowseItem) => {
      const existing = Object.values(seriesMetaMap).find(
        (m) => m.tracker?.externalId === item.id
      );
      if (existing) {
        setActiveView(ActiveView.Library);
        setOverviewSeriesId(existing.seriesId);
        showToast(`"${item.title}" is already in your Library`);
        return;
      }

      const seriesId = `anilist-${item.id}`;
      const isNovel = item.format === 'NOVEL';
      const formatLabel =
        item.countryOfOrigin === 'KR' && item.format === 'MANGA'
          ? 'Manhwa'
          : formatAniListFormat(item.format);

      const newSeries: Series = {
        id: seriesId,
        mediaType: isNovel ? 'novel' : 'comic',
        title: item.title,
        author: item.author || 'Unknown Author',
        formatLabel,
        coverUrl: item.coverUrl || '',
        description: item.description || '',
        chapters: [],
        isLocal: true,
        addedAt: Date.now(),
      };

      setSeriesList((prev) =>
        prev.some((s) => s.id === seriesId) ? prev : [newSeries, ...prev]
      );
      void persistLocalSeries(newSeries);

      setSeriesMetaMap((prev) => ({
        ...prev,
        [seriesId]: {
          seriesId,
          status: ReadingStatus.PlanToRead,
          tags: item.genres.slice(0, 5),
          notes: '',
          favorite: false,
          upNext: false,
          tracker: {
            provider: 'anilist',
            externalId: item.id,
            title: item.title,
            format: item.format,
            status: item.status,
            siteUrl: item.siteUrl,
            knownChapters: item.chapters,
            knownVolumes: item.volumes,
            latestChapters: item.chapters,
            latestVolumes: item.volumes,
            hasUpdate: false,
            lastCheckedAt: Date.now(),
          },
          updatedAt: Date.now(),
        },
      }));

      showToast(`Added "${item.title}" to your Library`);
    },
    [seriesMetaMap, showToast]
  );

  const handleImportAniListUserEntries = useCallback(
    (entries: AniListUserListEntry[]): number => {
      if (entries.length === 0) return 0;
      const mapStatus = (st: AniListUserListEntry['listStatus']): ReadingStatus => {
        switch (st) {
          case 'CURRENT':
          case 'REPEATING':
            return ReadingStatus.Reading;
          case 'COMPLETED':
            return ReadingStatus.Completed;
          case 'PAUSED':
          case 'DROPPED':
            return ReadingStatus.OnHold;
          default:
            return ReadingStatus.PlanToRead;
        }
      };

      const existingIds = new Set(
        Object.values(seriesMetaMap)
          .map((m) => m.tracker?.externalId)
          .filter((n): n is number => typeof n === 'number')
      );

      const newSeriesBatch: Series[] = [];
      const newMetaPatch: SeriesMetaMap = {};

      for (const entry of entries) {
        const item = entry.media;
        if (existingIds.has(item.id)) continue;
        existingIds.add(item.id);

        const seriesId = `anilist-${item.id}`;
        const isNovel = item.format === 'NOVEL';
        const formatLabel =
          item.countryOfOrigin === 'KR' && item.format === 'MANGA'
            ? 'Manhwa'
            : entry.media.countryOfOrigin === 'CN' && item.format === 'MANGA'
              ? 'Manhua'
              : formatAniListFormat(item.format);

        const newSeries: Series = {
          id: seriesId,
          mediaType: isNovel ? 'novel' : 'comic',
          title: item.title,
          author: item.author || 'Unknown Author',
          formatLabel,
          coverUrl: item.coverUrl || '',
          description: item.description || '',
          chapters: [],
          isLocal: true,
          addedAt: Date.now(),
        };
        newSeriesBatch.push(newSeries);
        void persistLocalSeries(newSeries);

        const noteParts: string[] = [];
        if (entry.progress > 0) noteParts.push(`AniList progress: Ch. ${entry.progress}`);
        if (entry.notes) noteParts.push(entry.notes);

        newMetaPatch[seriesId] = {
          seriesId,
          status: mapStatus(entry.listStatus),
          tags: item.genres.slice(0, 5),
          notes: noteParts.join(' · '),
          favorite: entry.score >= 5,
          rating: entry.score > 0 ? Math.min(5, Math.max(1, entry.score)) : undefined,
          tracker: {
            provider: 'anilist',
            externalId: item.id,
            title: item.title,
            format: item.format,
            status: item.status,
            siteUrl: item.siteUrl,
            knownChapters: item.chapters,
            knownVolumes: item.volumes,
            latestChapters: item.chapters,
            latestVolumes: item.volumes,
            hasUpdate: false,
            lastCheckedAt: Date.now(),
          },
          updatedAt: Date.now(),
        };
      }

      if (newSeriesBatch.length > 0) {
        setSeriesList((prev) => {
          const seen = new Set(prev.map((s) => s.id));
          return [...newSeriesBatch.filter((s) => !seen.has(s.id)), ...prev];
        });
        setSeriesMetaMap((prev) => ({ ...prev, ...newMetaPatch }));
      }

      showToast(
        newSeriesBatch.length > 0
          ? `Imported ${newSeriesBatch.length} ${newSeriesBatch.length === 1 ? 'series' : 'series'} from AniList`
          : 'All selected series are already in your Library'
      );
      return newSeriesBatch.length;
    },
    [seriesMetaMap, showToast]
  );

  const activeSeries =
    orderedSeriesList.find((s) => s.id === readerTarget.seriesId) ?? orderedSeriesList[0];
  const activeChapter =
    activeSeries?.chapters.find((c) => c.id === readerTarget.chapterId) ??
    activeSeries?.chapters[0];
  const isActiveChapterAwaitingHydration = Boolean(
    (activeChapter?.watchSource || activeChapter?.hasPersistedMedia) &&
      activeChapter.pages.length === 0 &&
      !(activeChapter.blocks && activeChapter.blocks.length > 0)
  );

  // If the user switches directly to the Reader tab (or restarts into it) on a lazy disk chapter,
  // hydrate only that active chapter on demand before mounting ReaderView.
  useEffect(() => {
    if (
      activeView === ActiveView.Reader &&
      activeSeries &&
      activeChapter &&
      isActiveChapterAwaitingHydration
    ) {
      void hydrateWatchedChapter(activeSeries.id, activeChapter.id);
    }
  }, [
    activeView,
    activeSeries,
    activeChapter,
    isActiveChapterAwaitingHydration,
    hydrateWatchedChapter,
  ]);

  const activeProgress = activeSeries ? progressMap[activeSeries.id] : undefined;
  const editingSeries = editingSeriesId
    ? orderedSeriesList.find((s) => s.id === editingSeriesId) ?? null
    : null;
  const trackingSeries = trackingSeriesId
    ? orderedSeriesList.find((s) => s.id === trackingSeriesId) ?? null
    : null;

  return (
    <div className="h-screen flex flex-col bg-[#0C0C0E] text-[#F4F4F5] overflow-hidden">
      {/* Hidden native pickers for archives, PDFs, EPUBs, TXT/MD, and image folders */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".cbz,.zip,.cbr,.rar,.pdf,.epub,.txt,.md,.markdown,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) processImportedFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          if (e.target.files) processImportedFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {!isZenMode && (
        <TopBar
          activeView={activeView}
          onNavigate={setActiveView}
          onOpenImport={() => fileInputRef.current?.click()}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onOpenSettings={() => setShowSettings(true)}
          hasActiveSeries={Boolean(activeSeries && activeChapter)}
        />
      )}

      {activeView === ActiveView.Library && (
        <LibraryView
          seriesList={orderedSeriesList}
          progressMap={progressMap}
          bookmarks={bookmarks}
          seriesMetaMap={seriesMetaMap}
          readingHistory={stats.recentSessions}
          readingGoals={stats.goals ?? DEFAULT_READING_GOALS}
          todayReadingMinutes={Math.round(((stats.dailySeconds[getTodayKey()] ?? 0) / 60) * 10) / 10}
          onOpenChapter={handleOpenChapter}
          onOpenOverview={(s) => setOverviewSeriesId(s.id)}
          onOpenStats={() => setActiveView(ActiveView.Stats)}
          onToggleFavorite={handleToggleFavorite}
          onToggleUpNext={handleToggleUpNext}
          onEditSeries={(s) => setEditingSeriesId(s.id)}
          onOpenTracker={(s) => setTrackingSeriesId(s.id)}
          onOpenUserImport={() => setShowAniListUserImport(true)}
          onCheckUpdates={handleCheckAllUpdates}
          isCheckingUpdates={isCheckingUpdates}
          onReorderChapters={handleReorderChapters}
          onAppendChapters={handleAppendChapters}
          onToggleChapterRead={handleToggleChapterRead}
          onSetAllChaptersRead={handleSetAllChaptersRead}
          onRenameChapter={handleRenameChapter}
          onDeleteChapter={handleDeleteChapter}
          onPickFiles={() => fileInputRef.current?.click()}
          onPickFolder={() => folderInputRef.current?.click()}
          onDropFiles={(files) => processImportedFiles(files)}
          onDeleteSeries={handleDeleteSeries}
          onOpenStorageExplorer={() => setShowStorageExplorer(true)}
          watchFolders={watchFolders}
          isScanningWatch={isScanningWatch}
          onAddWatchFolder={() => void handleAddWatchFolder()}
          onScanWatchFolders={() => void handleScanWatchNow()}
          onOpenBrowse={() => setActiveView(ActiveView.Browse)}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          isImporting={isImporting}
          importStatus={importStatus}
          isLoadingLibrary={!isLocalHydrated}
        />
      )}

      {activeView === ActiveView.Browse && (
        <BrowseView
          seriesMetaMap={seriesMetaMap}
          onAddToLibrary={handleAddBrowseSeries}
          onOpenLibrarySeriesByExternalId={handleOpenLibrarySeriesByExternalId}
          onOpenUserImport={() => setShowAniListUserImport(true)}
        />
      )}

      {activeView === ActiveView.Reader &&
        activeSeries &&
        activeChapter &&
        (isActiveChapterAwaitingHydration ? (
          <main className="flex-1 flex flex-col items-center justify-center bg-[#0C0C0E] px-6 text-center select-none">
            <div className="w-8 h-8 rounded-full border-2 border-[#E11D48] border-t-transparent animate-spin mb-4" />
            <p className="text-sm font-medium text-[#F4F4F5]">
              Opening {activeChapter.name}…
            </p>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Reading pages directly from your watched folder
            </p>
            <button
              type="button"
              onClick={() => setActiveView(ActiveView.Library)}
              className="mt-5 px-3.5 py-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs text-[#D4D4D8] cursor-pointer"
            >
              Back to Library
            </button>
          </main>
        ) : activeChapter.contentType === 'novel' ? (
          <NovelReaderView
            key={`${activeSeries.id}-${activeChapter.id}-${readerTarget.jumpNonce}`}
            series={activeSeries}
            chapter={activeChapter}
            bookmarks={bookmarks}
            highlights={highlights}
            glossary={glossary}
            completedChapterIds={activeProgress?.completedChapterIds ?? []}
            settings={settings}
            keybinds={keybinds}
            initialBlockIndex={readerTarget.pageIndex}
            initialBlockRatio={readerTarget.pageRatio}
            isChapterCompleted={Boolean(
              activeProgress?.completedChapterIds?.includes(activeChapter.id)
            )}
            onUpdateSettings={(patch) =>
              setSettings((prev) => ({ ...prev, ...patch }))
            }
            onProgressChange={handleProgressChange}
            onSelectChapter={(chapterId, blockIndex = 0, blockRatio = 0) =>
              handleOpenChapter(activeSeries.id, chapterId, blockIndex, blockRatio)
            }
            onToggleChapterComplete={handleToggleChapterComplete}
            onMarkChapterComplete={handleMarkChapterComplete}
            onAddBookmark={handleAddBookmark}
            onDeleteBookmark={handleDeleteBookmark}
            onJumpBookmark={handleJumpBookmark}
            onAddHighlight={handleAddHighlight}
            onDeleteHighlight={handleDeleteHighlight}
            onJumpHighlight={handleJumpHighlight}
            onAddGlossaryEntry={handleAddGlossaryEntry}
            onDeleteGlossaryEntry={handleDeleteGlossaryEntry}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onZenModeChange={setIsZenMode}
            onBackToLibrary={() => setActiveView(ActiveView.Library)}
          />
        ) : (
          <ReaderView
            key={`${activeSeries.id}-${activeChapter.id}-${readerTarget.jumpNonce}`}
            series={activeSeries}
            chapter={activeChapter}
            bookmarks={bookmarks}
            completedChapterIds={activeProgress?.completedChapterIds ?? []}
            settings={settings}
            keybinds={keybinds}
            initialPageIndex={readerTarget.pageIndex}
            initialPageRatio={readerTarget.pageRatio}
            isChapterCompleted={Boolean(
              activeProgress?.completedChapterIds?.includes(activeChapter.id)
            )}
            onUpdateSettings={(patch) =>
              setSettings((prev) => ({ ...prev, ...patch }))
            }
            onProgressChange={handleProgressChange}
            onSelectChapter={(chapterId, pageIndex = 0, pageRatio = 0) =>
              handleOpenChapter(activeSeries.id, chapterId, pageIndex, pageRatio)
            }
            onToggleChapterComplete={handleToggleChapterComplete}
            onMarkChapterComplete={handleMarkChapterComplete}
            onAddBookmark={handleAddBookmark}
            onDeleteBookmark={handleDeleteBookmark}
            onJumpBookmark={handleJumpBookmark}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onZenModeChange={setIsZenMode}
            onBackToLibrary={() => setActiveView(ActiveView.Library)}
          />
        ))}

      {activeView === ActiveView.Stats && (
        <StatsView
          stats={stats}
          seriesList={orderedSeriesList}
          progressMap={progressMap}
          seriesMetaMap={seriesMetaMap}
          onOpenChapter={handleOpenChapter}
          onUpdateGoals={handleUpdateGoals}
          onResetStats={() => {
            setStats({ ...EMPTY_READING_STATS, goals: stats.goals ?? { ...DEFAULT_READING_GOALS } });
            showToast('Reading stats cleared');
          }}
        />
      )}

      {editingSeries && (
        <SeriesEditModal
          series={editingSeries}
          meta={
            seriesMetaMap[editingSeries.id] ?? {
              seriesId: editingSeries.id,
              status: ReadingStatus.PlanToRead,
              tags: [],
              notes: '',
              favorite: false,
              updatedAt: Date.now(),
            }
          }
          onSave={(patch) => handleSaveSeriesMeta(editingSeries.id, patch)}
          allCollections={allCollections}
          onReplaceCover={handleReplaceCover}
          onAppendChapters={handleAppendChapters}
          onResetProgress={handleResetSeriesProgress}
          onDeleteSeries={handleDeleteSeries}
          onClose={() => setEditingSeriesId(null)}
        />
      )}

      {overviewSeriesId && (() => {
        const overviewSeries = orderedSeriesList.find((s) => s.id === overviewSeriesId);
        if (!overviewSeries) return null;
        return (
          <SeriesOverviewModal
            series={overviewSeries}
            meta={seriesMetaMap[overviewSeries.id]}
            progress={progressMap[overviewSeries.id]}
            bookmarks={bookmarks}
            highlights={highlights}
            onOpenChapter={handleOpenChapter}
            onToggleFavorite={handleToggleFavorite}
            onToggleUpNext={handleToggleUpNext}
            onEditSeries={(s) => setEditingSeriesId(s.id)}
            onOpenTracker={(s) => setTrackingSeriesId(s.id)}
            onAppendChapters={handleAppendChapters}
            onToggleChapterRead={handleToggleChapterRead}
            onSetAllChaptersRead={handleSetAllChaptersRead}
            onRenameChapter={handleRenameChapter}
            onDeleteChapter={handleDeleteChapter}
            onDeleteSeries={handleDeleteSeries}
            onClose={() => setOverviewSeriesId(null)}
          />
        );
      })()}

      {trackingSeries && (
        <AniListTrackerModal
          series={trackingSeries}
          tracker={seriesMetaMap[trackingSeries.id]?.tracker}
          onLinkTracker={handleLinkTracker}
          onUnlinkTracker={handleUnlinkTracker}
          onApplyCover={handleApplyCoverUrl}
          onCheckSingleUpdate={handleCheckSingleUpdate}
          onMarkUpdateSeen={handleMarkUpdateSeen}
          onClose={() => setTrackingSeriesId(null)}
        />
      )}

      {showAniListUserImport && (
        <AniListUserImportModal
          seriesMetaMap={seriesMetaMap}
          onImportEntries={handleImportAniListUserEntries}
          onClose={() => setShowAniListUserImport(false)}
        />
      )}

      {showStorageExplorer && (
        <StorageExplorerModal
          seriesList={orderedSeriesList}
          watchFolders={watchFolders}
          isScanningWatch={isScanningWatch}
          onAddWatchFolder={() => void handleAddWatchFolder()}
          onRemoveWatchFolder={(id) => void handleRemoveWatchFolder(id)}
          onScanWatchFolders={(forceId) => void handleScanWatchNow(forceId)}
          onOpenChapter={(seriesId, chapterId) => handleOpenChapter(seriesId, chapterId, 0, 0)}
          onDeleteSeries={handleDeleteSeries}
          onPickFiles={() => fileInputRef.current?.click()}
          onPickFolder={() => folderInputRef.current?.click()}
          onClose={() => setShowStorageExplorer(false)}
        />
      )}

      {showShortcuts && (
        <ShortcutsModal
          keybinds={keybinds}
          onUpdateKeybind={handleUpdateKeybind}
          onResetKeybinds={() => {
            setKeybinds({ ...DEFAULT_KEYBINDS });
            showToast('Shortcuts reset to defaults');
          }}
          onClose={() => setShowShortcuts(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          goals={stats.goals ?? DEFAULT_READING_GOALS}
          keybinds={keybinds}
          onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
          onResetSettings={() => {
            setSettings({ ...DEFAULT_READER_SETTINGS });
            showToast('Reader settings reset to defaults');
          }}
          onUpdateGoals={handleUpdateGoals}
          onUpdateKeybind={handleUpdateKeybind}
          onResetKeybinds={() => {
            setKeybinds({ ...DEFAULT_KEYBINDS });
            showToast('Shortcuts reset to defaults');
          }}
          desktopUpdateStatus={desktopUpdateStatus}
          watchFolders={watchFolders}
          isScanningWatch={isScanningWatch}
          onAddWatchFolder={() => void handleAddWatchFolder()}
          onRemoveWatchFolder={(id) => void handleRemoveWatchFolder(id)}
          onScanWatchFolders={(forceId) => void handleScanWatchNow(forceId)}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onOpenStorageExplorer={() => setShowStorageExplorer(true)}
          onResetStats={() => {
            setStats({
              ...EMPTY_READING_STATS,
              goals: stats.goals ?? { ...DEFAULT_READING_GOALS },
            });
            showToast('Reading stats cleared');
          }}
          onClearBookmarksAndHighlights={() => {
            setBookmarks([]);
            setHighlights([]);
            showToast('Bookmarks and highlights cleared');
          }}
          onResetAllProgress={() => {
            setProgressMap({});
            saveProgressMap({});
            showToast('All reading progress reset');
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      <OfflineIndicator />

      {desktopUpdateStatus.state === 'downloaded' && !dismissedUpdateBanner && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-lg bg-[#141417] border border-[#E11D48]/50 px-4 py-3 text-xs text-[#F4F4F5] shadow-2xl"
        >
          <div>
            <p className="font-semibold text-white">
              Update {desktopUpdateStatus.version ? `v${desktopUpdateStatus.version}` : ''} ready
            </p>
            <p className="text-[11px] text-[#A1A1AA]">
              Restart Koma to apply the latest update automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void installDesktopUpdate()}
            className="px-3 py-1.5 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white font-semibold cursor-pointer whitespace-nowrap"
          >
            Restart &amp; Update
          </button>
          <button
            type="button"
            onClick={() => setDismissedUpdateBanner(true)}
            className="px-2 py-1 text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            Later
          </button>
        </div>
      )}

      <CrashPopup />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-md bg-[#1C1C21] border border-white/[0.14] text-xs font-medium text-[#F4F4F5] shadow-xl pointer-events-none"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
