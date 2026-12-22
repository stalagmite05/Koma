import { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  FileText,
  FolderOpen,
  FolderSync,
  HardDrive,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Chapter, Series } from '../types/reader';
import {
  getDesktopStoragePath,
  isDesktopApp,
  openDesktopFolderPath,
  openDesktopStorageFolder,
} from '../utils/desktopBridge';
import { getStoredSeriesSizeMap, loadChapterMedia } from '../utils/idbStore';
import type { WatchFolderEntry } from '../utils/watchFolders';

interface StorageExplorerModalProps {
  seriesList: Series[];
  watchFolders?: WatchFolderEntry[];
  isScanningWatch?: boolean;
  onAddWatchFolder?: () => void;
  onRemoveWatchFolder?: (folderId: string) => void;
  onScanWatchFolders?: (forceRootId?: string) => void;
  onOpenChapter: (seriesId: string, chapterId: string) => void;
  onDeleteSeries: (seriesId: string) => void;
  onPickFiles: () => void;
  onPickFolder: () => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatTotalGb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.00 GB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb < 0.01) return '< 0.01 GB';
  return `${gb.toFixed(2)} GB`;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'chapter';
}

async function exportChapterFile(seriesId: string, seriesTitle: string, chapter: Chapter): Promise<void> {
  let blocks = chapter.blocks;
  let pages = chapter.pages;
  let loadedUrls: string[] = [];

  if (
    pages.length === 0 &&
    !(blocks && blocks.length > 0) &&
    chapter.hasPersistedMedia
  ) {
    const media = await loadChapterMedia(seriesId, chapter.id);
    if (media) {
      pages = media.pages;
      blocks = media.blocks;
      loadedUrls = media.objectUrls;
    }
  }

  try {
    if (chapter.contentType === 'novel' && blocks) {
      const lines: string[] = [chapter.name, ''];
      for (const block of blocks) {
        if (block.type === 'heading') {
          lines.push(block.text, '');
        } else if (block.type === 'paragraph' || block.type === 'blockquote') {
          lines.push(block.runs.map((r) => r.text).join(''), '');
        } else if (block.type === 'divider') {
          lines.push('---', '');
        }
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeFilename(seriesTitle)} - ${sanitizeFilename(chapter.name)}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    const MAX_EXPORT_CBZ_BYTES = 300 * 1024 * 1024;
    let exportBytes = 0;
    const zip = new JSZip();
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      try {
        const res = await fetch(page.url);
        const blob = await res.blob();
        exportBytes += blob.size;
        if (exportBytes > MAX_EXPORT_CBZ_BYTES) {
          throw new Error('Chapter is too large to export safely as a single CBZ (max 300 MB).');
        }
        const extMatch = (page.name || '').match(/\.([a-z0-9]+)$/i);
        const mimeExt = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        const ext = extMatch ? extMatch[1] : mimeExt;
        const filename = `${String(i + 1).padStart(4, '0')}.${ext}`;
        zip.file(filename, blob);
      } catch (err) {
        if (err instanceof Error && err.message.includes('too large to export')) {
          throw err;
        }
        // Skip unreadable page
      }
      if ((i + 1) % 8 === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }
    const out = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(out);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(seriesTitle)} - ${sanitizeFilename(chapter.name)}.cbz`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } finally {
    loadedUrls.forEach((u) => URL.revokeObjectURL(u));
  }
}

export function StorageExplorerModal({
  seriesList,
  watchFolders = [],
  isScanningWatch = false,
  onAddWatchFolder,
  onRemoveWatchFolder,
  onScanWatchFolders,
  onOpenChapter,
  onDeleteSeries,
  onPickFiles,
  onPickFolder,
  onClose,
}: StorageExplorerModalProps) {
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportingChapterKey, setExportingChapterKey] = useState<string | null>(null);
  const [desktopPath, setDesktopPath] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [sizeData, setSizeData] = useState<{
    seriesBytes: Map<string, number>;
    chapterBytes: Map<string, number>;
    totalBytes: number;
  }>({
    seriesBytes: new Map(),
    chapterBytes: new Map(),
    totalBytes: 0,
  });
  const [quotaInfo, setQuotaInfo] = useState<{ usage: number; quota: number } | null>(null);

  const inDesktop = isDesktopApp();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    void getStoredSeriesSizeMap().then((res) => {
      if (active) setSizeData(res);
    });
    if (inDesktop) {
      void getDesktopStoragePath().then((p) => {
        if (active) setDesktopPath(p);
      });
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          if (active && est) {
            setQuotaInfo({ usage: est.usage ?? 0, quota: est.quota ?? 0 });
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [inDesktop, seriesList]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredSeries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return seriesList;
    return seriesList.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.chapters.some((c) => c.name.toLowerCase().includes(q))
    );
  }, [seriesList, query]);

  const totalChapters = seriesList.reduce((sum, s) => sum + s.chapters.length, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manga Files and Storage Explorer"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[88vh] bg-[#141417] border border-white/[0.12] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <HardDrive className="w-4 h-4 text-[#E11D48] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-white truncate">
                Manga Files &amp; Storage Explorer
              </h2>
              <p className="text-xs text-[#71717A] truncate">
                Inspect stored archives, export chapters back to disk, or remove unwanted series
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close storage explorer"
            className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Storage Location Banner */}
        <div className="px-6 py-4 border-b border-white/[0.08] bg-[#101013] space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-[#D4D4D8]">
                {inDesktop ? 'Desktop Library Folder (Windows AppData)' : 'Offline Browser Storage (IndexedDB)'}
              </p>
              <p className="text-xs font-mono text-[#A1A1AA] truncate">
                {inDesktop
                  ? desktopPath || 'AppData\\Roaming\\Koma'
                  : `${formatTotalGb(sizeData.totalBytes || quotaInfo?.usage || 0)} across ${seriesList.length} series (${totalChapters} chapters)`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {inDesktop && (
                <>
                  <button
                    type="button"
                    onClick={() => void openDesktopStorageFolder()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open Folder in Explorer</span>
                  </button>
                  {desktopPath && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(desktopPath);
                        setCopiedPath(true);
                        setTimeout(() => setCopiedPath(false), 1800);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
                    >
                      {copiedPath ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedPath ? 'Copied' : 'Copy Path'}</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPickFiles();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Files</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPickFolder();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Manga Folder</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter stored series or chapters..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-[#0C0C0E] border border-white/[0.09] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
              />
            </div>

            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[#A1A1AA]">
              <span>Stored: {formatTotalGb(sizeData.totalBytes)}</span>
              {quotaInfo && quotaInfo.quota > 0 && (
                <span>· Quota: {formatTotalGb(quotaInfo.quota)}</span>
              )}
            </div>
          </div>
        </div>

        {/* Series & Chapter Tree + Watched Folders */}
        <div className="flex-1 overflow-y-auto koma-scroll p-6 space-y-5">
          {onAddWatchFolder && (
            <section className="rounded-lg border border-white/[0.09] bg-[#101014] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <FolderSync className="w-4 h-4 text-[#E11D48] shrink-0" aria-hidden="true" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                      Auto-Watch Manga Folders
                    </h3>
                    {watchFolders.length > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#E11D48]/15 text-[#FDA4AF] border border-[#E11D48]/30">
                        {watchFolders.length} active
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#71717A]">
                    Select your main manga folder with a subfolder for each series — Koma automatically imports new series and chapters as they arrive.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {watchFolders.length > 0 && onScanWatchFolders && (
                    <button
                      type="button"
                      disabled={isScanningWatch}
                      onClick={() => onScanWatchFolders()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isScanningWatch ? 'animate-spin text-[#E11D48]' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{isScanningWatch ? 'Scanning…' : 'Scan Now'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onAddWatchFolder}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md cursor-pointer"
                  >
                    <FolderSync className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Watch Folder</span>
                  </button>
                </div>
              </div>

              {watchFolders.length > 0 && (
                <div className="divide-y divide-white/[0.06] rounded-md border border-white/[0.08] bg-[#0C0C0E]">
                  {watchFolders.map((folder) => (
                    <div
                      key={folder.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[#F4F4F5] truncate">{folder.name}</span>
                          {folder.needsPermission && (
                            <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Click Scan Now to grant access
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-[#71717A] truncate">
                          {folder.path || 'Browser folder watch (Chrome/Edge permission)'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {inDesktop && folder.path && (
                          <button
                            type="button"
                            onClick={() => void openDesktopFolderPath(folder.path!)}
                            className="px-2 py-1 rounded bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] text-[#D4D4D8] cursor-pointer"
                          >
                            Open
                          </button>
                        )}
                        {onScanWatchFolders && (
                          <button
                            type="button"
                            disabled={isScanningWatch}
                            onClick={() => onScanWatchFolders(folder.id)}
                            title="Re-scan all files in this folder"
                            className="px-2 py-1 rounded bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] text-[#D4D4D8] cursor-pointer disabled:opacity-50"
                          >
                            Rescan
                          </button>
                        )}
                        {onRemoveWatchFolder && (
                          <button
                            type="button"
                            onClick={() => onRemoveWatchFolder(folder.id)}
                            aria-label={`Remove watched folder ${folder.name}`}
                            className="p-1.5 rounded text-[#71717A] hover:text-[#FDA4AF] hover:bg-[#E11D48]/15 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <div className="space-y-2.5">
          {filteredSeries.length === 0 ? (
            <div className="py-12 text-center space-y-2 border border-dashed border-white/[0.1] rounded-lg bg-[#0C0C0E]/40">
              <p className="text-sm text-[#D4D4D8]">
                {seriesList.length === 0
                  ? 'No manga or light novels stored yet.'
                  : 'No stored series match your search.'}
              </p>
              <p className="text-xs text-[#71717A]">
                Import .cbz, .cbr, .pdf, .epub, .txt files or a manga folder from your PC to browse them here.
              </p>
            </div>
          ) : (
            filteredSeries.map((series) => {
              const isExpanded = expandedIds.has(series.id);
              const bytes = sizeData.seriesBytes.get(series.id) ?? 0;

              return (
                <div
                  key={series.id}
                  className="rounded-lg border border-white/[0.08] bg-[#0C0C0E]/75 overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-3 p-3">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(series.id)}
                      className="flex-1 flex items-center gap-3 text-left min-w-0 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-[#A1A1AA] shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#A1A1AA] shrink-0" aria-hidden="true" />
                      )}
                      {series.coverUrl ? (
                        <img
                          src={series.coverUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-9 h-12 object-cover rounded shrink-0 bg-[#141417] border border-white/[0.08]"
                        />
                      ) : (
                        <div className="w-9 h-12 rounded shrink-0 bg-[#141417] border border-white/[0.08] flex items-center justify-center">
                          <BookOpen className="w-4 h-4 text-[#52525B]" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate">{series.title}</p>
                        <p className="text-xs text-[#A1A1AA] font-mono tabular-nums truncate">
                          {series.formatLabel} · {series.chapters.length}{' '}
                          {series.chapters.length === 1 ? 'chapter' : 'chapters'} ·{' '}
                          {bytes > 0 ? formatBytes(bytes) : 'Metadata / tracked'}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {confirmDeleteId === series.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSeries(series.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2.5 py-1 text-xs font-semibold rounded bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(series.id)}
                          title={`Delete ${series.title}`}
                          aria-label={`Delete ${series.title}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-white/[0.09] text-[#A1A1AA] hover:text-[#FDA4AF] hover:border-[#E11D48]/40 hover:bg-[#E11D48]/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">Delete</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-white/[0.06] bg-[#111115] divide-y divide-white/[0.05]">
                      {series.chapters.length === 0 ? (
                        <p className="px-4 py-3 text-xs text-[#71717A]">
                          No local chapter files yet (tracked series). Drop .cbz/.pdf/.epub files onto this series in Library to attach chapters.
                        </p>
                      ) : (
                        series.chapters.map((ch) => {
                          const chBytes = sizeData.chapterBytes.get(`${series.id}:${ch.id}`) ?? 0;
                          const exportKey = `${series.id}:${ch.id}`;
                          const isExporting = exportingChapterKey === exportKey;
                          const isNovel = ch.contentType === 'novel';
                          return (
                            <div
                              key={ch.id}
                              className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-white/[0.02]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                {isNovel ? (
                                  <FileText className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" aria-hidden="true" />
                                ) : (
                                  <FileArchive className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" aria-hidden="true" />
                                )}
                                <div className="min-w-0">
                                  <p className="font-medium text-[#F4F4F5] truncate">{ch.name}</p>
                                  <p className="text-[11px] font-mono tabular-nums text-[#71717A]">
                                    {ch.sourceType.toUpperCase()} ·{' '}
                                    {isNovel
                                      ? `${(ch.wordCount ?? 0).toLocaleString()} words`
                                      : ch.pages.length > 0
                                      ? `${ch.pages.length} ${ch.pages.length === 1 ? 'page' : 'pages'}`
                                      : ch.estimatedPages
                                      ? `${ch.estimatedPages} ${ch.estimatedPages === 1 ? 'page' : 'pages'}`
                                      : 'On disk'}
                                    {chBytes > 0 ? ` · ${formatBytes(chBytes)}` : ''}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenChapter(series.id, ch.id);
                                  }}
                                  className="px-2.5 py-1 rounded bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] text-[#F4F4F5] font-medium cursor-pointer"
                                >
                                  Read
                                </button>
                                {!ch.watchSource && (
                                  <button
                                    type="button"
                                    disabled={isExporting}
                                    onClick={async () => {
                                      setExportingChapterKey(exportKey);
                                      try {
                                        await exportChapterFile(series.id, series.title, ch);
                                      } finally {
                                        setExportingChapterKey(null);
                                      }
                                    }}
                                    title={isNovel ? 'Save chapter as .txt' : 'Save chapter as .cbz'}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] text-[#D4D4D8] cursor-pointer disabled:opacity-50"
                                  >
                                    <Download className="w-3 h-3" aria-hidden="true" />
                                    <span>{isExporting ? 'Saving…' : isNovel ? '.txt' : '.cbz'}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
