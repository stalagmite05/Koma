import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  ArrowRight,
  Bookmark as BookmarkIcon,
  BookOpen,
  Check,
  CheckCheck,
  Download,
  FilePlus2,
  Heart,
  Link2,
  ListChecks,
  ListPlus,
  Pencil,
  RefreshCw,
  Search,
  SkipForward,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Bookmark,
  Highlight,
  ReadingProgress,
  ReadingStatus,
  Series,
  SeriesMeta,
} from '../types/reader';
import {
  estimateNovelPages,
  formatAniListStatus,
  getSeriesWordAndPageCounts,
} from '../utils/anilist';
import { exportHighlightsMarkdown } from '../utils/exportNotes';
import {
  ChapterPageSize,
  ChapterPageSizePicker,
  ChapterPaginationFooter,
  loadChapterPageSize,
  saveChapterPageSize,
} from './ChapterPaginationControls';

interface SeriesOverviewModalProps {
  series: Series;
  meta?: SeriesMeta;
  progress?: ReadingProgress;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  onOpenChapter: (seriesId: string, chapterId: string, pageIndex?: number, pageRatio?: number) => void;
  onToggleFavorite: (seriesId: string) => void;
  onToggleUpNext: (seriesId: string) => void;
  onEditSeries: (series: Series) => void;
  onOpenTracker: (series: Series) => void;
  onAppendChapters: (seriesId: string, files: FileList) => void;
  onToggleChapterRead: (seriesId: string, chapterId: string) => void;
  onSetAllChaptersRead: (seriesId: string, read: boolean) => void;
  onRenameChapter: (seriesId: string, chapterId: string, newName: string) => void;
  onDeleteChapter: (seriesId: string, chapterId: string) => void;
  onDeleteSeries: (seriesId: string) => void;
  onClose: () => void;
}

const STATUS_LABEL: Record<ReadingStatus, string> = {
  [ReadingStatus.Reading]: 'Reading',
  [ReadingStatus.PlanToRead]: 'Plan to Read',
  [ReadingStatus.Completed]: 'Completed',
  [ReadingStatus.OnHold]: 'On Hold',
};

export function SeriesOverviewModal({
  series,
  meta,
  progress,
  bookmarks,
  highlights,
  onOpenChapter,
  onToggleFavorite,
  onToggleUpNext,
  onEditSeries,
  onOpenTracker,
  onAppendChapters,
  onToggleChapterRead,
  onSetAllChaptersRead,
  onRenameChapter,
  onDeleteChapter,
  onDeleteSeries,
  onClose,
}: SeriesOverviewModalProps) {
  const appendInputRef = useRef<HTMLInputElement | null>(null);
  const [chapterQuery, setChapterQuery] = useState('');
  const [reverseOrder, setReverseOrder] = useState(false);
  const [chapterPage, setChapterPage] = useState(1);
  const [chaptersPerPage, setChaptersPerPage] = useState<ChapterPageSize>(() =>
    loadChapterPageSize()
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteSeries, setConfirmDeleteSeries] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    setChapterPage(1);
  }, [series.id, chapterQuery, reverseOrder]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (renamingId) {
          setRenamingId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, renamingId]);

  const seriesBookmarks = bookmarks.filter((b) => b.seriesId === series.id);
  const seriesHighlights = highlights.filter((h) => h.seriesId === series.id);
  const completedIds = progress?.completedChapterIds ?? [];
  const completedCount = series.chapters.filter((ch) => completedIds.includes(ch.id)).length;
  const pct =
    series.chapters.length > 0
      ? Math.round((completedCount / series.chapters.length) * 100)
      : 0;

  const counts = getSeriesWordAndPageCounts(series.chapters);
  const isFavorite = Boolean(meta?.favorite);
  const tracker = meta?.tracker;
  const rating = meta?.rating ?? 0;
  const statusLabel = STATUS_LABEL[meta?.status ?? ReadingStatus.PlanToRead];

  // Resolve resume target: bookmarked chapter's last read page > current progress > chapter 1
  const sortedBookmarks = [...seriesBookmarks].sort((a, b) => b.createdAt - a.createdAt);
  const latestBm = sortedBookmarks[0];
  const bmChapter = latestBm
    ? series.chapters.find((c) => c.id === latestBm.chapterId)
    : undefined;
  const resumeChapter =
    bmChapter ??
    series.chapters.find((c) => c.id === progress?.chapterId) ??
    series.chapters[0];
  const resumePageIndex =
    bmChapter && progress?.chapterId === bmChapter.id
      ? progress.pageIndex
      : bmChapter && latestBm
        ? latestBm.pageIndex
        : progress?.chapterId === resumeChapter?.id
          ? progress.pageIndex
          : 0;
  const resumePageRatio =
    bmChapter && progress?.chapterId === bmChapter.id
      ? progress.pageRatio
      : bmChapter && latestBm
        ? latestBm.pageRatio
        : progress?.chapterId === resumeChapter?.id
          ? progress.pageRatio
          : 0;
  const hasResume = Boolean(progress || latestBm);

  const nextUnreadChapter = series.chapters.find((c) => !completedIds.includes(c.id)) ?? null;

  const filteredChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    const indexed = series.chapters.map((ch, idx) => ({ ch, idx }));
    const matching = q
      ? indexed.filter(
          ({ ch }) =>
            ch.name.toLowerCase().includes(q) ||
            (ch.subtitle ?? '').toLowerCase().includes(q)
        )
      : indexed;
    return reverseOrder ? [...matching].reverse() : matching;
  }, [series.chapters, chapterQuery, reverseOrder]);

  const totalChapterPages = Math.max(1, Math.ceil(filteredChapters.length / chaptersPerPage));
  const safeChapterPage = Math.min(chapterPage, totalChapterPages);
  const paginatedChapters = useMemo(() => {
    const start = (safeChapterPage - 1) * chaptersPerPage;
    return filteredChapters.slice(start, start + chaptersPerPage);
  }, [filteredChapters, safeChapterPage, chaptersPerPage]);

  const hasFiles = (dt: DataTransfer) => Array.from(dt.types).includes('Files');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${series.title} overview`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onDragEnter={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current += 1;
        setIsDraggingFiles(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDraggingFiles(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = 0;
        setIsDraggingFiles(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onAppendChapters(series.id, e.dataTransfer.files);
        }
      }}
    >
      <input
        ref={appendInputRef}
        type="file"
        multiple
        accept=".cbz,.zip,.cbr,.rar,.pdf,.epub,.txt,.md,.markdown,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onAppendChapters(series.id, e.target.files);
          }
          e.target.value = '';
        }}
      />

      <div className="relative w-full max-w-4xl max-h-[88vh] bg-[#141417] border border-white/[0.1] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {isDraggingFiles && (
          <div className="absolute inset-0 z-30 bg-[#0C0C0E]/90 backdrop-blur-sm border-2 border-dashed border-[#E11D48] rounded-lg flex flex-col items-center justify-center gap-2 pointer-events-none px-6 text-center">
            <Upload className="w-8 h-8 text-[#E11D48]" aria-hidden="true" />
            <p className="font-display text-lg font-semibold text-white">
              Drop chapter files to add to {series.title}
            </p>
            <p className="text-xs text-[#A1A1AA]">
              Supports .cbz, .cbr, .pdf, .epub, .txt, .md, and images
            </p>
          </div>
        )}
        {/* Top bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2 text-xs text-[#A1A1AA] min-w-0">
            <span className="truncate">{series.formatLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#D4D4D8]">{statusLabel}</span>
            {rating > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-amber-400 font-mono tabular-nums">
                  <Star className="w-3 h-3 fill-amber-400" aria-hidden="true" />
                  {rating}/5
                </span>
              </>
            )}
            {tracker && (
              <>
                <span aria-hidden="true">·</span>
                <span className={tracker.hasUpdate ? 'text-[#FDA4AF] font-medium' : ''}>
                  AniList: {formatAniListStatus(tracker.status)}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close overview"
            className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto koma-scroll p-6 space-y-8">
          {/* Overview Header */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-start">
            <div className="sm:col-span-4 max-w-[220px] sm:max-w-none w-full mx-auto sm:mx-0">
              <div className="relative aspect-[3/4] rounded-md overflow-hidden bg-[#0C0C0E] border border-white/[0.08]">
                <img
                  src={series.coverUrl}
                  alt={`${series.title} cover`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                {tracker?.hasUpdate && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenTracker(series);
                    }}
                    className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-1 rounded bg-[#E11D48] text-white text-[10px] font-semibold shadow-md cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>Update available</span>
                  </button>
                )}
              </div>
            </div>

            <div className="sm:col-span-8 space-y-5 min-w-0">
              <div className="space-y-1.5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
                  {series.title}
                </h2>
                <p className="text-sm text-[#A1A1AA]">by {series.author}</p>
              </div>

              <p className="text-sm leading-relaxed text-[#D4D4D8] whitespace-pre-line">
                {series.description || 'No description added yet. Click Edit Details to add a synopsis.'}
              </p>

              {/* Tags & Collections */}
              {((meta?.collections && meta.collections.length > 0) ||
                (meta?.tags && meta.tags.length > 0)) && (
                <div className="flex flex-wrap gap-1.5">
                  {(meta?.collections ?? []).map((col) => (
                    <span
                      key={`col-${col}`}
                      className="px-2 py-0.5 text-[11px] rounded bg-[#E11D48]/12 border border-[#E11D48]/30 text-[#FDA4AF]"
                    >
                      {col}
                    </span>
                  ))}
                  {(meta?.tags ?? []).map((tag) => (
                    <span
                      key={`tag-${tag}`}
                      className="px-2 py-0.5 text-[11px] rounded bg-white/[0.06] border border-white/[0.08] text-[#D4D4D8]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Metrics row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div className="px-3 py-2.5 rounded-md bg-[#0C0C0E]/70 border border-white/[0.07]">
                  <p className="text-[11px] text-[#71717A]">Chapters</p>
                  <p className="text-sm font-mono tabular-nums font-semibold text-white">
                    {completedCount} / {series.chapters.length}
                  </p>
                </div>
                <div className="px-3 py-2.5 rounded-md bg-[#0C0C0E]/70 border border-white/[0.07]">
                  <p className="text-[11px] text-[#71717A]">
                    {counts.isNovel ? 'Est. Pages' : 'Total Pages'}
                  </p>
                  <p className="text-sm font-mono tabular-nums font-semibold text-white">
                    {counts.isNovel ? `~${counts.pages.toLocaleString()}` : counts.pages.toLocaleString()}
                  </p>
                </div>
                {counts.isNovel ? (
                  <div className="px-3 py-2.5 rounded-md bg-[#0C0C0E]/70 border border-white/[0.07]">
                    <p className="text-[11px] text-[#71717A]">Word Count</p>
                    <p className="text-sm font-mono tabular-nums font-semibold text-white">
                      {counts.words.toLocaleString()}
                    </p>
                  </div>
                ) : (
                  <div className="px-3 py-2.5 rounded-md bg-[#0C0C0E]/70 border border-white/[0.07]">
                    <p className="text-[11px] text-[#71717A]">Bookmarks</p>
                    <p className="text-sm font-mono tabular-nums font-semibold text-white">
                      {seriesBookmarks.length}
                    </p>
                  </div>
                )}
                <div className="px-3 py-2.5 rounded-md bg-[#0C0C0E]/70 border border-white/[0.07]">
                  <p className="text-[11px] text-[#71717A]">Progress</p>
                  <p className="text-sm font-mono tabular-nums font-semibold text-white">
                    {pct}%
                  </p>
                </div>
              </div>

              {/* Progress bar */}
              <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden rounded-full">
                <div
                  className="h-full bg-[#E11D48] transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {resumeChapter && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenChapter(series.id, resumeChapter.id, resumePageIndex, resumePageRatio);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{hasResume ? `Resume ${resumeChapter.name}` : 'Start Reading'}</span>
                  </button>
                )}

                {nextUnreadChapter && nextUnreadChapter.id !== resumeChapter?.id && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenChapter(series.id, nextUnreadChapter.id, 0, 0);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] hover:bg-[#27272A] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <SkipForward className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                    <span>Next Unread</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleFavorite(series.id)}
                  aria-pressed={isFavorite}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    isFavorite
                      ? 'bg-[#E11D48]/15 border-[#E11D48]/40 text-[#FDA4AF]'
                      : 'bg-[#1C1C21] border-white/[0.1] text-[#D4D4D8] hover:text-white hover:bg-[#27272A]'
                  }`}
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${isFavorite ? 'fill-[#E11D48] text-[#E11D48]' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isFavorite ? 'Favorited' : 'Favorite'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleUpNext(series.id)}
                  aria-pressed={Boolean(meta?.upNext)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    meta?.upNext
                      ? 'bg-[#E11D48]/15 border-[#E11D48]/40 text-[#FDA4AF]'
                      : 'bg-[#1C1C21] border-white/[0.1] text-[#D4D4D8] hover:text-white hover:bg-[#27272A]'
                  }`}
                >
                  {meta?.upNext ? (
                    <ListChecks className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                  ) : (
                    <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{meta?.upNext ? 'In Up Next' : 'Up Next'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenTracker(series);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    tracker?.hasUpdate
                      ? 'bg-[#E11D48]/15 border-[#E11D48]/40 text-[#FDA4AF]'
                      : 'bg-[#1C1C21] border-white/[0.1] text-[#D4D4D8] hover:text-white hover:bg-[#27272A]'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tracker ? 'AniList Tracker' : 'Track on AniList'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditSeries(series);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#D4D4D8] hover:text-white hover:bg-[#27272A] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit Details</span>
                </button>

                {(seriesHighlights.length > 0 || seriesBookmarks.length > 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      exportHighlightsMarkdown(seriesHighlights, seriesBookmarks, `${series.title} Notes`)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#D4D4D8] hover:text-white hover:bg-[#27272A] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Export Notes .md</span>
                  </button>
                )}

                {confirmDeleteSeries ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteSeries(series.id);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Confirm delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSeries(false)}
                      className="px-2.5 py-2 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSeries(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#A1A1AA] hover:text-[#FDA4AF] hover:border-[#E11D48]/40 hover:bg-[#E11D48]/10 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Delete Series</span>
                  </button>
                )}
              </div>

              {meta?.notes && (
                <div className="px-3.5 py-2.5 rounded-md bg-[#0C0C0E]/60 border border-white/[0.07] space-y-1">
                  <p className="text-[11px] font-medium text-[#A1A1AA]">Personal notes</p>
                  <p className="text-xs text-[#D4D4D8] leading-relaxed whitespace-pre-line">
                    {meta.notes}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Chapters List & Management */}
          <div className="space-y-3 border-t border-white/[0.08] pt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h3 className="font-display text-lg font-semibold text-white">Chapters</h3>
                <span className="text-xs font-mono tabular-nums text-[#71717A]">
                  ({series.chapters.length})
                </span>
                {counts.isNovel && seriesBookmarks.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#A1A1AA] ml-2">
                    <BookmarkIcon className="w-3 h-3 text-[#E11D48]" aria-hidden="true" />
                    {seriesBookmarks.length} saved
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSetAllChaptersRead(series.id, true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] rounded-md transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                  <span>Mark all read</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetAllChaptersRead(series.id, false)}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#A1A1AA] hover:text-white bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] rounded-md transition-colors cursor-pointer"
                >
                  Mark all unread
                </button>
                <button
                  type="button"
                  onClick={() => appendInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] rounded-md transition-colors cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add chapter</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => appendInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-dashed border-white/[0.14] hover:border-[#E11D48]/60 bg-[#0C0C0E]/60 hover:bg-[#E11D48]/[0.05] text-xs text-[#A1A1AA] hover:text-[#F4F4F5] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
              <span>Drop new chapter files anywhere here — or click to pick files</span>
            </button>

            {/* Chapter search, per-page selector & reverse sort */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search
                  className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={chapterQuery}
                  onChange={(e) => setChapterQuery(e.target.value)}
                  placeholder="Filter chapters..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-[#0C0C0E] border border-white/[0.09] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                />
              </div>
              <ChapterPageSizePicker
                pageSize={chaptersPerPage}
                onChange={(next) => {
                  setChaptersPerPage(next);
                  saveChapterPageSize(next);
                  setChapterPage(1);
                }}
              />
              <button
                type="button"
                onClick={() => setReverseOrder((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#0C0C0E] hover:bg-[#1C1C21] border border-white/[0.09] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowDownUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{reverseOrder ? 'Newest first' : 'Chapter order'}</span>
              </button>
            </div>

            <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
              {paginatedChapters.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#71717A]">
                  No chapters match your filter.
                </p>
              ) : (
                paginatedChapters.map(({ ch: chapter, idx: index }) => {
                  const isCurrent = progress?.chapterId === chapter.id;
                  const isCompleted = completedIds.includes(chapter.id);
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
                  const chWords = chapter.wordCount ?? 0;

                  return (
                    <div
                      key={chapter.id}
                      className="flex items-center gap-2 py-2 px-1 hover:bg-white/[0.03] transition-colors group"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleChapterRead(series.id, chapter.id)}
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

                      {renamingId === chapter.id ? (
                        <form
                          className="flex-1 flex items-center gap-2 min-w-0"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const trimmed = renameDraft.trim();
                            if (trimmed) onRenameChapter(series.id, chapter.id, trimmed);
                            setRenamingId(null);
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
                            className="px-2 py-1 text-[11px] font-medium bg-[#E11D48] text-white rounded cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="px-2 py-1 text-[11px] text-[#A1A1AA] hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenChapter(
                              series.id,
                              chapter.id,
                              isCurrent ? progress?.pageIndex ?? 0 : 0,
                              isCurrent ? progress?.pageRatio ?? 0 : 0
                            );
                          }}
                          className="flex-1 py-1.5 flex items-center justify-between gap-4 text-left cursor-pointer min-w-0"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-xs font-mono tabular-nums text-[#71717A] w-6 shrink-0">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#F4F4F5] group-hover:text-white truncate">
                                {chapter.name}
                              </p>
                              <p className="text-xs text-[#71717A] font-mono tabular-nums truncate">
                                {chapter.subtitle ? `${chapter.subtitle} · ` : ''}
                                {isNovelCh
                                  ? `${chWords.toLocaleString()}w · ~${estimateNovelPages(chWords)} pp`
                                  : comicPageCount > 0
                                    ? `${comicPageCount} ${comicPageCount === 1 ? 'page' : 'pages'}`
                                    : chapter.watchSource
                                      ? 'On disk'
                                      : '0 pages'}
                                {estMinutes > 0 ? ` · ~${estMinutes} min` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <span
                              className={`text-xs font-mono tabular-nums ${
                                isCompleted
                                  ? 'text-[#A1A1AA]'
                                  : isCurrent
                                    ? 'text-[#E11D48]'
                                    : 'text-[#71717A]'
                              }`}
                            >
                              {isCompleted
                                ? 'Completed'
                                : isCurrent
                                  ? isNovelCh
                                    ? `¶${(progress?.pageIndex ?? 0) + 1} / ${totalUnits}`
                                    : `Page ${(progress?.pageIndex ?? 0) + 1} / ${totalUnits}`
                                  : 'Unread'}
                            </span>
                            <ArrowRight
                              className="w-3.5 h-3.5 text-[#52525B] group-hover:text-white transition-colors"
                              aria-hidden="true"
                            />
                          </div>
                        </button>
                      )}

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(chapter.id);
                            setRenameDraft(chapter.name);
                            setConfirmDeleteId(null);
                          }}
                          title="Rename chapter"
                          aria-label={`Rename ${chapter.name}`}
                          className="p-1.5 rounded text-[#71717A] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                        </button>
                        {confirmDeleteId === chapter.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteChapter(series.id, chapter.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-0.5 text-[10px] font-semibold rounded bg-[#E11D48] text-white cursor-pointer"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 text-[10px] text-[#A1A1AA] hover:text-white cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(chapter.id)}
                            title="Delete chapter"
                            aria-label={`Delete ${chapter.name}`}
                            className="p-1.5 rounded text-[#71717A] hover:text-[#FDA4AF] hover:bg-[#E11D48]/15 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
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
              totalItems={filteredChapters.length}
              pageSize={chaptersPerPage}
              onPageChange={setChapterPage}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
