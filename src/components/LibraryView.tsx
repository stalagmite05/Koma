import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  Clock,
  Download,
  FilePlus2,
  FolderOpen,
  FolderSync,
  GripVertical,
  HardDrive,
  Heart,
  LayoutGrid,
  Link2,
  List,
  ListChecks,
  ListPlus,
  Pencil,
  RefreshCw,
  Search,
  Shuffle,
  SkipForward,
  Star,
  Target,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import {
  Bookmark,
  LibrarySortMode,
  READING_STATUS_OPTIONS,
  ReadingGoals,
  ReadingSessionEntry,
  ReadingStatus,
  Series,
} from '../types/reader';
import { estimateNovelPages, getSeriesWordAndPageCounts } from '../utils/anilist';
import { ProgressMap, SeriesMetaMap } from '../utils/storage';
import type { WatchFolderEntry } from '../utils/watchFolders';
import {
  ChapterPageSize,
  ChapterPageSizePicker,
  ChapterPaginationFooter,
  ShelfViewMode,
  loadChapterPageSize,
  loadShelfPageSize,
  loadShelfViewMode,
  saveChapterPageSize,
  saveShelfPageSize,
  saveShelfViewMode,
} from './ChapterPaginationControls';

interface LibraryViewProps {
  seriesList: Series[];
  progressMap: ProgressMap;
  bookmarks: Bookmark[];
  seriesMetaMap: SeriesMetaMap;
  readingHistory: ReadingSessionEntry[];
  readingGoals: ReadingGoals;
  todayReadingMinutes: number;
  onOpenChapter: (seriesId: string, chapterId: string, pageIndex?: number, pageRatio?: number) => void;
  onOpenOverview: (series: Series) => void;
  onOpenStats: () => void;
  onToggleFavorite: (seriesId: string) => void;
  onToggleUpNext: (seriesId: string) => void;
  onEditSeries: (series: Series) => void;
  onOpenTracker: (series: Series) => void;
  onOpenUserImport: () => void;
  onCheckUpdates: () => Promise<void>;
  isCheckingUpdates: boolean;
  onReorderChapters: (seriesId: string, fromIndex: number, toIndex: number) => void;
  onAppendChapters: (seriesId: string, files: FileList) => void;
  onToggleChapterRead: (seriesId: string, chapterId: string) => void;
  onSetAllChaptersRead: (seriesId: string, read: boolean) => void;
  onRenameChapter: (seriesId: string, chapterId: string, newName: string) => void;
  onDeleteChapter: (seriesId: string, chapterId: string) => void;
  onPickFiles: () => void;
  onPickFolder: () => void;
  onDropFiles: (files: FileList) => void;
  onDeleteSeries: (seriesId: string) => void;
  onOpenStorageExplorer: () => void;
  watchFolders?: WatchFolderEntry[];
  isScanningWatch?: boolean;
  onAddWatchFolder?: () => void;
  onScanWatchFolders?: () => void;
  onOpenBrowse: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  isImporting: boolean;
  importStatus: string;
  isLoadingLibrary?: boolean;
}

function formatDurationShort(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function formatStorageGb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.00 GB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb < 0.01) return '< 0.01 GB';
  return `${gb.toFixed(2)} GB`;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const STATUS_LABEL: Record<ReadingStatus, string> = {
  [ReadingStatus.Reading]: 'Reading',
  [ReadingStatus.PlanToRead]: 'Plan to Read',
  [ReadingStatus.Completed]: 'Completed',
  [ReadingStatus.OnHold]: 'On Hold',
};

const SORT_OPTIONS: { id: LibrarySortMode; label: string }[] = [
  { id: LibrarySortMode.Recent, label: 'Last Read' },
  { id: LibrarySortMode.Favorites, label: 'Favorites First' },
  { id: LibrarySortMode.Rating, label: 'Highest Rated' },
  { id: LibrarySortMode.Title, label: 'Title A–Z' },
  { id: LibrarySortMode.Progress, label: 'Progress %' },
  { id: LibrarySortMode.Added, label: 'Recently Added' },
];

export function LibraryView({
  seriesList,
  progressMap,
  bookmarks,
  seriesMetaMap,
  readingHistory,
  readingGoals,
  todayReadingMinutes,
  onOpenChapter,
  onOpenOverview,
  onOpenStats,
  onToggleFavorite,
  onToggleUpNext,
  onEditSeries,
  onOpenTracker,
  onOpenUserImport,
  onCheckUpdates,
  isCheckingUpdates,
  onReorderChapters,
  onAppendChapters,
  onToggleChapterRead,
  onSetAllChaptersRead,
  onRenameChapter,
  onDeleteChapter,
  onPickFiles,
  onPickFolder,
  onDropFiles,
  onDeleteSeries,
  onOpenStorageExplorer,
  watchFolders = [],
  isScanningWatch = false,
  onAddWatchFolder,
  onScanWatchFolders,
  onOpenBrowse,
  onExportBackup,
  onImportBackup,
  isImporting,
  importStatus,
  isLoadingLibrary = false,
}: LibraryViewProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [dragTargetSeriesId, setDragTargetSeriesId] = useState<string | null>(null);
  const [isDraggingChapters, setIsDraggingChapters] = useState(false);
  const [mediaFilter, setMediaFilter] = useState<'all' | 'favorites' | 'upNext' | 'comic' | 'novel'>('all');
  const [storageInfo, setStorageInfo] = useState<{ usageBytes: number; quotaBytes: number } | null>(null);
  const [confirmDeleteCardId, setConfirmDeleteCardId] = useState<string | null>(null);
  const [confirmDeleteActive, setConfirmDeleteActive] = useState(false);

  const seriesCount = seriesList.length;

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return;
    let active = true;
    const timer = window.setTimeout(() => {
      navigator.storage
        .estimate()
        .then((est) => {
          if (!active || !est) return;
          setStorageInfo({
            usageBytes: est.usage ?? 0,
            quotaBytes: est.quota ?? 0,
          });
        })
        .catch(() => {
          // Storage estimate unavailable
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [seriesCount]);
  const [statusFilter, setStatusFilter] = useState<'all' | ReadingStatus>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<LibrarySortMode>(LibrarySortMode.Recent);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(seriesList[0]?.id ?? '');
  const [chapterQuery, setChapterQuery] = useState('');
  const [chapterPage, setChapterPage] = useState(1);
  const [chaptersPerPage, setChaptersPerPage] = useState<ChapterPageSize>(() =>
    loadChapterPageSize()
  );
  const [shelfPage, setShelfPage] = useState(1);
  const [shelfPerPage, setShelfPerPage] = useState<ChapterPageSize>(() => loadShelfPageSize());
  const [shelfViewMode, setShelfViewMode] = useState<ShelfViewMode>(() => loadShelfViewMode());
  const [renamingChapterId, setRenamingChapterId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteChapterId, setConfirmDeleteChapterId] = useState<string | null>(null);
  const [dragChapterIdx, setDragChapterIdx] = useState<number | null>(null);
  const [dropChapterIdx, setDropChapterIdx] = useState<number | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const appendInputRef = useRef<HTMLInputElement | null>(null);
  const clickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setChapterPage(1);
    setChaptersPerPage(loadChapterPageSize());
  }, [selectedSeriesId, chapterQuery]);

  useEffect(() => {
    setShelfPage(1);
  }, [mediaFilter, statusFilter, tagFilter, collectionFilter, searchQuery, sortMode]);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  const computeSeriesCompletion = (series: Series): { label: string; pct: number } => {
    const prog = progressMap[series.id];
    if (!prog) return { label: 'Unread', pct: 0 };
    const completed = prog.completedChapterIds?.length ?? 0;
    const total = series.chapters.length;
    if (completed >= total && total > 0) return { label: 'Completed', pct: 100 };
    const currentIdx = Math.max(
      0,
      series.chapters.findIndex((c) => c.id === prog.chapterId)
    );
    const currentCh = series.chapters[currentIdx];
    const totalUnits =
      currentCh?.contentType === 'novel'
        ? currentCh.blocks?.length ?? currentCh.estimatedPages ?? 1
        : currentCh
        ? currentCh.pages.length > 0
          ? currentCh.pages.length
          : currentCh.estimatedPages ?? 1
        : 1;
    const pageFrac = currentCh
      ? (prog.pageIndex + prog.pageRatio) / Math.max(1, totalUnits)
      : 0;
    const overallPct = Math.min(100, Math.round(((currentIdx + pageFrac) / Math.max(1, total)) * 100));
    return {
      label: `Reading · ${prog.chapterName}`,
      pct: Math.max(4, overallPct),
    };
  };

  const resolveCoverTarget = (series: Series) => {
    const prog = progressMap[series.id];
    const latestBookmark = bookmarks
      .filter(
        (bm) =>
          bm.seriesId === series.id &&
          series.chapters.some((c) => c.id === bm.chapterId)
      )
      .sort((a, b) => b.createdAt - a.createdAt)[0];

    if (latestBookmark) {
      const chapter = series.chapters.find((c) => c.id === latestBookmark.chapterId)!;
      const isLastReadChapter = prog?.chapterId === latestBookmark.chapterId;
      return {
        chapter,
        pageIndex: isLastReadChapter ? prog.pageIndex : latestBookmark.pageIndex,
        pageRatio: isLastReadChapter ? prog.pageRatio : latestBookmark.pageRatio,
        source: 'bookmark' as const,
      };
    }

    const fallbackChapter =
      series.chapters.find((c) => c.id === prog?.chapterId) ?? series.chapters[0];
    return {
      chapter: fallbackChapter,
      pageIndex: prog?.pageIndex ?? 0,
      pageRatio: prog?.pageRatio ?? 0,
      source: prog ? ('progress' as const) : ('start' as const),
    };
  };

  const sortedByRecent = useMemo(
    () =>
      [...seriesList].sort((a, b) => {
        const tA = progressMap[a.id]?.updatedAt ?? 0;
        const tB = progressMap[b.id]?.updatedAt ?? 0;
        return tB - tA;
      }),
    [seriesList, progressMap]
  );

  const heroSeries = sortedByRecent[0] ?? seriesList[0];
  const heroProgress = heroSeries ? progressMap[heroSeries.id] : undefined;
  const heroTarget = heroSeries ? resolveCoverTarget(heroSeries) : undefined;
  const heroChapter = heroTarget?.chapter;
  const heroFavorite = Boolean(heroSeries && seriesMetaMap[heroSeries.id]?.favorite);
  const heroCounts = useMemo(
    () => (heroSeries ? getSeriesWordAndPageCounts(heroSeries.chapters) : null),
    [heroSeries]
  );
  const heroTracker = heroSeries ? seriesMetaMap[heroSeries.id]?.tracker : undefined;

  const activeSeries =
    seriesList.find((s) => s.id === selectedSeriesId) ?? heroSeries ?? seriesList[0];
  const activeProgress = activeSeries ? progressMap[activeSeries.id] : undefined;
  const activeCounts = useMemo(
    () => (activeSeries ? getSeriesWordAndPageCounts(activeSeries.chapters) : null),
    [activeSeries]
  );

  // Reading history rows: prefer timed sessions, fall back to recently updated progressMap items
  const historyRows = useMemo(() => {
    const seriesById = new Map(seriesList.map((s) => [s.id, s]));
    if (readingHistory.length > 0) {
      return readingHistory.slice(0, 6).map((sess) => {
        const s = seriesById.get(sess.seriesId);
        const prog = progressMap[sess.seriesId];
        const ch = s?.chapters.find((c) => c.id === sess.chapterId);
        return {
          key: sess.id,
          seriesId: sess.seriesId,
          seriesTitle: s?.title ?? sess.seriesTitle,
          coverUrl: s?.coverUrl,
          chapterId: sess.chapterId,
          chapterName: ch?.name ?? sess.chapterName,
          pageIndex: prog?.chapterId === sess.chapterId ? prog.pageIndex : 0,
          pageRatio: prog?.chapterId === sess.chapterId ? prog.pageRatio : 0,
          metaText:
            sess.mediaType === 'novel'
              ? `${sess.wordsRead > 0 ? `${sess.wordsRead.toLocaleString()}w · ` : ''}${formatDurationShort(sess.durationSec)}`
              : `${sess.pagesRead > 0 ? `${sess.pagesRead}p · ` : ''}${formatDurationShort(sess.durationSec)}`,
          timestamp: sess.endedAt,
          canOpen: Boolean(s && ch),
        };
      });
    }

    return Object.values(progressMap)
      .filter((p) => seriesById.has(p.seriesId))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 6)
      .map((prog) => {
        const s = seriesById.get(prog.seriesId)!;
        const ch = s.chapters.find((c) => c.id === prog.chapterId) ?? s.chapters[0];
        const isNovelCh = ch?.contentType === 'novel';
        const chTotalPages = ch
          ? ch.pages.length > 0
            ? ch.pages.length
            : ch.estimatedPages ?? 0
          : 0;
        return {
          key: `prog-${prog.seriesId}-${prog.chapterId}`,
          seriesId: s.id,
          seriesTitle: s.title,
          coverUrl: s.coverUrl,
          chapterId: ch?.id ?? prog.chapterId,
          chapterName: ch?.name ?? prog.chapterName,
          pageIndex: prog.pageIndex,
          pageRatio: prog.pageRatio,
          metaText: ch
            ? isNovelCh
              ? `¶${prog.pageIndex + 1} / ${ch.blocks?.length ?? ch.estimatedPages ?? 1}`
              : chTotalPages > 0
              ? `Page ${prog.pageIndex + 1} / ${chTotalPages}`
              : `Page ${prog.pageIndex + 1}`
            : 'In progress',
          timestamp: prog.updatedAt,
          canOpen: Boolean(ch),
        };
      });
  }, [readingHistory, progressMap, seriesList]);

  const favoriteCount = useMemo(
    () => seriesList.filter((s) => Boolean(seriesMetaMap[s.id]?.favorite)).length,
    [seriesList, seriesMetaMap]
  );
  const upNextCount = useMemo(
    () => seriesList.filter((s) => Boolean(seriesMetaMap[s.id]?.upNext)).length,
    [seriesList, seriesMetaMap]
  );
  const totalCompletedChapters = useMemo(
    () =>
      Object.values(progressMap).reduce(
        (sum, p) => sum + (p.completedChapterIds?.length ?? 0),
        0
      ),
    [progressMap]
  );
  const { linkedCount, updateCount } = useMemo(() => {
    let linked = 0;
    let updates = 0;
    for (const s of seriesList) {
      const t = seriesMetaMap[s.id]?.tracker;
      if (t) {
        linked += 1;
        if (t.hasUpdate) updates += 1;
      }
    }
    return { linkedCount: linked, updateCount: updates };
  }, [seriesList, seriesMetaMap]);

  const allTags = useMemo(() => {
    const activeIds = new Set(seriesList.map((s) => s.id));
    const set = new Set<string>();
    for (const [id, meta] of Object.entries(seriesMetaMap)) {
      if (!activeIds.has(id)) continue;
      for (const t of meta.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [seriesList, seriesMetaMap]);

  const allCollections = useMemo(() => {
    const activeIds = new Set(seriesList.map((s) => s.id));
    const set = new Set<string>();
    for (const [id, meta] of Object.entries(seriesMetaMap)) {
      if (!activeIds.has(id)) continue;
      for (const c of meta.collections ?? []) set.add(c);
    }
    return Array.from(set).sort();
  }, [seriesList, seriesMetaMap]);

  const filteredSeries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = seriesList.filter((s) => {
      const meta = seriesMetaMap[s.id];
      if (mediaFilter === 'favorites' && !meta?.favorite) return false;
      if (mediaFilter === 'upNext' && !meta?.upNext) return false;
      if (
        mediaFilter !== 'all' &&
        mediaFilter !== 'favorites' &&
        mediaFilter !== 'upNext' &&
        s.mediaType !== mediaFilter
      ) {
        return false;
      }
      const status = meta?.status ?? ReadingStatus.PlanToRead;
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (tagFilter !== 'all' && !(meta?.tags ?? []).includes(tagFilter)) return false;
      if (collectionFilter !== 'all' && !(meta?.collections ?? []).includes(collectionFilter)) {
        return false;
      }
      if (
        q &&
        !s.title.toLowerCase().includes(q) &&
        !s.author.toLowerCase().includes(q) &&
        !(meta?.tags ?? []).some((t) => t.toLowerCase().includes(q)) &&
        !(meta?.collections ?? []).some((c) => c.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortMode === LibrarySortMode.Title) {
        return a.title.localeCompare(b.title);
      }
      if (sortMode === LibrarySortMode.Progress) {
        return computeSeriesCompletion(b).pct - computeSeriesCompletion(a).pct;
      }
      if (sortMode === LibrarySortMode.Added) {
        return (b.addedAt ?? 0) - (a.addedAt ?? 0);
      }
      if (sortMode === LibrarySortMode.Rating) {
        const rA = seriesMetaMap[a.id]?.rating ?? 0;
        const rB = seriesMetaMap[b.id]?.rating ?? 0;
        if (rB !== rA) return rB - rA;
        return a.title.localeCompare(b.title);
      }
      if (sortMode === LibrarySortMode.Favorites) {
        const favA = seriesMetaMap[a.id]?.favorite ? 1 : 0;
        const favB = seriesMetaMap[b.id]?.favorite ? 1 : 0;
        if (favB !== favA) return favB - favA;
        return (progressMap[b.id]?.updatedAt ?? 0) - (progressMap[a.id]?.updatedAt ?? 0);
      }
      return (progressMap[b.id]?.updatedAt ?? 0) - (progressMap[a.id]?.updatedAt ?? 0);
    });

    return list;
  }, [seriesList, mediaFilter, statusFilter, tagFilter, collectionFilter, searchQuery, seriesMetaMap, sortMode, progressMap]);

  const totalShelfPages = Math.max(1, Math.ceil(filteredSeries.length / shelfPerPage));
  const safeShelfPage = Math.min(shelfPage, totalShelfPages);
  const shelfPageStart = (safeShelfPage - 1) * shelfPerPage;
  const paginatedShelfSeries = useMemo(
    () => filteredSeries.slice(shelfPageStart, shelfPageStart + shelfPerPage),
    [filteredSeries, shelfPageStart, shelfPerPage]
  );

  const hasDraggedFiles = (dt: DataTransfer) => Array.from(dt.types).includes('Files');

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (dragChapterIdx !== null || !hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    setIsDragging(true);
  };
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (dragChapterIdx !== null) return;
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    e.preventDefault();
    setIsDragging(false);
  };
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (dragChapterIdx !== null || !hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    setIsDragging(false);
    setDragTargetSeriesId(null);
    setIsDraggingChapters(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  return (
    <main
      className="flex-1 overflow-y-auto koma-scroll"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportBackup(file);
          e.target.value = '';
        }}
      />

      <div className="max-w-[1200px] mx-auto px-6 py-10 space-y-12">
        {isDragging && !dragTargetSeriesId && !isDraggingChapters && (
          <div className="fixed inset-0 z-50 bg-[#0C0C0E]/85 backdrop-blur-sm flex items-center justify-center pointer-events-none">
            <div className="border-2 border-dashed border-[#E11D48] bg-[#141417] px-12 py-10 rounded-lg text-center space-y-2">
              <Upload className="w-8 h-8 text-[#E11D48] mx-auto" aria-hidden="true" />
              <p className="font-display text-xl font-semibold text-white">
                Drop files to import a new series
              </p>
              <p className="text-sm text-[#A1A1AA]">
                Or drop directly onto any series cover to add chapters. Stored offline via IndexedDB.
              </p>
            </div>
          </div>
        )}

        {/* Continue Reading Focal Anchor */}
        {heroSeries && heroChapter && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch border-b border-white/[0.08] pb-12">
            <div className="lg:col-span-4 relative">
              <button
                type="button"
                onClick={() =>
                  onOpenChapter(
                    heroSeries.id,
                    heroChapter.id,
                    heroTarget?.pageIndex ?? 0,
                    heroTarget?.pageRatio ?? 0
                  )
                }
                onDoubleClick={() =>
                  onOpenChapter(
                    heroSeries.id,
                    heroChapter.id,
                    heroTarget?.pageIndex ?? 0,
                    heroTarget?.pageRatio ?? 0
                  )
                }
                className="group relative block w-full aspect-[3/4] overflow-hidden rounded-md bg-[#141417] cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E11D48]"
              >
                <img
                  src={heroSeries.coverUrl}
                  alt={`${heroSeries.title} cover`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-4">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
                    Open reader <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onToggleFavorite(heroSeries.id)}
                aria-pressed={heroFavorite}
                aria-label={heroFavorite ? `Remove ${heroSeries.title} from favorites` : `Favorite ${heroSeries.title}`}
                title={heroFavorite ? 'Remove from favorites' : 'Mark as favorite'}
                className={`absolute top-3 right-3 p-2 rounded-md backdrop-blur-sm transition-colors cursor-pointer ${
                  heroFavorite
                    ? 'bg-[#0C0C0E]/85 text-[#E11D48]'
                    : 'bg-[#0C0C0E]/75 text-[#D4D4D8] hover:text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${heroFavorite ? 'fill-[#E11D48]' : ''}`} aria-hidden="true" />
              </button>
            </div>

            <div className="lg:col-span-8 flex flex-col justify-between py-1 space-y-6">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                  <span>{heroProgress ? 'Continue Reading' : 'Featured Series'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{heroSeries.formatLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {heroSeries.chapters.length}{' '}
                    {heroSeries.chapters.length === 1 ? 'chapter' : 'chapters'}
                  </span>
                  {heroCounts?.isNovel && heroCounts.words > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#D4D4D8]">
                        {heroCounts.words.toLocaleString()} words · ~{heroCounts.pages.toLocaleString()}{' '}
                        {heroCounts.pages === 1 ? 'page' : 'pages'}
                      </span>
                    </>
                  )}
                  {heroTracker?.hasUpdate && (
                    <button
                      type="button"
                      onClick={() => onOpenTracker(heroSeries)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E11D48]/15 border border-[#E11D48]/40 text-[#FDA4AF] font-medium hover:bg-[#E11D48]/25 transition-colors cursor-pointer"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#E11D48]" aria-hidden="true" />
                      Update available
                    </button>
                  )}
                </div>

                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white [text-wrap:balance]">
                  {heroSeries.title}
                </h1>

                <p className="text-[15px] leading-relaxed text-[#A1A1AA] max-w-[58ch]">
                  {heroSeries.description}
                </p>

                <div className="text-sm text-[#D4D4D8] flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{heroSeries.author}</span>
                  <span aria-hidden="true" className="text-[#52525B]">·</span>
                  <span>{heroChapter.name}</span>
                  {(heroTarget?.source === 'bookmark' || heroProgress) && heroTarget && (
                    <>
                      <span aria-hidden="true" className="text-[#52525B]">·</span>
                      <span className="font-mono tabular-nums text-[#F4F4F5]">
                        {heroChapter.contentType === 'novel'
                          ? `¶${heroTarget.pageIndex + 1}`
                          : heroChapter.pages.length > 0
                          ? `Page ${heroTarget.pageIndex + 1} / ${heroChapter.pages.length}`
                          : heroChapter.estimatedPages
                          ? `Page ${heroTarget.pageIndex + 1} / ${heroChapter.estimatedPages}`
                          : `Page ${heroTarget.pageIndex + 1}`}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-5">
                <div className="space-y-2 max-w-md">
                  <div className="h-[3px] w-full bg-white/[0.1] overflow-hidden rounded-full">
                    <div
                      className="h-full bg-[#E11D48] transition-all duration-300"
                      style={{ width: `${computeSeriesCompletion(heroSeries).pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                    {computeSeriesCompletion(heroSeries).pct}% series progress
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChapter(
                        heroSeries.id,
                        heroChapter.id,
                        heroTarget?.pageIndex ?? 0,
                        heroTarget?.pageRatio ?? 0
                      )
                    }
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {heroTarget?.source === 'bookmark' || heroProgress
                        ? 'Resume Reading'
                        : 'Start Reading'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onPickFiles}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#F4F4F5] bg-[#18181B] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>Import File</span>
                  </button>

                  <button
                    type="button"
                    onClick={onPickFolder}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#D4D4D8] bg-[#18181B] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FolderOpen className="w-4 h-4" aria-hidden="true" />
                    <span>Open Folder</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenStorageExplorer}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Explore Files</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {seriesList.length === 0 && isLoadingLibrary && (
          <section className="space-y-6" aria-label="Loading library">
            <div className="flex items-center gap-3 text-sm text-[#A1A1AA]">
              <div className="w-4 h-4 rounded-full border-2 border-[#E11D48] border-t-transparent animate-spin" />
              <span>Loading your library…</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="space-y-3 animate-pulse">
                  <div className="w-full aspect-[3/4] rounded-md bg-[#18181B] border border-white/[0.06]" />
                  <div className="h-3.5 w-3/4 rounded bg-[#18181B]" />
                  <div className="h-2.5 w-1/2 rounded bg-[#18181B]" />
                </div>
              ))}
            </div>
          </section>
        )}

        {seriesList.length === 0 && !isLoadingLibrary && (
          <section className="rounded-xl border border-dashed border-white/[0.16] bg-[#141417]/70 p-8 sm:p-10 text-center space-y-5">
            <div className="w-12 h-12 rounded-lg bg-[#E11D48]/15 border border-[#E11D48]/30 flex items-center justify-center mx-auto">
              <BookOpen className="w-6 h-6 text-[#E11D48]" aria-hidden="true" />
            </div>
            <div className="space-y-2 max-w-lg mx-auto">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Your Koma Library is Ready
              </h1>
              <p className="text-sm text-[#A1A1AA] leading-relaxed">
                Drop <span className="text-[#F4F4F5]">.cbz</span>, <span className="text-[#F4F4F5]">.cbr</span>,{' '}
                <span className="text-[#F4F4F5]">.pdf</span>, <span className="text-[#F4F4F5]">.epub</span>, or{' '}
                <span className="text-[#F4F4F5]">.txt</span> files anywhere here, open a manga folder on your PC, or add series from Browse.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onPickFiles}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>Import Manga / Novel</span>
              </button>
              <button
                type="button"
                onClick={onPickFolder}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" aria-hidden="true" />
                <span>Open Manga Folder</span>
              </button>
              {onAddWatchFolder && (
                <button
                  type="button"
                  onClick={onAddWatchFolder}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
                >
                  <FolderSync className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
                  <span>Watch Manga Folder</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenBrowse}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
                <span>Browse AniList</span>
              </button>
              <button
                type="button"
                onClick={onOpenUserImport}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
                <span>Import AniList List</span>
              </button>
            </div>
          </section>
        )}

        {/* Shelf Header, Filters & JSON Backup */}
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                Your Shelf
              </h2>
              <div
                role="tablist"
                aria-label="Filter library"
                className="flex flex-wrap items-center gap-1 p-0.5 bg-[#141417] border border-white/[0.08] rounded-md"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    {
                      id: 'favorites',
                      label: favoriteCount > 0 ? `Favorites (${favoriteCount})` : 'Favorites',
                    },
                    {
                      id: 'upNext',
                      label: upNextCount > 0 ? `Up Next (${upNextCount})` : 'Up Next',
                    },
                    { id: 'comic', label: 'Comics' },
                    { id: 'novel', label: 'Light Novels' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={mediaFilter === tab.id}
                    onClick={() => setMediaFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      mediaFilter === tab.id
                        ? 'bg-[#E11D48] text-white'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {tab.id === 'favorites' && (
                      <Heart
                        className={`w-3 h-3 ${mediaFilter === 'favorites' ? 'fill-white' : ''}`}
                        aria-hidden="true"
                      />
                    )}
                    {tab.id === 'upNext' && (
                      <ListChecks className="w-3 h-3" aria-hidden="true" />
                    )}
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isImporting && (
                <span className="text-xs text-[#E11D48] font-mono pr-2">{importStatus}</span>
              )}
              <button
                type="button"
                onClick={() => {
                  const candidates = seriesList.filter((s) => {
                    const completed = progressMap[s.id]?.completedChapterIds?.length ?? 0;
                    return s.chapters.length > 0 && completed < s.chapters.length;
                  });
                  const pool = candidates.length > 0 ? candidates : seriesList;
                  if (pool.length === 0) return;
                  const pick = pool[Math.floor(Math.random() * pool.length)];
                  setSelectedSeriesId(pick.id);
                  onOpenOverview(pick);
                }}
                title="Pick a random unread series to read"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                <span>Pick for me</span>
              </button>
              <button
                type="button"
                onClick={onCheckUpdates}
                disabled={isCheckingUpdates}
                title={
                  linkedCount > 0
                    ? `Check ${linkedCount} linked AniList ${linkedCount === 1 ? 'series' : 'series'} for new chapters`
                    : 'Link a series to AniList first to check for updates'
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isCheckingUpdates ? 'animate-spin text-[#E11D48]' : ''}`}
                  aria-hidden="true"
                />
                <span>{isCheckingUpdates ? 'Checking…' : 'Check Updates'}</span>
                {updateCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded bg-[#E11D48] text-white font-mono text-[10px] tabular-nums">
                    {updateCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={onOpenUserImport}
                title="Import a public AniList user's reading & plan-to-read lists"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                <span>Import AniList</span>
              </button>
              {onAddWatchFolder && (
                <button
                  type="button"
                  disabled={isScanningWatch}
                  onClick={() => {
                    if (watchFolders.length > 0 && onScanWatchFolders) {
                      onScanWatchFolders();
                    } else {
                      onAddWatchFolder();
                    }
                  }}
                  title={
                    watchFolders.length > 0
                      ? `Scan ${watchFolders.length} watched manga ${watchFolders.length === 1 ? 'folder' : 'folders'} for new releases`
                      : 'Pick a PC folder to automatically import new manga & chapters'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <FolderSync
                    className={`w-3.5 h-3.5 text-[#E11D48] ${isScanningWatch ? 'animate-pulse' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isScanningWatch
                      ? 'Scanning…'
                      : watchFolders.length > 0
                        ? `Scan Watch (${watchFolders.length})`
                        : 'Watch Folder'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenStorageExplorer}
                title="Browse stored manga files, watched folders, and storage location"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <HardDrive className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                <span>Explore Files</span>
              </button>
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export Backup</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Restore</span>
              </button>
            </div>
          </div>

          {/* Secondary Filter Bar: Search, Status, Tag, Sort */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search
                className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, author, or tag..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-[#141417] border border-white/[0.09] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
              />
            </div>

            <select
              aria-label="Filter by reading status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ReadingStatus)}
              className="px-3 py-1.5 text-xs rounded-md bg-[#141417] border border-white/[0.09] text-[#D4D4D8] cursor-pointer focus:outline-none focus:border-[#E11D48]"
            >
              <option value="all">All statuses</option>
              {READING_STATUS_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            {allCollections.length > 0 && (
              <select
                aria-label="Filter by collection"
                value={collectionFilter}
                onChange={(e) => setCollectionFilter(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-md bg-[#141417] border border-white/[0.09] text-[#D4D4D8] cursor-pointer focus:outline-none focus:border-[#E11D48]"
              >
                <option value="all">All collections</option>
                {allCollections.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            )}

            {allTags.length > 0 && (
              <select
                aria-label="Filter by tag"
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-md bg-[#141417] border border-white/[0.09] text-[#D4D4D8] cursor-pointer focus:outline-none focus:border-[#E11D48]"
              >
                <option value="all">All tags</option>
                {allTags.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Sort library"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as LibrarySortMode)}
              className="px-3 py-1.5 text-xs rounded-md bg-[#141417] border border-white/[0.09] text-[#D4D4D8] cursor-pointer focus:outline-none focus:border-[#E11D48]"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  Sort: {opt.label}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <ChapterPageSizePicker
                pageSize={shelfPerPage}
                ariaLabel="Series per page"
                onChange={(next) => {
                  setShelfPerPage(next);
                  saveShelfPageSize(next);
                  setShelfPage(1);
                }}
              />
              <div
                className="inline-flex items-center gap-0.5 bg-[#0C0C0E] border border-white/[0.09] rounded-md p-0.5"
                role="group"
                aria-label="Shelf view mode"
              >
                <button
                  type="button"
                  onClick={() => {
                    setShelfViewMode('grid');
                    saveShelfViewMode('grid');
                  }}
                  aria-pressed={shelfViewMode === 'grid'}
                  aria-label="Grid view"
                  title="Grid view"
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    shelfViewMode === 'grid'
                      ? 'bg-[#E11D48] text-white'
                      : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShelfViewMode('list');
                    saveShelfViewMode('list');
                  }}
                  aria-pressed={shelfViewMode === 'list'}
                  aria-label="List view"
                  title="List view"
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    shelfViewMode === 'list'
                      ? 'bg-[#E11D48] text-white'
                      : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {shelfViewMode === 'grid' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
            {paginatedShelfSeries.map((series) => {
              const status = computeSeriesCompletion(series);
              const meta = seriesMetaMap[series.id];
              const isFavorite = Boolean(meta?.favorite);
              const tracker = meta?.tracker;
              const counts = getSeriesWordAndPageCounts(series.chapters);
              const newChapterDelta =
                tracker?.hasUpdate &&
                tracker.latestChapters !== null &&
                tracker.knownChapters !== null &&
                tracker.latestChapters > tracker.knownChapters
                  ? tracker.latestChapters - tracker.knownChapters
                  : 0;
              const isSelected = activeSeries?.id === series.id;
              const coverTarget = resolveCoverTarget(series);
              const coverHint = coverTarget.chapter
                ? coverTarget.source === 'bookmark'
                  ? `Double-click to open bookmarked ${coverTarget.chapter.name} (${
                      coverTarget.chapter.contentType === 'novel'
                        ? `¶${coverTarget.pageIndex + 1}`
                        : `page ${coverTarget.pageIndex + 1}`
                    })`
                  : coverTarget.source === 'progress'
                    ? `Double-click to resume ${coverTarget.chapter.name} (${
                        coverTarget.chapter.contentType === 'novel'
                          ? `¶${coverTarget.pageIndex + 1}`
                          : `page ${coverTarget.pageIndex + 1}`
                      })`
                    : `Double-click to open ${coverTarget.chapter.name}`
                : 'Double-click to open';

              return (
                <div
                  key={series.id}
                  className="group flex flex-col gap-3"
                  onDragOver={(e) => {
                    if (dragChapterIdx !== null || !hasDraggedFiles(e.dataTransfer)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragging(false);
                    if (dragTargetSeriesId !== series.id) setDragTargetSeriesId(series.id);
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    if (dragTargetSeriesId === series.id) setDragTargetSeriesId(null);
                  }}
                  onDrop={(e) => {
                    if (dragChapterIdx !== null || !hasDraggedFiles(e.dataTransfer)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDragTargetSeriesId(null);
                    setIsDragging(false);
                    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                      onAppendChapters(series.id, e.dataTransfer.files);
                    }
                  }}
                >
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSeriesId(series.id);
                        if (clickTimerRef.current !== null) {
                          window.clearTimeout(clickTimerRef.current);
                        }
                        clickTimerRef.current = window.setTimeout(() => {
                          onOpenOverview(series);
                          clickTimerRef.current = null;
                        }, 210);
                      }}
                      onDoubleClick={() => {
                        if (clickTimerRef.current !== null) {
                          window.clearTimeout(clickTimerRef.current);
                          clickTimerRef.current = null;
                        }
                        if (!coverTarget.chapter) return;
                        onOpenChapter(
                          series.id,
                          coverTarget.chapter.id,
                          coverTarget.pageIndex,
                          coverTarget.pageRatio
                        );
                      }}
                      title={`Click for overview · ${coverHint} · Drop chapter files here`}
                      className={`relative block w-full aspect-[3/4] overflow-hidden rounded-md bg-[#141417] cursor-pointer select-none transition-all ${
                        dragTargetSeriesId === series.id
                          ? 'ring-2 ring-dashed ring-[#E11D48] ring-offset-2 ring-offset-[#0C0C0E] scale-[1.02]'
                          : isSelected
                            ? 'ring-2 ring-[#E11D48] ring-offset-2 ring-offset-[#0C0C0E]'
                            : 'border border-white/[0.08] hover:border-white/[0.22]'
                      }`}
                    >
                      <img
                        src={series.coverUrl}
                        alt={`${series.title} cover`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      {dragTargetSeriesId === series.id ? (
                        <div className="absolute inset-0 bg-[#0C0C0E]/85 border-2 border-dashed border-[#E11D48] rounded-md flex flex-col items-center justify-center gap-1.5 px-3 text-center pointer-events-none">
                          <FilePlus2 className="w-6 h-6 text-[#E11D48]" aria-hidden="true" />
                          <span className="text-xs font-semibold text-white">
                            Drop to add chapter
                          </span>
                          <span className="text-[10px] text-[#FDA4AF] truncate max-w-full">
                            {series.title}
                          </span>
                        </div>
                      ) : (
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3 pointer-events-none">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white">
                            {coverTarget.source === 'bookmark'
                              ? 'Click: Overview · 2×: Bookmark'
                              : 'Click: Overview · 2×: Resume'}
                            <ArrowRight className="w-3 h-3" aria-hidden="true" />
                          </span>
                        </div>
                      )}
                    </button>

                    {/* Favorite & Up Next buttons (top-left) */}
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(series.id)}
                        aria-pressed={isFavorite}
                        aria-label={
                          isFavorite
                            ? `Remove ${series.title} from favorites`
                            : `Add ${series.title} to favorites`
                        }
                        title={isFavorite ? 'Unfavorite' : 'Mark as favorite'}
                        className={`p-2 rounded-md backdrop-blur-sm transition-all cursor-pointer ${
                          isFavorite
                            ? 'bg-[#0C0C0E]/85 text-[#E11D48] opacity-100'
                            : 'bg-[#0C0C0E]/80 text-[#D4D4D8] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-white'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${isFavorite ? 'fill-[#E11D48]' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleUpNext(series.id)}
                        aria-pressed={Boolean(meta?.upNext)}
                        aria-label={
                          meta?.upNext
                            ? `Remove ${series.title} from Up Next`
                            : `Add ${series.title} to Up Next`
                        }
                        title={meta?.upNext ? 'In Up Next queue' : 'Add to Up Next queue'}
                        className={`p-2 rounded-md backdrop-blur-sm transition-all cursor-pointer ${
                          meta?.upNext
                            ? 'bg-[#0C0C0E]/85 text-[#FDA4AF] opacity-100'
                            : 'bg-[#0C0C0E]/80 text-[#D4D4D8] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-white'
                        }`}
                      >
                        {meta?.upNext ? (
                          <ListChecks className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                        ) : (
                          <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {/* AniList update badge (bottom-left over cover) */}
                    {tracker?.hasUpdate && (
                      <button
                        type="button"
                        onClick={() => onOpenTracker(series)}
                        className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-1 rounded bg-[#E11D48] text-white text-[10px] font-semibold shadow-md cursor-pointer"
                        title="New release detected on AniList"
                      >
                        <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
                        <span>{newChapterDelta > 0 ? `+${newChapterDelta} ch` : 'Update'}</span>
                      </button>
                    )}

                    {/* Track / Edit / Delete (top-right) */}
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenTracker(series)}
                        title={
                          tracker
                            ? `Linked to AniList: ${tracker.title}`
                            : 'Track updates on AniList'
                        }
                        aria-label={`Track ${series.title} on AniList`}
                        className={`p-2 rounded-md backdrop-blur-sm transition-colors cursor-pointer ${
                          tracker?.hasUpdate
                            ? 'bg-[#E11D48] text-white'
                            : tracker
                              ? 'bg-[#0C0C0E]/85 text-[#FDA4AF] hover:text-white hover:bg-[#27272A]'
                              : 'bg-[#0C0C0E]/85 text-[#D4D4D8] hover:text-white hover:bg-[#27272A]'
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditSeries(series)}
                        title="Edit status, tags, notes & cover"
                        aria-label={`Edit ${series.title}`}
                        className="p-2 rounded-md bg-[#0C0C0E]/85 text-[#D4D4D8] hover:text-white hover:bg-[#27272A] transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {confirmDeleteCardId === series.id ? (
                        <div className="flex items-center gap-1 bg-[#0C0C0E]/95 border border-[#E11D48]/50 rounded-md p-1 shadow-lg">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSeries(series.id);
                              setConfirmDeleteCardId(null);
                            }}
                            className="px-2 py-1 text-[10px] font-semibold rounded bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCardId(null)}
                            className="px-1.5 py-1 text-[10px] text-[#A1A1AA] hover:text-white cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCardId(series.id)}
                          title="Delete series"
                          aria-label={`Delete ${series.title}`}
                          className="p-2 rounded-md bg-[#0C0C0E]/85 text-[#A1A1AA] hover:text-white hover:bg-[#E11D48] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSeriesId(series.id);
                        onOpenOverview(series);
                      }}
                      className="text-left text-sm font-semibold text-[#F4F4F5] hover:text-[#E11D48] transition-colors line-clamp-1 cursor-pointer"
                    >
                      {series.title}
                    </button>
                    <p className="text-xs text-[#A1A1AA] truncate flex items-center gap-1.5">
                      <span className="truncate">
                        {STATUS_LABEL[meta?.status ?? ReadingStatus.PlanToRead]} · {series.formatLabel}
                      </span>
                      {(meta?.rating ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-amber-400 font-mono text-[11px] shrink-0">
                          <Star className="w-3 h-3 fill-amber-400" aria-hidden="true" />
                          {meta?.rating}
                        </span>
                      )}
                    </p>
                    {counts.isNovel && counts.words > 0 && (
                      <p className="text-[11px] font-mono tabular-nums text-[#71717A] truncate">
                        {counts.words.toLocaleString()} words · ~{counts.pages.toLocaleString()} pp
                      </p>
                    )}
                    {meta?.tags && meta.tags.length > 0 && (
                      <p className="text-[11px] text-[#71717A] truncate">
                        {meta.tags.join(' · ')}
                      </p>
                    )}
                    <div className="pt-1 flex items-center gap-2">
                      <div className="h-[2px] flex-1 bg-white/[0.1] overflow-hidden rounded-full">
                        <div
                          className="h-full bg-[#E11D48]"
                          style={{ width: `${status.pct}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[#71717A]">
                        {status.pct}%
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Add Local Files Dropzone Card (shown on last page or when empty) */}
            {(filteredSeries.length === 0 || safeShelfPage === totalShelfPages) && (
              <div className="flex flex-col gap-3">
                <div className="aspect-[3/4] rounded-md border border-dashed border-white/[0.18] hover:border-[#E11D48]/70 bg-[#141417]/70 p-5 flex flex-col items-center justify-center text-center gap-4 transition-colors">
                  <Upload className="w-6 h-6 text-[#A1A1AA]" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[#F4F4F5]">Add to shelf</p>
                    <p className="text-xs text-[#71717A] leading-relaxed">
                      .cbz, .cbr, .pdf, .epub, .txt, .md, or folders. Reads ComicInfo.xml.
                    </p>
                  </div>
                  <div className="w-full space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={onPickFiles}
                      className="w-full px-3 py-2 text-xs font-medium text-white bg-[#27272A] hover:bg-[#3F3F46] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Select files
                    </button>
                    <button
                      type="button"
                      onClick={onPickFolder}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Open image folder</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          ) : (
            <div className="space-y-2">
              {paginatedShelfSeries.map((series) => {
                const status = computeSeriesCompletion(series);
                const meta = seriesMetaMap[series.id];
                const isFavorite = Boolean(meta?.favorite);
                const tracker = meta?.tracker;
                const counts = getSeriesWordAndPageCounts(series.chapters);
                const newChapterDelta =
                  tracker?.hasUpdate &&
                  tracker.latestChapters !== null &&
                  tracker.knownChapters !== null &&
                  tracker.latestChapters > tracker.knownChapters
                    ? tracker.latestChapters - tracker.knownChapters
                    : 0;
                const isSelected = activeSeries?.id === series.id;
                const coverTarget = resolveCoverTarget(series);
                const coverHint = coverTarget.chapter
                  ? coverTarget.source === 'bookmark'
                    ? `Double-click to open bookmarked ${coverTarget.chapter.name} (${
                        coverTarget.chapter.contentType === 'novel'
                          ? `¶${coverTarget.pageIndex + 1}`
                          : `page ${coverTarget.pageIndex + 1}`
                      })`
                    : coverTarget.source === 'progress'
                      ? `Double-click to resume ${coverTarget.chapter.name} (${
                          coverTarget.chapter.contentType === 'novel'
                            ? `¶${coverTarget.pageIndex + 1}`
                            : `page ${coverTarget.pageIndex + 1}`
                        })`
                      : `Double-click to open ${coverTarget.chapter.name}`
                  : 'Double-click to open';

                return (
                  <div
                    key={series.id}
                    onDragOver={(e) => {
                      if (dragChapterIdx !== null || !hasDraggedFiles(e.dataTransfer)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragging(false);
                      if (dragTargetSeriesId !== series.id) setDragTargetSeriesId(series.id);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                      if (dragTargetSeriesId === series.id) setDragTargetSeriesId(null);
                    }}
                    onDrop={(e) => {
                      if (dragChapterIdx !== null || !hasDraggedFiles(e.dataTransfer)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setDragTargetSeriesId(null);
                      setIsDragging(false);
                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        onAppendChapters(series.id, e.dataTransfer.files);
                      }
                    }}
                    className={`group flex flex-wrap sm:flex-nowrap items-center gap-4 p-3 rounded-md bg-[#141417] transition-all ${
                      dragTargetSeriesId === series.id
                        ? 'ring-2 ring-dashed ring-[#E11D48] bg-[#E11D48]/[0.06]'
                        : isSelected
                          ? 'ring-1 ring-[#E11D48] bg-[#18181B]'
                          : 'border border-white/[0.08] hover:border-white/[0.2] hover:bg-[#18181B]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSeriesId(series.id);
                        if (clickTimerRef.current !== null) {
                          window.clearTimeout(clickTimerRef.current);
                        }
                        clickTimerRef.current = window.setTimeout(() => {
                          onOpenOverview(series);
                          clickTimerRef.current = null;
                        }, 210);
                      }}
                      onDoubleClick={() => {
                        if (clickTimerRef.current !== null) {
                          window.clearTimeout(clickTimerRef.current);
                          clickTimerRef.current = null;
                        }
                        if (!coverTarget.chapter) return;
                        onOpenChapter(
                          series.id,
                          coverTarget.chapter.id,
                          coverTarget.pageIndex,
                          coverTarget.pageRatio
                        );
                      }}
                      title={`Click for overview · ${coverHint} · Drop chapter files here`}
                      className="flex items-center gap-4 flex-1 min-w-0 text-left cursor-pointer select-none"
                    >
                      <div className="relative w-12 h-16 aspect-[3/4] shrink-0 overflow-hidden rounded bg-[#0C0C0E] border border-white/[0.08]">
                        <img
                          src={series.coverUrl}
                          alt={`${series.title} cover`}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                          className="w-full h-full object-cover"
                        />
                        {dragTargetSeriesId === series.id && (
                          <div className="absolute inset-0 bg-[#0C0C0E]/85 flex items-center justify-center">
                            <FilePlus2 className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="text-sm font-semibold text-[#F4F4F5] group-hover:text-white truncate">
                            {series.title}
                          </span>
                          {(meta?.rating ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-amber-400 font-mono text-[11px] shrink-0">
                              <Star className="w-3 h-3 fill-amber-400" aria-hidden="true" />
                              {meta?.rating}
                            </span>
                          )}
                          {tracker?.hasUpdate && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E11D48] text-white text-[10px] font-semibold shrink-0">
                              <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
                              <span>{newChapterDelta > 0 ? `+${newChapterDelta} ch` : 'Update'}</span>
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-[#A1A1AA] truncate flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>{STATUS_LABEL[meta?.status ?? ReadingStatus.PlanToRead]}</span>
                          <span aria-hidden="true" className="text-[#52525B]">·</span>
                          <span>{series.formatLabel}</span>
                          <span aria-hidden="true" className="text-[#52525B]">·</span>
                          <span className="font-mono tabular-nums">
                            {series.chapters.length} ch
                          </span>
                          {counts.isNovel && counts.words > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#52525B]">·</span>
                              <span className="font-mono tabular-nums text-[#71717A]">
                                {counts.words.toLocaleString()} words · ~{counts.pages.toLocaleString()} pp
                              </span>
                            </>
                          )}
                          {meta?.tags && meta.tags.length > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#52525B]">·</span>
                              <span className="text-[#71717A] truncate">
                                {meta.tags.join(', ')}
                              </span>
                            </>
                          )}
                        </p>

                        <div className="flex items-center gap-2.5 max-w-xs pt-0.5">
                          <div className="h-[2px] flex-1 bg-white/[0.1] overflow-hidden rounded-full">
                            <div
                              className="h-full bg-[#E11D48]"
                              style={{ width: `${status.pct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-[#71717A] shrink-0">
                            {status.pct}%
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0 ml-auto">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(series.id)}
                        aria-pressed={isFavorite}
                        aria-label={
                          isFavorite
                            ? `Remove ${series.title} from favorites`
                            : `Add ${series.title} to favorites`
                        }
                        title={isFavorite ? 'Unfavorite' : 'Mark as favorite'}
                        className={`p-2 rounded-md transition-colors cursor-pointer ${
                          isFavorite
                            ? 'bg-[#E11D48]/15 text-[#E11D48]'
                            : 'text-[#A1A1AA] hover:text-white hover:bg-[#27272A]'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${isFavorite ? 'fill-[#E11D48]' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleUpNext(series.id)}
                        aria-pressed={Boolean(meta?.upNext)}
                        aria-label={
                          meta?.upNext
                            ? `Remove ${series.title} from Up Next`
                            : `Add ${series.title} to Up Next`
                        }
                        title={meta?.upNext ? 'In Up Next queue' : 'Add to Up Next queue'}
                        className={`p-2 rounded-md transition-colors cursor-pointer ${
                          meta?.upNext
                            ? 'bg-[#E11D48]/15 text-[#FDA4AF]'
                            : 'text-[#A1A1AA] hover:text-white hover:bg-[#27272A]'
                        }`}
                      >
                        {meta?.upNext ? (
                          <ListChecks className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                        ) : (
                          <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenTracker(series)}
                        title={
                          tracker
                            ? `Linked to AniList: ${tracker.title}`
                            : 'Track updates on AniList'
                        }
                        aria-label={`Track ${series.title} on AniList`}
                        className={`p-2 rounded-md transition-colors cursor-pointer ${
                          tracker?.hasUpdate
                            ? 'bg-[#E11D48] text-white'
                            : tracker
                              ? 'text-[#FDA4AF] hover:text-white hover:bg-[#27272A]'
                              : 'text-[#A1A1AA] hover:text-white hover:bg-[#27272A]'
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditSeries(series)}
                        title="Edit status, tags, notes & cover"
                        aria-label={`Edit ${series.title}`}
                        className="p-2 rounded-md text-[#A1A1AA] hover:text-white hover:bg-[#27272A] transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {confirmDeleteCardId === series.id ? (
                        <div className="flex items-center gap-1 bg-[#0C0C0E] border border-[#E11D48]/50 rounded-md p-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSeries(series.id);
                              setConfirmDeleteCardId(null);
                            }}
                            className="px-2 py-1 text-[10px] font-semibold rounded bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCardId(null)}
                            className="px-1.5 py-1 text-[10px] text-[#A1A1AA] hover:text-white cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCardId(series.id)}
                          title="Delete series"
                          aria-label={`Delete ${series.title}`}
                          className="p-2 rounded-md text-[#A1A1AA] hover:text-white hover:bg-[#E11D48] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {(filteredSeries.length === 0 || safeShelfPage === totalShelfPages) && (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-dashed border-white/[0.18] hover:border-[#E11D48]/70 bg-[#141417]/70 px-4 py-3.5 transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <Upload className="w-5 h-5 text-[#A1A1AA] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F4F4F5]">Add to shelf</p>
                      <p className="text-xs text-[#71717A] truncate">
                        .cbz, .cbr, .pdf, .epub, .txt, .md, or folders. Reads ComicInfo.xml.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={onPickFiles}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#27272A] hover:bg-[#3F3F46] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Select files
                    </button>
                    <button
                      type="button"
                      onClick={onPickFolder}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Open image folder</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {filteredSeries.length === 0 && (
            <div className="py-10 text-center space-y-2 border border-white/[0.06] rounded-md bg-[#141417]/40">
              <p className="text-sm text-[#D4D4D8]">
                {mediaFilter === 'favorites'
                  ? 'No favorite series yet. Click the heart icon on any cover to mark it.'
                  : 'No series match your current filters.'}
              </p>
            </div>
          )}

          {filteredSeries.length > 0 && (
            <ChapterPaginationFooter
              page={safeShelfPage}
              totalPages={totalShelfPages}
              totalItems={filteredSeries.length}
              pageSize={shelfPerPage}
              itemLabel="series"
              onPageChange={setShelfPage}
            />
          )}
        </section>

        {/* Reading History on the Main Page */}
        <section className="space-y-4 border-t border-white/[0.08] pt-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                Reading History
              </h2>
              {historyRows.length > 0 && (
                <span className="text-xs font-mono tabular-nums text-[#71717A]">
                  ({historyRows.length})
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenStats}
                className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#141417] border border-white/[0.08] text-[11px] font-mono tabular-nums text-[#D4D4D8] hover:border-white/[0.18] transition-colors cursor-pointer"
                title="Edit daily and yearly reading goals"
              >
                <Target className="w-3 h-3 text-[#E11D48]" aria-hidden="true" />
                <span>
                  Today {todayReadingMinutes}/{readingGoals.dailyMinutes}m · Year{' '}
                  {totalCompletedChapters}/{readingGoals.yearlyChapters} ch
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenStats}
                className="text-xs text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
              >
                Full stats & history →
              </button>
            </div>
          </div>

          {historyRows.length === 0 ? (
            <p className="text-xs text-[#71717A] bg-[#141417]/60 border border-white/[0.07] rounded-md px-4 py-5">
              Your recent reading sessions will appear here automatically as you read.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {historyRows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  disabled={!row.canOpen}
                  onClick={() => {
                    if (!row.canOpen) return;
                    onOpenChapter(row.seriesId, row.chapterId, row.pageIndex, row.pageRatio);
                  }}
                  className="flex items-center gap-3 p-3 rounded-md bg-[#141417] hover:bg-[#1C1C21] border border-white/[0.07] hover:border-white/[0.16] text-left transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default group min-w-0"
                >
                  {row.coverUrl ? (
                    <img
                      src={row.coverUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-10 h-14 object-cover rounded shrink-0 bg-[#0C0C0E] border border-white/[0.06]"
                    />
                  ) : (
                    <div className="w-10 h-14 rounded shrink-0 bg-[#0C0C0E] border border-white/[0.06] flex items-center justify-center">
                      <BookOpen className="w-4 h-4 text-[#52525B]" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-semibold text-[#F4F4F5] group-hover:text-white truncate">
                      {row.seriesTitle}
                    </p>
                    <p className="text-[11px] text-[#A1A1AA] truncate">{row.chapterName}</p>
                    <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] font-mono tabular-nums text-[#71717A]">
                      <span className="truncate">{row.metaText}</span>
                      <span className="shrink-0">{formatRelativeTime(row.timestamp)}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Selected Series Overview & Chapter Index (with drag-to-reorder & append) */}
        {activeSeries && (
          <section className="space-y-6 border-t border-white/[0.08] pt-10">
            <div className="flex flex-col md:flex-row gap-5 items-start">
              <img
                src={activeSeries.coverUrl}
                alt={`${activeSeries.title} cover`}
                referrerPolicy="no-referrer"
                className="w-24 sm:w-28 aspect-[3/4] object-cover rounded-md border border-white/[0.08] bg-[#141417] shrink-0"
              />
              <div className="flex-1 min-w-0 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <h2 className="font-display text-2xl font-semibold tracking-tight text-white truncate">
                      {activeSeries.title}
                    </h2>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(activeSeries.id)}
                      aria-label="Toggle favorite"
                      className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                        seriesMetaMap[activeSeries.id]?.favorite
                          ? 'text-[#E11D48] bg-[#E11D48]/10'
                          : 'text-[#71717A] hover:text-white'
                      }`}
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          seriesMetaMap[activeSeries.id]?.favorite ? 'fill-[#E11D48]' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenOverview(activeSeries)}
                    className="text-xs font-medium text-[#FDA4AF] hover:text-white transition-colors cursor-pointer shrink-0"
                  >
                    Open full overview →
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A1A1AA]">
                  <span>{activeSeries.author}</span>
                  <span aria-hidden="true" className="text-[#52525B]">·</span>
                  <span>{activeSeries.formatLabel}</span>
                  <span aria-hidden="true" className="text-[#52525B]">·</span>
                  <span>
                    {STATUS_LABEL[seriesMetaMap[activeSeries.id]?.status ?? ReadingStatus.PlanToRead]}
                  </span>
                  <span aria-hidden="true" className="text-[#52525B]">·</span>
                  <span className="font-mono tabular-nums">
                    {activeSeries.chapters.length}{' '}
                    {activeSeries.chapters.length === 1 ? 'chapter' : 'chapters'}
                  </span>
                  {activeCounts?.isNovel && activeCounts.words > 0 && (
                    <>
                      <span aria-hidden="true" className="text-[#52525B]">·</span>
                      <span className="font-mono tabular-nums text-[#D4D4D8]">
                        {activeCounts.words.toLocaleString()} words · ~{activeCounts.pages.toLocaleString()} pp
                      </span>
                    </>
                  )}
                </div>

                <p className="text-sm text-[#D4D4D8] leading-relaxed max-w-[75ch]">
                  {activeSeries.description || 'No description added yet.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <h3 className="font-display text-lg font-semibold tracking-tight text-white">
                Chapters
              </h3>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={appendInputRef}
                  type="file"
                  multiple
                  accept=".cbz,.zip,.cbr,.rar,.pdf,.epub,.txt,.md,.markdown,image/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      onAppendChapters(activeSeries.id, e.target.files);
                    }
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const completedIds = activeProgress?.completedChapterIds ?? [];
                    const nextCh = activeSeries.chapters.find((c) => !completedIds.includes(c.id));
                    if (nextCh) onOpenChapter(activeSeries.id, nextCh.id, 0, 0);
                  }}
                  disabled={
                    activeSeries.chapters.length === 0 ||
                    activeSeries.chapters.every((c) =>
                      (activeProgress?.completedChapterIds ?? []).includes(c.id)
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default"
                >
                  <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Next Unread</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTracker(activeSeries)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    seriesMetaMap[activeSeries.id]?.tracker?.hasUpdate
                      ? 'bg-[#E11D48]/15 border-[#E11D48]/40 text-[#FDA4AF] hover:bg-[#E11D48]/25'
                      : 'text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border-white/[0.09]'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {seriesMetaMap[activeSeries.id]?.tracker?.hasUpdate
                      ? 'Update available'
                      : seriesMetaMap[activeSeries.id]?.tracker
                        ? 'Tracked on AniList'
                        : 'Track updates'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetAllChaptersRead(activeSeries.id, true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                  <span>All read</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetAllChaptersRead(activeSeries.id, false)}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer"
                >
                  All unread
                </button>
                <button
                  type="button"
                  onClick={() => appendInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add chapter</span>
                </button>
                <button
                  type="button"
                  onClick={() => onEditSeries(activeSeries)}
                  className="text-xs text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
                >
                  Edit series details →
                </button>
                {confirmDeleteActive ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteSeries(activeSeries.id);
                        setConfirmDeleteActive(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Confirm delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteActive(false)}
                      className="px-2 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteActive(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#FDA4AF] bg-[#141417] hover:bg-[#E11D48]/10 border border-white/[0.09] hover:border-[#E11D48]/40 rounded-md transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Delete series</span>
                  </button>
                )}
              </div>
            </div>

            {seriesMetaMap[activeSeries.id]?.notes && (
              <p className="text-xs text-[#A1A1AA] bg-[#141417] border border-white/[0.07] rounded-md px-4 py-3 leading-relaxed">
                {seriesMetaMap[activeSeries.id].notes}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-[#71717A]">
                Tip: drop chapter files directly onto this list or onto any series cover to add them. Drag rows to reorder.
              </p>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                <ChapterPageSizePicker
                  pageSize={chaptersPerPage}
                  onChange={(next) => {
                    setChaptersPerPage(next);
                    saveChapterPageSize(next);
                    setChapterPage(1);
                  }}
                />
                <div className="relative flex-1 sm:w-56 sm:flex-initial">
                  <Search
                    className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={chapterQuery}
                    onChange={(e) => setChapterQuery(e.target.value)}
                    placeholder="Filter chapters..."
                    className="w-full pl-8 pr-3 py-1 text-xs rounded-md bg-[#141417] border border-white/[0.09] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                  />
                </div>
              </div>
            </div>

            {(() => {
              const q = chapterQuery.trim().toLowerCase();
              const filteredActiveChapters = activeSeries.chapters
                .map((ch, idx) => ({ ch, idx }))
                .filter(({ ch }) => {
                  if (!q) return true;
                  return (
                    ch.name.toLowerCase().includes(q) ||
                    (ch.subtitle ?? '').toLowerCase().includes(q)
                  );
                });
              const totalChapterPages = Math.max(
                1,
                Math.ceil(filteredActiveChapters.length / chaptersPerPage)
              );
              const safeChapterPage = Math.min(chapterPage, totalChapterPages);
              const pageStart = (safeChapterPage - 1) * chaptersPerPage;
              const paginatedActiveChapters = filteredActiveChapters.slice(
                pageStart,
                pageStart + chaptersPerPage
              );

              return (
                <>
                  <div
                    onDragOver={(e) => {
                      if (dragChapterIdx !== null || !hasDraggedFiles(e.dataTransfer)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragging(false);
                      if (!isDraggingChapters) setIsDraggingChapters(true);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                      setIsDraggingChapters(false);
                    }}
                    onDrop={(e) => {
                      if (dragChapterIdx !== null || !hasDraggedFiles(e.dataTransfer)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingChapters(false);
                      setIsDragging(false);
                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        onAppendChapters(activeSeries.id, e.dataTransfer.files);
                      }
                    }}
                    className={`divide-y divide-white/[0.06] border-y rounded-md transition-colors ${
                      isDraggingChapters
                        ? 'border-2 border-dashed border-[#E11D48] bg-[#E11D48]/[0.06]'
                        : 'border-white/[0.06]'
                    }`}
                  >
                    {isDraggingChapters && (
                      <div className="px-4 py-3 text-center text-xs font-medium text-[#FDA4AF] flex items-center justify-center gap-2 pointer-events-none">
                        <Upload className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                        <span>Drop chapter files to add to {activeSeries.title}</span>
                      </div>
                    )}
                    {paginatedActiveChapters.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#71717A]">
                        No chapters match your filter.
                      </p>
                    ) : (
                      paginatedActiveChapters.map(({ ch: chapter, idx: index }) => {
                  const isCurrent = activeProgress?.chapterId === chapter.id;
                  const isCompleted = activeProgress?.completedChapterIds?.includes(chapter.id);
                  const isNovelCh = chapter.contentType === 'novel';
                  const comicPageCount =
                    chapter.pages.length > 0
                      ? chapter.pages.length
                      : (chapter.estimatedPages ?? 0);
                  const totalUnits = isNovelCh
                    ? chapter.blocks?.length ?? 1
                    : Math.max(1, comicPageCount);
                  const estMinutes = isNovelCh
                    ? Math.max(1, Math.round((chapter.wordCount ?? 0) / 230))
                    : comicPageCount > 0
                      ? Math.max(1, Math.round(comicPageCount * 0.6))
                      : 0;
                  const statusLabel = isCompleted
                    ? 'Completed'
                    : isCurrent
                      ? isNovelCh
                        ? `¶${(activeProgress?.pageIndex ?? 0) + 1} / ${totalUnits}`
                        : `Page ${(activeProgress?.pageIndex ?? 0) + 1} / ${totalUnits}`
                      : 'Unread';

                  const isDropTarget =
                    dropChapterIdx === index && dragChapterIdx !== null && dragChapterIdx !== index;

                  return (
                    <div
                      key={chapter.id}
                      draggable={renamingChapterId !== chapter.id}
                      onDragStart={(e) => {
                        setDragChapterIdx(index);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(index));
                      }}
                      onDragOver={(e) => {
                        if (dragChapterIdx === null) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDropChapterIdx(index);
                      }}
                      onDragLeave={() => {
                        if (dropChapterIdx === index) setDropChapterIdx(null);
                      }}
                      onDrop={(e) => {
                        if (dragChapterIdx === null) return;
                        e.preventDefault();
                        e.stopPropagation();
                        if (dragChapterIdx !== index) {
                          onReorderChapters(activeSeries.id, dragChapterIdx, index);
                        }
                        setDragChapterIdx(null);
                        setDropChapterIdx(null);
                      }}
                      onDragEnd={() => {
                        setDragChapterIdx(null);
                        setDropChapterIdx(null);
                      }}
                      className={`flex items-center gap-2 transition-colors ${
                        isDropTarget ? 'border-t-2 border-t-[#E11D48] bg-[#E11D48]/[0.06]' : ''
                      } ${dragChapterIdx === index ? 'opacity-50' : ''}`}
                    >
                      <span
                        className="p-2 text-[#52525B] hover:text-[#A1A1AA] cursor-grab active:cursor-grabbing shrink-0"
                        title="Drag to reorder"
                        aria-hidden="true"
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>
                      <button
                        type="button"
                        onClick={() => onToggleChapterRead(activeSeries.id, chapter.id)}
                        title={isCompleted ? 'Mark as unread' : 'Mark as completed'}
                        aria-label={isCompleted ? `Mark ${chapter.name} unread` : `Mark ${chapter.name} read`}
                        className={`p-1.5 rounded border transition-colors cursor-pointer shrink-0 ${
                          isCompleted
                            ? 'bg-[#E11D48]/15 border-[#E11D48]/50 text-[#E11D48]'
                            : 'bg-transparent border-white/[0.14] text-transparent hover:text-[#A1A1AA] hover:border-white/[0.3]'
                        }`}
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                      </button>

                      {renamingChapterId === chapter.id ? (
                        <form
                          className="flex-1 py-2.5 flex items-center gap-2 min-w-0"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const trimmed = renameDraft.trim();
                            if (trimmed) onRenameChapter(activeSeries.id, chapter.id, trimmed);
                            setRenamingChapterId(null);
                          }}
                        >
                          <input
                            type="text"
                            value={renameDraft}
                            autoFocus
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-1 text-xs rounded bg-[#0C0C0E] border border-[#E11D48] text-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="px-2.5 py-1 text-[11px] font-medium bg-[#E11D48] text-white rounded cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingChapterId(null)}
                            className="px-2 py-1 text-[11px] text-[#A1A1AA] hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenChapter(
                              activeSeries.id,
                              chapter.id,
                              isCurrent ? activeProgress?.pageIndex ?? 0 : 0,
                              isCurrent ? activeProgress?.pageRatio ?? 0 : 0
                            )
                          }
                          className="flex-1 py-3.5 pr-2 flex items-center justify-between gap-4 text-left hover:bg-white/[0.03] transition-colors cursor-pointer group min-w-0"
                        >
                          <div className="flex items-center gap-4 min-w-0">
                            <span className="text-xs font-mono tabular-nums text-[#71717A] w-6 shrink-0">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#F4F4F5] group-hover:text-white truncate">
                                {chapter.name}
                              </p>
                              <p className="text-xs text-[#71717A] font-mono tabular-nums">
                                {chapter.subtitle || ''}
                                {isNovelCh
                                  ? `${chapter.subtitle ? ' · ' : ''}${(
                                      chapter.wordCount ?? 0
                                    ).toLocaleString()}w · ~${estimateNovelPages(
                                      chapter.wordCount ?? 0
                                    )} pp`
                                  : comicPageCount > 0
                                    ? `${chapter.subtitle ? ' · ' : ''}${comicPageCount} ${
                                        comicPageCount === 1 ? 'page' : 'pages'
                                      }`
                                    : chapter.watchSource
                                      ? `${chapter.subtitle ? ' · ' : ''}On disk`
                                      : `${chapter.subtitle ? ' · ' : ''}0 pages`}
                                {estMinutes > 0 ? ` · ~${estMinutes} min` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-4 shrink-0">
                            <span
                              className={`text-xs font-mono tabular-nums ${
                                isCurrent
                                  ? 'text-[#E11D48]'
                                  : isCompleted
                                    ? 'text-[#A1A1AA]'
                                    : 'text-[#71717A]'
                              }`}
                            >
                              {statusLabel}
                            </span>
                            <ArrowRight
                              className="w-4 h-4 text-[#52525B] group-hover:text-white transition-colors"
                              aria-hidden="true"
                            />
                          </div>
                        </button>
                      )}

                      <div className="flex items-center gap-1 pr-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingChapterId(chapter.id);
                            setRenameDraft(chapter.name);
                            setConfirmDeleteChapterId(null);
                          }}
                          title="Rename chapter"
                          aria-label={`Rename ${chapter.name}`}
                          className="p-1.5 rounded text-[#71717A] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {confirmDeleteChapterId === chapter.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteChapter(activeSeries.id, chapter.id);
                                setConfirmDeleteChapterId(null);
                              }}
                              className="px-2 py-0.5 text-[10px] font-semibold rounded bg-[#E11D48] text-white cursor-pointer"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteChapterId(null)}
                              className="px-1.5 py-0.5 text-[10px] text-[#A1A1AA] hover:text-white cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteChapterId(chapter.id)}
                            title="Delete chapter"
                            aria-label={`Delete ${chapter.name}`}
                            className="p-1.5 rounded text-[#71717A] hover:text-[#FDA4AF] hover:bg-[#E11D48]/15 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
                    )}
                  </div>

                  <ChapterPaginationFooter
                    page={safeChapterPage}
                    totalPages={totalChapterPages}
                    totalItems={filteredActiveChapters.length}
                    pageSize={chaptersPerPage}
                    onPageChange={setChapterPage}
                  />
                </>
              );
            })()}
          </section>
        )}

        {/* Offline Storage Usage Meter */}
        <footer className="border-t border-white/[0.08] pt-6 pb-2 flex flex-wrap items-center justify-between gap-4 text-xs text-[#71717A]">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <HardDrive className="w-3.5 h-3.5 text-[#A1A1AA]" aria-hidden="true" />
              <span>
                Offline library:{' '}
                <span className="font-mono tabular-nums text-[#D4D4D8]">
                  {seriesList.length} {seriesList.length === 1 ? 'series' : 'series'}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenStorageExplorer}
              className="text-xs font-medium text-[#FDA4AF] hover:text-white transition-colors cursor-pointer"
            >
              Explore manga files →
            </button>
          </div>
          {storageInfo && (
            <div className="flex items-center gap-3 min-w-[200px]">
              <div className="h-1.5 w-28 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#E11D48]"
                  style={{
                    width: `${
                      storageInfo.quotaBytes > 0
                        ? Math.min(100, Math.max(2, (storageInfo.usageBytes / storageInfo.quotaBytes) * 100))
                        : 2
                    }%`,
                  }}
                />
              </div>
              <span className="font-mono tabular-nums text-[#A1A1AA]">
                {formatStorageGb(storageInfo.usageBytes)} used
                {storageInfo.quotaBytes > 0
                  ? ` of ${(storageInfo.quotaBytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
                  : ''}
              </span>
            </div>
          )}
        </footer>
      </div>
    </main>
  );
}
