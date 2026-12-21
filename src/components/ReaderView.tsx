import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  Film,
  Keyboard,
  Maximize2,
  Minimize2,
  PanelLeft,
  Pause,
  Play,
  SlidersHorizontal,
  Trash2,
  ZoomIn,
} from 'lucide-react';
import { AmbientAudioPopover } from './AmbientAudioPopover';
import { ProgressSidebar } from './ProgressSidebar';
import {
  Bookmark,
  Chapter,
  ComicLayoutMode,
  DEFAULT_IMAGE_FILTERS,
  FIT_MODE_OPTIONS,
  FitMode,
  KeybindMap,
  ReaderCanvas,
  ReaderSettings,
  ReadingDirection,
  Series,
} from '../types/reader';

interface ReaderViewProps {
  series: Series;
  chapter: Chapter;
  bookmarks: Bookmark[];
  completedChapterIds: string[];
  settings: ReaderSettings;
  keybinds: KeybindMap;
  initialPageIndex: number;
  initialPageRatio: number;
  isChapterCompleted: boolean;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onProgressChange: (pageIndex: number, pageRatio: number) => void;
  onSelectChapter: (chapterId: string, pageIndex?: number, pageRatio?: number) => void;
  onToggleChapterComplete: (chapterId: string) => void;
  onMarkChapterComplete: (chapterId: string) => void;
  onAddBookmark: (pageIndex: number, pageRatio: number, label: string, thumbnailUrl?: string) => void;
  onDeleteBookmark: (bookmarkId: string) => void;
  onJumpBookmark: (bookmark: Bookmark) => void;
  onOpenShortcuts: () => void;
  onZenModeChange?: (zen: boolean) => void;
  onBackToLibrary: () => void;
}

interface PageLayoutRect {
  top: number;
  bottom: number;
  width: number;
  height: number;
}

function calcPageSize(
  imgW: number,
  imgH: number,
  availW: number,
  availH: number,
  settings: ReaderSettings
): { width: number; height: number } {
  const aspect = imgH / Math.max(1, imgW);
  let w: number;
  switch (settings.fitMode) {
    case FitMode.FitWidth:
      w = Math.max(80, availW);
      break;
    case FitMode.FitWidthClamped:
      w = Math.max(80, Math.min(availW, settings.maxClampWidth));
      break;
    case FitMode.FitHeight:
      w = Math.max(80, availH / aspect);
      break;
    case FitMode.Original:
      w = imgW;
      break;
    case FitMode.CustomZoom:
      w = Math.max(80, imgW * (settings.zoomPct / 100));
      break;
  }
  return { width: w, height: w * aspect };
}

/**
 * Computes spread groups (arrays of 1 or 2 page indices) for Double Page mode.
 * Keeps cover solo (when toggled), supports +1 offset to fix misaligned scans,
 * and keeps wide landscape spreads solo automatically.
 */
function buildSpreads(
  pages: Chapter['pages'],
  coverSingle: boolean,
  offset: 0 | 1
): number[][] {
  const spreads: number[][] = [];
  let i = 0;

  if (pages.length > 0 && coverSingle) {
    spreads.push([0]);
    i = 1;
  }
  if (offset === 1 && i < pages.length) {
    spreads.push([i]);
    i += 1;
  }

  while (i < pages.length) {
    const p = pages[i];
    const isWide = p.width > p.height * 1.15;
    if (isWide || i + 1 >= pages.length) {
      spreads.push([i]);
      i += 1;
      continue;
    }
    const next = pages[i + 1];
    if (next.width > next.height * 1.15) {
      spreads.push([i]);
      i += 1;
      continue;
    }
    spreads.push([i, i + 1]);
    i += 2;
  }
  return spreads;
}

function keyMatches(e: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  if (binding === ' ') return e.key === ' ';
  if (binding.length === 1) return e.key.toLowerCase() === binding.toLowerCase();
  return e.key === binding;
}

export function ReaderView({
  series,
  chapter,
  bookmarks,
  completedChapterIds,
  settings,
  keybinds,
  initialPageIndex,
  initialPageRatio,
  isChapterCompleted,
  onUpdateSettings,
  onProgressChange,
  onSelectChapter,
  onToggleChapterComplete,
  onMarkChapterComplete,
  onAddBookmark,
  onDeleteBookmark,
  onJumpBookmark,
  onOpenShortcuts,
  onZenModeChange,
  onBackToLibrary,
}: ReaderViewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1080, height: 760 });
  const [currentPage, setCurrentPage] = useState(
    Math.max(0, Math.min(chapter.pages.length - 1, initialPageIndex))
  );
  const [currentRatio, setCurrentRatio] = useState(initialPageRatio);
  const [scrollPct, setScrollPct] = useState(0);

  const [showDrawer, setShowDrawer] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'bookmarks' | 'toc'>('bookmarks');
  const [showSettings, setShowSettings] = useState(false);
  const [showFilmstrip, setShowFilmstrip] = useState(false);
  const [autoCropMsg, setAutoCropMsg] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const filmstripRef = useRef<HTMLDivElement | null>(null);
  const [zenHudVisible, setZenHudVisible] = useState(false);
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [showAllSeriesBookmarks, setShowAllSeriesBookmarks] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [autoScrolling, setAutoScrolling] = useState(false);
  const [shiftHeld, setShiftHeld] = useState(false);
  const [loupeState, setLoupeState] = useState<{
    visible: boolean;
    x: number;
    y: number;
    imgUrl: string;
    bgSizeX: number;
    bgSizeY: number;
    bgPosX: number;
    bgPosY: number;
  } | null>(null);

  const anchorRef = useRef<{ pageIndex: number; pageRatio: number }>({
    pageIndex: initialPageIndex,
    pageRatio: initialPageRatio,
  });
  const shouldRestoreAnchorRef = useRef(true);
  const zenHudTimerRef = useRef<number | null>(null);
  const autoCompletedRef = useRef<string | null>(null);

  useEffect(() => {
    autoCompletedRef.current = null;
  }, [chapter.id]);

  const markChapterDoneOnce = useCallback(() => {
    if (isChapterCompleted || autoCompletedRef.current === chapter.id) return;
    autoCompletedRef.current = chapter.id;
    onMarkChapterComplete(chapter.id);
  }, [isChapterCompleted, chapter.id, onMarkChapterComplete]);

  const chapterIndex = series.chapters.findIndex((c) => c.id === chapter.id);
  const prevChapter = chapterIndex > 0 ? series.chapters[chapterIndex - 1] : null;
  const nextChapter =
    chapterIndex >= 0 && chapterIndex + 1 < series.chapters.length
      ? series.chapters[chapterIndex + 1]
      : null;

  const isPaged = settings.comicLayout !== ComicLayoutMode.Vertical;
  const spreads = useMemo(
    () =>
      settings.comicLayout === ComicLayoutMode.Double
        ? buildSpreads(chapter.pages, settings.coverSinglePage, settings.spreadOffset)
        : chapter.pages.map((_, idx) => [idx]),
    [chapter.pages, settings.comicLayout, settings.coverSinglePage, settings.spreadOffset]
  );

  const activeSpreadIdx = useMemo(() => {
    const found = spreads.findIndex((s) => s.includes(currentPage));
    return found >= 0 ? found : 0;
  }, [spreads, currentPage]);

  const toggleZenMode = useCallback((next?: boolean) => {
    setFocusMode((prev) => {
      const target = typeof next === 'boolean' ? next : !prev;
      if (target) {
        document.documentElement.requestFullscreen?.().catch(() => {
          // Ignore if browser/iframe blocks fullscreen
        });
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {
          // Ignore
        });
      }
      return target;
    });
  }, []);

  useEffect(() => {
    onZenModeChange?.(focusMode);
    if (!focusMode) setZenHudVisible(false);
  }, [focusMode, onZenModeChange]);

  useEffect(() => {
    return () => {
      onZenModeChange?.(false);
      if (zenHudTimerRef.current) window.clearTimeout(zenHudTimerRef.current);
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    };
  }, [onZenModeChange]);

  useEffect(() => {
    const handleFsChange = () => {
      if (!document.fullscreenElement && focusMode) {
        setFocusMode(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, [focusMode]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setShiftHeld(false);
        setLoupeState(null);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Turn auto-scroll off when entering paged modes or reaching bottom
  useEffect(() => {
    if (isPaged && autoScrolling) setAutoScrolling(false);
  }, [isPaged, autoScrolling]);

  useEffect(() => {
    if (!autoScrolling || isPaged) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const el = scrollRef.current;
      if (!el) return;
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      const maxScroll = el.scrollHeight - el.clientHeight;
      if (el.scrollTop >= maxScroll - 1) {
        setAutoScrolling(false);
        return;
      }
      el.scrollTop += settings.autoScrollSpeed * dt;
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [autoScrolling, isPaged, settings.autoScrollSpeed]);

  // Observe viewport container size
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      setViewportSize({
        width: Math.max(240, el.clientWidth),
        height: Math.max(240, el.clientHeight),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [showDrawer, focusMode, settings.comicLayout]);

  useEffect(() => {
    const clampedPage = Math.max(0, Math.min(chapter.pages.length - 1, initialPageIndex));
    const clampedRatio = Math.max(0, Math.min(1, initialPageRatio));
    anchorRef.current = { pageIndex: clampedPage, pageRatio: clampedRatio };
    setCurrentPage(clampedPage);
    setCurrentRatio(clampedRatio);
    shouldRestoreAnchorRef.current = true;
    setAutoScrolling(false);
  }, [chapter.id, chapter.pages.length, initialPageIndex, initialPageRatio]);

  // Precompute vertical layout rects
  const horizontalPad = settings.fitMode === FitMode.FitWidth ? 0 : 24;
  const layout = useMemo<PageLayoutRect[]>(() => {
    const availW = Math.max(120, viewportSize.width - horizontalPad * 2);
    const availH = Math.max(160, viewportSize.height - 24);
    let yCursor = 0;
    return chapter.pages.map((page) => {
      const size = calcPageSize(page.width, page.height, availW, availH, settings);
      const rect: PageLayoutRect = {
        top: yCursor,
        bottom: yCursor + size.height,
        width: size.width,
        height: size.height,
      };
      yCursor += size.height + settings.pageGap;
      return rect;
    });
  }, [chapter.pages, viewportSize.width, viewportSize.height, horizontalPad, settings]);

  // Restore scroll position in vertical mode
  useLayoutEffect(() => {
    if (isPaged) return;
    const el = scrollRef.current;
    if (!el || layout.length === 0) return;

    if (shouldRestoreAnchorRef.current) {
      const { pageIndex, pageRatio } = anchorRef.current;
      const rect = layout[Math.min(pageIndex, layout.length - 1)];
      if (rect) {
        el.scrollTop = Math.max(0, rect.top + pageRatio * rect.height);
      }
      shouldRestoreAnchorRef.current = false;
    }
  }, [layout, isPaged]);

  const handleScroll = useCallback(() => {
    if (isPaged) return;
    const el = scrollRef.current;
    if (!el || layout.length === 0) return;

    const topY = el.scrollTop;
    const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
    setScrollPct(Math.min(100, Math.max(0, (topY / maxScroll) * 100)));

    let activeIdx = 0;
    let ratio = 0;
    for (let i = 0; i < layout.length; i++) {
      const rect = layout[i];
      if (rect.bottom + settings.pageGap * 0.5 >= topY) {
        activeIdx = i;
        ratio = Math.max(0, Math.min(1, (topY - rect.top) / Math.max(1, rect.height)));
        break;
      }
      activeIdx = i;
      ratio = 1;
    }

    anchorRef.current = { pageIndex: activeIdx, pageRatio: ratio };
    setCurrentPage(activeIdx);
    setCurrentRatio(ratio);
    onProgressChange(activeIdx, ratio);

    const rawMaxScroll = el.scrollHeight - el.clientHeight;
    if (
      (rawMaxScroll > 0 && topY >= rawMaxScroll - 48) ||
      (activeIdx === layout.length - 1 && ratio >= 0.96)
    ) {
      markChapterDoneOnce();
    }
  }, [isPaged, layout, settings.pageGap, onProgressChange, markChapterDoneOnce]);

  const stepSpread = useCallback(
    (delta: 1 | -1) => {
      const nextSpreadIdx = activeSpreadIdx + delta;
      if (nextSpreadIdx < 0) {
        if (prevChapter) {
          onSelectChapter(
            prevChapter.id,
            prevChapter.pages.length > 0 ? prevChapter.pages.length - 1 : -1,
            0
          );
        }
        return;
      }
      if (nextSpreadIdx >= spreads.length) {
        if (nextChapter) {
          markChapterDoneOnce();
          onSelectChapter(nextChapter.id, 0, 0);
        }
        return;
      }
      const nextPage = spreads[nextSpreadIdx][0];
      anchorRef.current = { pageIndex: nextPage, pageRatio: 0 };
      setCurrentPage(nextPage);
      setCurrentRatio(0);
      setScrollPct(((nextSpreadIdx + 1) / Math.max(1, spreads.length)) * 100);
      onProgressChange(nextPage, 0);
    },
    [
      activeSpreadIdx,
      spreads,
      prevChapter,
      nextChapter,
      onSelectChapter,
      markChapterDoneOnce,
      onProgressChange,
    ]
  );

  // Sync progress bar in paged modes & auto-complete on final spread
  useEffect(() => {
    if (!isPaged) return;
    setScrollPct(((activeSpreadIdx + 1) / Math.max(1, spreads.length)) * 100);
    if (spreads.length > 0 && activeSpreadIdx >= spreads.length - 1) {
      markChapterDoneOnce();
    }
  }, [isPaged, activeSpreadIdx, spreads.length, markChapterDoneOnce]);

  // Auto-complete very short vertical chapters that fit without scrolling
  useEffect(() => {
    if (isPaged || layout.length === 0) return;
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight <= el.clientHeight + 48) {
      markChapterDoneOnce();
    }
  }, [isPaged, layout.length, chapter.id, markChapterDoneOnce]);

  // Keep active page visible in thumbnail filmstrip
  useEffect(() => {
    if (!showFilmstrip || !filmstripRef.current) return;
    const thumb = filmstripRef.current.querySelector<HTMLButtonElement>(
      `[data-thumb-idx="${currentPage}"]`
    );
    thumb?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [showFilmstrip, currentPage]);

  const jumpToPage = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(chapter.pages.length - 1, targetIdx));
      anchorRef.current = { pageIndex: clamped, pageRatio: 0 };
      setCurrentPage(clamped);
      setCurrentRatio(0);
      onProgressChange(clamped, 0);
      if (!isPaged && scrollRef.current && layout[clamped]) {
        scrollRef.current.scrollTo({ top: Math.max(0, layout[clamped].top), behavior: 'smooth' });
      }
    },
    [chapter.pages.length, isPaged, layout, onProgressChange]
  );

  const handleSmartAutoCrop = useCallback(() => {
    const page = chapter.pages[currentPage];
    if (!page) return;
    setAutoCropMsg('Analyzing margins…');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = Math.min(200, img.naturalWidth || 200);
        const h = Math.max(40, Math.round(((img.naturalHeight || 280) / (img.naturalWidth || 200)) * w));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setAutoCropMsg('Canvas unavailable');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const isUniformCol = (x: number): boolean => {
          let lightCount = 0;
          let darkCount = 0;
          const samples = Math.min(h, 48);
          const step = Math.max(1, Math.floor(h / samples));
          let total = 0;
          for (let y = 0; y < h; y += step) {
            const idx = (y * w + x) * 4;
            const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
            if (lum > 240) lightCount += 1;
            else if (lum < 18) darkCount += 1;
            total += 1;
          }
          return lightCount / total > 0.94 || darkCount / total > 0.94;
        };
        let left = 0;
        const maxTrimCols = Math.floor(w * 0.12);
        while (left < maxTrimCols && isUniformCol(left)) left += 1;
        let right = 0;
        while (right < maxTrimCols && isUniformCol(w - 1 - right)) right += 1;
        const pct = Math.min(12, Math.round((Math.min(left, right) / w) * 100));
        const currentFilters = settings.imageFilters ?? DEFAULT_IMAGE_FILTERS;
        onUpdateSettings({ imageFilters: { ...currentFilters, marginTrimPct: pct } });
        setAutoCropMsg(pct > 0 ? `Trimmed ${pct}% side margins` : 'No blank borders detected');
      } catch {
        setAutoCropMsg('Cannot auto-crop external image (CORS)');
      }
    };
    img.onerror = () => setAutoCropMsg('Cannot analyze this image source');
    img.src = page.url;
  }, [chapter.pages, currentPage, settings.imageFilters, onUpdateSettings]);

  const handleFitModeChange = useCallback(
    (mode: FitMode) => {
      shouldRestoreAnchorRef.current = true;
      onUpdateSettings({ fitMode: mode });
    },
    [onUpdateSettings]
  );

  const handleAddBookmarkHere = useCallback(() => {
    const page = chapter.pages[currentPage];
    const cleanLabel =
      bookmarkNote.trim() || `${chapter.name.split('—')[0].trim()} · Page ${currentPage + 1}`;
    onAddBookmark(currentPage, currentRatio, cleanLabel, page?.url);
    setBookmarkNote('');
  }, [bookmarkNote, chapter, currentPage, currentRatio, onAddBookmark]);

  // Keyboard shortcuts (fully remappable via keybinds)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === '1') handleFitModeChange(FitMode.FitWidth);
      else if (e.key === '2') handleFitModeChange(FitMode.FitWidthClamped);
      else if (e.key === '3') handleFitModeChange(FitMode.FitHeight);
      else if (e.key === '4') handleFitModeChange(FitMode.Original);
      else if (e.key === '5') handleFitModeChange(FitMode.CustomZoom);
      else if (keyMatches(e, keybinds.addBookmark)) {
        e.preventDefault();
        handleAddBookmarkHere();
      } else if (keyMatches(e, keybinds.toggleZen)) {
        e.preventDefault();
        toggleZenMode();
      } else if (keyMatches(e, keybinds.toggleAutoScroll) && !isPaged) {
        e.preventDefault();
        setAutoScrolling((prev) => !prev);
      } else if (keyMatches(e, keybinds.toggleSpreadOffset) && settings.comicLayout === ComicLayoutMode.Double) {
        e.preventDefault();
        onUpdateSettings({ spreadOffset: settings.spreadOffset === 0 ? 1 : 0 });
      } else if (keyMatches(e, keybinds.toggleLoupe)) {
        e.preventDefault();
        onUpdateSettings({ loupeEnabled: !settings.loupeEnabled });
        setLoupeState(null);
      } else if (keyMatches(e, keybinds.showHelp)) {
        e.preventDefault();
        onOpenShortcuts();
      } else if (keyMatches(e, keybinds.prevPage) && isPaged) {
        e.preventDefault();
        stepSpread(settings.readingDirection === ReadingDirection.RTL ? 1 : -1);
      } else if (keyMatches(e, keybinds.nextPage) && isPaged) {
        e.preventDefault();
        stepSpread(settings.readingDirection === ReadingDirection.RTL ? -1 : 1);
      } else if (e.key === 'Escape' && focusMode) {
        toggleZenMode(false);
      } else if (e.key === '[' && prevChapter) {
        onSelectChapter(prevChapter.id, 0, 0);
      } else if (e.key === ']' && nextChapter) {
        onSelectChapter(nextChapter.id, 0, 0);
      } else if (e.key.toLowerCase() === 'j' && !isPaged && scrollRef.current) {
        scrollRef.current.scrollBy({ top: 340, behavior: 'smooth' });
      } else if (e.key.toLowerCase() === 'k' && !isPaged && scrollRef.current) {
        scrollRef.current.scrollBy({ top: -340, behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleFitModeChange,
    handleAddBookmarkHere,
    toggleZenMode,
    isPaged,
    stepSpread,
    settings.readingDirection,
    settings.comicLayout,
    settings.spreadOffset,
    settings.loupeEnabled,
    onUpdateSettings,
    onOpenShortcuts,
    keybinds,
    focusMode,
    prevChapter,
    nextChapter,
    onSelectChapter,
  ]);

  const visibleBookmarks = showAllSeriesBookmarks
    ? bookmarks
    : bookmarks.filter((b) => b.seriesId === series.id);

  const canvasBgClass =
    settings.canvas === ReaderCanvas.Paper
      ? 'bg-[#ECEAE4]'
      : settings.canvas === ReaderCanvas.Slate
        ? 'bg-[#1A1C20]'
        : 'bg-[#09090B]';

  const filters = settings.imageFilters ?? DEFAULT_IMAGE_FILTERS;
  const imageFilterCss = `brightness(${filters.brightness}%) contrast(${filters.contrast}%) sepia(${filters.sepia}%) ${
    filters.invert ? 'invert(1)' : ''
  }`.trim();
  const imageClipCss =
    filters.marginTrimPct > 0
      ? `inset(0 ${filters.marginTrimPct}% 0 ${filters.marginTrimPct}%)`
      : undefined;
  const hasCustomFilters =
    filters.brightness !== 100 ||
    filters.contrast !== 100 ||
    filters.sepia !== 0 ||
    filters.invert ||
    filters.marginTrimPct !== 0;

  const loupeActive = settings.loupeEnabled || shiftHeld;
  const estMinutesLeft = Math.max(1, Math.round((chapter.pages.length - currentPage) * 0.6));

  const handleImageLoupeMove = (e: React.MouseEvent<HTMLImageElement>, imgUrl: string) => {
    if (!loupeActive) {
      if (loupeState) setLoupeState(null);
      return;
    }
    const img = e.currentTarget;
    const rect = img.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const relY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const lensRadius = 96;
    const zoom = settings.loupeZoom || 2.2;
    setLoupeState({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      imgUrl,
      bgSizeX: rect.width * zoom,
      bgSizeY: rect.height * zoom,
      bgPosX: -(relX * zoom - lensRadius),
      bgPosY: -(relY * zoom - lensRadius),
    });
  };

  const handleZenMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!focusMode) return;
    const nearEdge = e.clientY < 76 || e.clientY > window.innerHeight - 92;
    if (nearEdge) {
      setZenHudVisible(true);
      if (zenHudTimerRef.current) window.clearTimeout(zenHudTimerRef.current);
      zenHudTimerRef.current = window.setTimeout(() => setZenHudVisible(false), 2600);
    }
  };

  const currentSpreadPages = spreads[activeSpreadIdx] ?? [0];
  const displaySpreadPages =
    settings.readingDirection === ReadingDirection.RTL && currentSpreadPages.length === 2
      ? [...currentSpreadPages].reverse()
      : currentSpreadPages;

  return (
    <div
      className="flex-1 flex flex-col min-h-0 relative"
      onMouseMove={handleZenMouseMove}
    >
      {/* Slim reading progress hairline */}
      <div className="h-[2px] w-full bg-white/[0.06] shrink-0">
        <div
          className="h-full bg-[#E11D48] transition-[width] duration-100"
          style={{ width: `${scrollPct}%` }}
        />
      </div>

      {/* Reader Toolbar */}
      {!focusMode && (
        <div className="shrink-0 border-b border-white/[0.08] bg-[#111114] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 z-20">
          {/* Left: Back + Chapter selector */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToLibrary}
              className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer shrink-0"
              title="Back to Library"
              aria-label="Back to Library"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  showProgressSidebar: !(settings.showProgressSidebar ?? true),
                })
              }
              title="Toggle progress sidebar"
              aria-label="Toggle progress sidebar"
              aria-pressed={settings.showProgressSidebar ?? true}
              className={`hidden md:inline-flex p-1.5 rounded-md transition-colors cursor-pointer shrink-0 ${
                (settings.showProgressSidebar ?? true)
                  ? 'bg-[#E11D48]/15 text-[#FDA4AF]'
                  : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              <PanelLeft className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                disabled={!prevChapter}
                onClick={() => prevChapter && onSelectChapter(prevChapter.id, 0, 0)}
                className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.07] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                title="Previous chapter ([)"
                aria-label="Previous chapter"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>

              <select
                aria-label="Select chapter"
                value={chapter.id}
                onChange={(e) => onSelectChapter(e.target.value, 0, 0)}
                className="bg-[#18181B] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs font-medium text-[#F4F4F5] max-w-[190px] truncate cursor-pointer focus:outline-none focus:border-[#E11D48]"
              >
                {series.chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!nextChapter}
                onClick={() => nextChapter && onSelectChapter(nextChapter.id, 0, 0)}
                className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.07] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                title="Next chapter (])"
                aria-label="Next chapter"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Center: Layout Mode (Vertical / Single / Double) + RTL + Fit Mode */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Page layout mode"
              className="flex items-center gap-0.5 p-0.5 bg-[#1A1A1F] border border-white/[0.07] rounded-md"
            >
              {(
                [
                  { id: ComicLayoutMode.Vertical, label: 'Scroll' },
                  { id: ComicLayoutMode.Single, label: 'Single' },
                  { id: ComicLayoutMode.Double, label: 'Spread' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    shouldRestoreAnchorRef.current = true;
                    onUpdateSettings({ comicLayout: opt.id });
                  }}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    settings.comicLayout === opt.id
                      ? 'bg-white/[0.15] text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {isPaged && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      readingDirection:
                        settings.readingDirection === ReadingDirection.RTL
                          ? ReadingDirection.LTR
                          : ReadingDirection.RTL,
                    })
                  }
                  title="Toggle reading direction (Manga RTL vs Comic LTR)"
                  className="px-2.5 py-1.5 text-xs font-mono font-medium rounded-md bg-[#1A1A1F] border border-white/[0.07] text-[#F4F4F5] hover:border-[#E11D48] transition-colors cursor-pointer"
                >
                  {settings.readingDirection === ReadingDirection.RTL ? 'RTL' : 'LTR'}
                </button>
                {settings.comicLayout === ComicLayoutMode.Double && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ spreadOffset: settings.spreadOffset === 0 ? 1 : 0 })
                    }
                    title="Shift two-page spread pairing by +1 page (O)"
                    className={`px-2 py-1.5 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer ${
                      settings.spreadOffset === 1
                        ? 'bg-[#E11D48] border-[#E11D48] text-white'
                        : 'bg-[#1A1A1F] border-white/[0.07] text-[#D4D4D8] hover:border-[#E11D48]'
                    }`}
                  >
                    {settings.spreadOffset === 1 ? '+1' : '0'}
                  </button>
                )}
              </div>
            )}

            {!isPaged && (
              <div
                role="group"
                aria-label="Fit mode"
                className="flex items-center gap-0.5 p-0.5 bg-[#1A1A1F] border border-white/[0.07] rounded-md"
              >
                {FIT_MODE_OPTIONS.map((opt) => {
                  const active = settings.fitMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleFitModeChange(opt.id)}
                      title={`${opt.label} (${opt.shortcut})`}
                      className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#E11D48] text-white'
                          : 'text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {opt.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}

            {!isPaged && settings.fitMode === FitMode.FitWidthClamped && (
              <label className="hidden xl:flex items-center gap-2 text-xs text-[#A1A1AA] whitespace-nowrap">
                <input
                  type="range"
                  min={480}
                  max={1600}
                  step={20}
                  value={settings.maxClampWidth}
                  onChange={(e) => {
                    shouldRestoreAnchorRef.current = true;
                    onUpdateSettings({ maxClampWidth: Number(e.target.value) });
                  }}
                  className="koma-range w-20"
                  aria-label="Max page width"
                />
                <span className="font-mono tabular-nums text-[#F4F4F5] w-12">
                  {settings.maxClampWidth}px
                </span>
              </label>
            )}

            {!isPaged && settings.fitMode === FitMode.CustomZoom && (
              <label className="hidden xl:flex items-center gap-2 text-xs text-[#A1A1AA] whitespace-nowrap">
                <input
                  type="range"
                  min={25}
                  max={250}
                  step={5}
                  value={settings.zoomPct}
                  onChange={(e) => {
                    shouldRestoreAnchorRef.current = true;
                    onUpdateSettings({ zoomPct: Number(e.target.value) });
                  }}
                  className="koma-range w-20"
                  aria-label="Custom zoom percentage"
                />
                <span className="font-mono tabular-nums text-[#F4F4F5] w-10">
                  {settings.zoomPct}%
                </span>
              </label>
            )}
          </div>

          {/* Right: Auto-scroll + Page readout + Settings + Drawer + Focus */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!isPaged && (
              <button
                type="button"
                onClick={() => setAutoScrolling((prev) => !prev)}
                title={autoScrolling ? 'Pause auto-scroll (Space)' : 'Start auto-scroll (Space)'}
                aria-label={autoScrolling ? 'Pause auto-scroll' : 'Start auto-scroll'}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  autoScrolling
                    ? 'bg-[#E11D48] text-white'
                    : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
                }`}
              >
                {autoScrolling ? (
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onUpdateSettings({ loupeEnabled: !settings.loupeEnabled });
                setLoupeState(null);
              }}
              title="Toggle zoom loupe (Z or hold Shift)"
              aria-label="Toggle zoom loupe"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                settings.loupeEnabled
                  ? 'bg-[#E11D48] text-white'
                  : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              <ZoomIn className="w-4 h-4" aria-hidden="true" />
            </button>

            <span className="text-xs font-mono tabular-nums text-[#D4D4D8] px-1.5 whitespace-nowrap">
              {String(currentPage + 1).padStart(2, '0')} /{' '}
              {String(chapter.pages.length).padStart(2, '0')}
            </span>
            <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-[#71717A] pr-1 whitespace-nowrap">
              ~{estMinutesLeft}m
            </span>

            <button
              type="button"
              onClick={() => setShowFilmstrip((prev) => !prev)}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                showFilmstrip
                  ? 'bg-[#E11D48]/15 text-[#FDA4AF] hover:bg-[#E11D48]/25'
                  : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
              }`}
              title="Toggle thumbnail filmstrip"
              aria-label="Toggle thumbnail filmstrip"
              aria-pressed={showFilmstrip}
            >
              <Film className="w-4 h-4" aria-hidden="true" />
            </button>

            <AmbientAudioPopover />

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowSettings((prev) => !prev)}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  showSettings || hasCustomFilters
                    ? 'bg-white/[0.12] text-white'
                    : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
                }`}
                title="Display & scan filter settings"
                aria-label="Display settings"
              >
                <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              </button>

              {showSettings && (
                <div className="absolute right-0 top-10 w-72 max-h-[80vh] overflow-y-auto koma-scroll bg-[#161619] border border-white/[0.12] rounded-lg p-4 shadow-2xl z-40 space-y-4">
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#A1A1AA]">Page gap</p>
                    <div className="grid grid-cols-3 gap-1">
                      {[
                        { label: '0px', val: 0 },
                        { label: '10px', val: 10 },
                        { label: '24px', val: 24 },
                      ].map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() => {
                            shouldRestoreAnchorRef.current = true;
                            onUpdateSettings({ pageGap: opt.val });
                          }}
                          className={`py-1.5 text-xs font-mono rounded transition-colors cursor-pointer ${
                            settings.pageGap === opt.val
                              ? 'bg-[#E11D48] text-white'
                              : 'bg-[#222227] text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#A1A1AA]">Backdrop</p>
                    <div className="grid grid-cols-3 gap-1">
                      {[
                        { id: ReaderCanvas.Obsidian, label: 'Obsidian' },
                        { id: ReaderCanvas.Slate, label: 'Slate' },
                        { id: ReaderCanvas.Paper, label: 'Paper' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ canvas: opt.id })}
                          className={`py-1.5 text-xs rounded transition-colors cursor-pointer ${
                            settings.canvas === opt.id
                              ? 'bg-[#E11D48] text-white'
                              : 'bg-[#222227] text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#A1A1AA]">Auto-scroll speed</span>
                      <span className="font-mono tabular-nums text-[#F4F4F5]">
                        {settings.autoScrollSpeed} px/s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={240}
                      step={5}
                      value={settings.autoScrollSpeed}
                      onChange={(e) =>
                        onUpdateSettings({ autoScrollSpeed: Number(e.target.value) })
                      }
                      className="koma-range w-full"
                    />
                  </label>

                  <label className="flex items-center justify-between text-xs text-[#D4D4D8] cursor-pointer">
                    <span>Keep cover single (spread)</span>
                    <input
                      type="checkbox"
                      checked={settings.coverSinglePage}
                      onChange={(e) =>
                        onUpdateSettings({ coverSinglePage: e.target.checked })
                      }
                      className="accent-[#E11D48]"
                    />
                  </label>

                  <label className="flex items-center justify-between text-xs text-[#D4D4D8] cursor-pointer">
                    <span>Show page numbers</span>
                    <input
                      type="checkbox"
                      checked={settings.showPageNumbers}
                      onChange={(e) =>
                        onUpdateSettings({ showPageNumbers: e.target.checked })
                      }
                      className="accent-[#E11D48]"
                    />
                  </label>

                  {/* Image Adjustments for Scans */}
                  <div className="pt-3 border-t border-white/[0.08] space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-[#D4D4D8]">Scan adjustments</p>
                      {hasCustomFilters && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ imageFilters: { ...DEFAULT_IMAGE_FILTERS } })
                          }
                          className="text-[11px] text-[#E11D48] hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#A1A1AA]">Brightness</span>
                        <span className="font-mono tabular-nums text-[#F4F4F5]">
                          {filters.brightness}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={150}
                        step={5}
                        value={filters.brightness}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageFilters: { ...filters, brightness: Number(e.target.value) },
                          })
                        }
                        className="koma-range w-full"
                      />
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#A1A1AA]">Contrast</span>
                        <span className="font-mono tabular-nums text-[#F4F4F5]">
                          {filters.contrast}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={160}
                        step={5}
                        value={filters.contrast}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageFilters: { ...filters, contrast: Number(e.target.value) },
                          })
                        }
                        className="koma-range w-full"
                      />
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#A1A1AA]">Warm / sepia tint</span>
                        <span className="font-mono tabular-nums text-[#F4F4F5]">
                          {filters.sepia}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        step={5}
                        value={filters.sepia}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageFilters: { ...filters, sepia: Number(e.target.value) },
                          })
                        }
                        className="koma-range w-full"
                      />
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-[#A1A1AA]">Trim side margins</span>
                        <span className="font-mono tabular-nums text-[#F4F4F5]">
                          {filters.marginTrimPct}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={12}
                        step={1}
                        value={filters.marginTrimPct}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageFilters: { ...filters, marginTrimPct: Number(e.target.value) },
                          })
                        }
                        className="koma-range w-full"
                      />
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={handleSmartAutoCrop}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded bg-[#222227] hover:bg-[#2E2E35] text-[#F4F4F5] transition-colors cursor-pointer"
                        >
                          <Crop className="w-3 h-3 text-[#E11D48]" aria-hidden="true" />
                          <span>Auto-crop borders</span>
                        </button>
                        {autoCropMsg && (
                          <span className="text-[10px] text-[#A1A1AA] truncate">{autoCropMsg}</span>
                        )}
                      </div>
                    </label>

                    <label className="flex items-center justify-between text-xs text-[#D4D4D8] cursor-pointer">
                      <span>Invert colors (night scan)</span>
                      <input
                        type="checkbox"
                        checked={filters.invert}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageFilters: { ...filters, invert: e.target.checked },
                          })
                        }
                        className="accent-[#E11D48]"
                      />
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#A1A1AA]">Loupe magnification</span>
                        <span className="font-mono tabular-nums text-[#F4F4F5]">
                          {settings.loupeZoom.toFixed(1)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1.5}
                        max={4.0}
                        step={0.1}
                        value={settings.loupeZoom}
                        onChange={(e) =>
                          onUpdateSettings({ loupeZoom: Number(e.target.value) })
                        }
                        className="koma-range w-full"
                      />
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      onOpenShortcuts();
                    }}
                    className="w-full pt-2 border-t border-white/[0.08] flex items-center justify-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
                  >
                    <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Customize keyboard shortcuts (?)</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenShortcuts}
              className="hidden sm:inline-flex p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setShowDrawer((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                showDrawer
                  ? 'bg-white/[0.12] text-white'
                  : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
              }`}
              title="Toggle sidebar"
            >
              <BookmarkIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Panel</span>
            </button>

            <button
              type="button"
              onClick={() => toggleZenMode(true)}
              className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
              title="Fullscreen / Zen mode (F)"
              aria-label="Enter fullscreen zen mode"
            >
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Exit Zen Mode floating HUD (reveals on mouse edge move) */}
      {focusMode && (
        <div
          className={`fixed bottom-5 right-5 z-40 flex items-center gap-2 transition-opacity duration-200 ${
            zenHudVisible ? 'opacity-100' : 'opacity-20 hover:opacity-100'
          }`}
        >
          <span className="px-3 py-1.5 rounded-md bg-[#0C0C0E]/85 border border-white/[0.12] text-xs font-mono tabular-nums text-[#F4F4F5] backdrop-blur-sm">
            Page {currentPage + 1} / {chapter.pages.length} · ~{estMinutesLeft}m left
          </span>
          {!isPaged && (
            <button
              type="button"
              onClick={() => setAutoScrolling((prev) => !prev)}
              className="p-2 rounded-md bg-[#0C0C0E]/85 border border-white/[0.12] text-[#F4F4F5] hover:bg-[#E11D48] transition-colors cursor-pointer"
              aria-label={autoScrolling ? 'Pause auto-scroll' : 'Start auto-scroll'}
            >
              {autoScrolling ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={handleAddBookmarkHere}
            className="p-2 rounded-md bg-[#0C0C0E]/85 border border-white/[0.12] text-[#F4F4F5] hover:bg-[#E11D48] transition-colors cursor-pointer"
            title="Quick bookmark"
            aria-label="Quick bookmark"
          >
            <BookmarkPlus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => toggleZenMode(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#0C0C0E]/85 border border-white/[0.12] text-xs font-medium text-[#F4F4F5] hover:bg-[#27272A] transition-colors cursor-pointer"
            title="Exit Zen mode"
          >
            <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exit Zen</span>
          </button>
        </div>
      )}

      {/* Main Split: Progress Sidebar + Reader Viewport + Right Drawer */}
      <div className="flex-1 flex min-h-0">
        {(settings.showProgressSidebar ?? true) && !focusMode && (
          <ProgressSidebar
            series={series}
            currentChapter={chapter}
            completedChapterIds={completedChapterIds}
            currentUnitIndex={currentPage}
            totalUnits={chapter.pages.length}
            unitLabel="page"
            chapterProgressPct={scrollPct}
            estMinutesLeft={estMinutesLeft}
            isCurrentCompleted={completedChapterIds.includes(chapter.id)}
            onScrubChapter={(frac) => {
              const clamped = Math.max(0, Math.min(1, frac));
              if (isPaged) {
                const targetIdx = Math.min(
                  Math.max(0, chapter.pages.length - 1),
                  Math.round(clamped * Math.max(0, chapter.pages.length - 1))
                );
                jumpToPage(targetIdx);
              } else if (scrollRef.current) {
                const maxScroll = Math.max(
                  0,
                  scrollRef.current.scrollHeight - scrollRef.current.clientHeight
                );
                scrollRef.current.scrollTo({ top: maxScroll * clamped, behavior: 'smooth' });
              }
            }}
            onSelectChapter={(chId) => onSelectChapter(chId, 0, 0)}
            onToggleCurrentComplete={() => onToggleChapterComplete(chapter.id)}
            onClose={() => onUpdateSettings({ showProgressSidebar: false })}
          />
        )}
        {isPaged ? (
          /* Single Page or Double Spread Viewer (RTL / LTR aware) */
          <div
            ref={scrollRef}
            className={`flex-1 relative overflow-hidden flex items-center justify-center p-4 select-none ${canvasBgClass}`}
          >
            {/* Left click flip zone */}
            <button
              type="button"
              onClick={() =>
                stepSpread(settings.readingDirection === ReadingDirection.RTL ? 1 : -1)
              }
              aria-label="Turn page left"
              className="absolute left-0 top-0 bottom-0 w-1/4 z-10 cursor-w-resize opacity-0 hover:opacity-100 transition-opacity flex items-center justify-start pl-4"
            >
              <span className="p-2 rounded-full bg-[#0C0C0E]/70 text-white">
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </span>
            </button>

            <div className="flex items-center justify-center gap-1 h-full max-w-full">
              {displaySpreadPages.map((pageIdx) => {
                const page = chapter.pages[pageIdx];
                if (!page) return null;
                return (
                  <figure
                    key={page.id}
                    className="relative h-full flex items-center justify-center"
                  >
                    <img
                      src={page.url}
                      alt={page.alt}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      onMouseMove={(e) => handleImageLoupeMove(e, page.url)}
                      onMouseLeave={() => setLoupeState(null)}
                      style={{
                        filter: imageFilterCss,
                        clipPath: imageClipCss,
                      }}
                      className={`max-h-full max-w-full object-contain block ${
                        loupeActive ? 'cursor-crosshair' : ''
                      }`}
                    />
                    {settings.showPageNumbers && (
                      <figcaption className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/70 text-[11px] font-mono tabular-nums text-[#E4E4E7]">
                        {pageIdx + 1} / {chapter.pages.length}
                      </figcaption>
                    )}
                  </figure>
                );
              })}
            </div>

            {/* Right click flip zone */}
            <button
              type="button"
              onClick={() =>
                stepSpread(settings.readingDirection === ReadingDirection.RTL ? -1 : 1)
              }
              aria-label="Turn page right"
              className="absolute right-0 top-0 bottom-0 w-1/4 z-10 cursor-e-resize opacity-0 hover:opacity-100 transition-opacity flex items-center justify-end pr-4"
            >
              <span className="p-2 rounded-full bg-[#0C0C0E]/70 text-white">
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </span>
            </button>

            {/* Bottom spread scrubber */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-4 py-1.5 rounded-full bg-[#0C0C0E]/85 border border-white/[0.12] backdrop-blur-sm">
              <span className="text-[11px] font-mono tabular-nums text-[#A1A1AA]">
                {settings.readingDirection === ReadingDirection.RTL ? 'RTL' : 'LTR'}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, spreads.length - 1)}
                value={activeSpreadIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  const targetPage = spreads[idx]?.[0] ?? 0;
                  setCurrentPage(targetPage);
                  onProgressChange(targetPage, 0);
                }}
                className="koma-range w-40"
                aria-label="Jump to spread"
              />
              <span className="text-[11px] font-mono tabular-nums text-[#F4F4F5]">
                {currentSpreadPages.map((i) => i + 1).join('–')} / {chapter.pages.length}
              </span>
            </div>
          </div>
        ) : (
          /* Vertical Scroll Viewport */
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            onWheel={() => {
              if (autoScrolling) setAutoScrolling(false);
            }}
            className={`flex-1 overflow-auto koma-scroll transition-colors duration-200 ${canvasBgClass}`}
          >
            <div
              className="min-w-fit flex flex-col items-center py-4"
              style={{
                gap: `${settings.pageGap}px`,
                paddingLeft: `${horizontalPad}px`,
                paddingRight: `${horizontalPad}px`,
              }}
            >
              {chapter.pages.map((page, idx) => {
                const rect = layout[idx];
                const isFailed = failedImages[page.id];
                return (
                  <figure
                    key={page.id}
                    style={{
                      width: rect ? `${rect.width}px` : '100%',
                      height: rect ? `${rect.height}px` : 'auto',
                    }}
                    className="relative shrink-0 bg-[#141417] select-none"
                  >
                    {isFailed ? (
                      <div className="w-full h-full flex flex-col items-center justify-center border border-white/[0.08] text-center p-6 gap-2">
                        <p className="text-sm font-medium text-[#D4D4D8]">{page.name}</p>
                        <p className="text-xs text-[#71717A]">
                          Unable to decode this image frame.
                        </p>
                      </div>
                    ) : (
                      <img
                        src={page.url}
                        alt={page.alt}
                        loading="eager"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        draggable={false}
                        onMouseMove={(e) => handleImageLoupeMove(e, page.url)}
                        onMouseLeave={() => setLoupeState(null)}
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [page.id]: true }))
                        }
                        style={{
                          filter: imageFilterCss,
                          clipPath: imageClipCss,
                        }}
                        className={`w-full h-full object-contain block ${
                          loupeActive ? 'cursor-crosshair' : ''
                        }`}
                      />
                    )}

                    {settings.showPageNumbers && (
                      <figcaption className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-black/70 text-[11px] font-mono tabular-nums text-[#E4E4E7] pointer-events-none">
                        {idx + 1} / {chapter.pages.length}
                      </figcaption>
                    )}
                  </figure>
                );
              })}

              {/* End-of-chapter controls */}
              <div className="w-full max-w-[820px] mt-8 mb-14 py-8 border-t border-white/[0.1] flex flex-col items-center text-center gap-5">
                <div className="space-y-1">
                  <p
                    className={`text-xs ${
                      settings.canvas === ReaderCanvas.Paper ? 'text-[#52525B]' : 'text-[#A1A1AA]'
                    }`}
                  >
                    End of chapter
                  </p>
                  <p
                    className={`font-display text-lg font-semibold ${
                      settings.canvas === ReaderCanvas.Paper ? 'text-[#18181B]' : 'text-white'
                    }`}
                  >
                    {chapter.name}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => onToggleChapterComplete(chapter.id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                      isChapterCompleted
                        ? 'border-[#E11D48]/50 bg-[#E11D48]/15 text-[#F4F4F5]'
                        : 'border-white/[0.14] bg-[#18181B] text-[#D4D4D8] hover:text-white'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isChapterCompleted ? 'Marked as Read' : 'Mark as Read'}</span>
                  </button>

                  {prevChapter && (
                    <button
                      type="button"
                      onClick={() => onSelectChapter(prevChapter.id, 0, 0)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#18181B] border border-white/[0.12] text-[#F4F4F5] hover:bg-[#27272A] transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Previous Chapter</span>
                    </button>
                  )}

                  {nextChapter ? (
                    <button
                      type="button"
                      onClick={() => {
                        markChapterDoneOnce();
                        onSelectChapter(nextChapter.id, 0, 0);
                      }}
                      className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors cursor-pointer"
                    >
                      <span>Next Chapter</span>
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onBackToLibrary}
                      className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors cursor-pointer"
                    >
                      <span>Back to Library</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Right Drawer: Bookmarks & Chapters TOC */}
        {showDrawer && !focusMode && (
          <aside className="hidden lg:flex w-[300px] shrink-0 border-l border-white/[0.08] bg-[#111114] flex-col min-h-0">
            <div className="px-3 pt-3 pb-2 border-b border-white/[0.08] flex items-center gap-1">
              {(
                [
                  { id: 'bookmarks', label: 'Bookmarks' },
                  { id: 'toc', label: `Chapters (${series.chapters.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDrawerTab(tab.id)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                    drawerTab === tab.id
                      ? 'bg-white/[0.12] text-white'
                      : 'text-[#71717A] hover:text-[#D4D4D8]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {drawerTab === 'toc' ? (
              <div className="flex-1 overflow-y-auto koma-scroll p-2 space-y-1">
                {series.chapters.map((ch, idx) => {
                  const isCurrent = ch.id === chapter.id;
                  const isDone = completedChapterIds.includes(ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => onSelectChapter(ch.id, 0, 0)}
                      className={`w-full px-3 py-2.5 rounded-md text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isCurrent
                          ? 'bg-[#E11D48]/15 border border-[#E11D48]/40 text-white'
                          : 'hover:bg-white/[0.05] text-[#D4D4D8]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">
                          {String(idx + 1).padStart(2, '0')}. {ch.name}
                        </p>
                        <p className="text-[11px] text-[#71717A] font-mono tabular-nums">
                          {ch.pages.length > 0
                            ? `${ch.pages.length} ${ch.pages.length === 1 ? 'page' : 'pages'}`
                            : ch.estimatedPages
                              ? `${ch.estimatedPages} ${ch.estimatedPages === 1 ? 'page' : 'pages'}`
                              : ch.subtitle || 'On disk'}
                        </p>
                      </div>
                      {isDone && (
                        <Check className="w-3.5 h-3.5 text-[#E11D48] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                <div className="p-4 border-b border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#D4D4D8]">Pin current page</span>
                    <span className="text-[11px] font-mono tabular-nums text-[#71717A]">
                      P.{currentPage + 1} · {Math.round(currentRatio * 100)}%
                    </span>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAddBookmarkHere();
                    }}
                    className="flex flex-col gap-2"
                  >
                    <input
                      type="text"
                      value={bookmarkNote}
                      onChange={(e) => setBookmarkNote(e.target.value)}
                      placeholder="Optional bookmark note..."
                      className="w-full px-3 py-2 text-xs rounded-md bg-[#18181B] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                    />
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Bookmark This Position</span>
                    </button>
                  </form>
                </div>

                <div className="px-4 py-2 border-b border-white/[0.06] flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowAllSeriesBookmarks(false)}
                    className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                      !showAllSeriesBookmarks
                        ? 'bg-white/[0.1] text-white font-medium'
                        : 'text-[#71717A] hover:text-[#D4D4D8]'
                    }`}
                  >
                    This Series
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllSeriesBookmarks(true)}
                    className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                      showAllSeriesBookmarks
                        ? 'bg-white/[0.1] text-white font-medium'
                        : 'text-[#71717A] hover:text-[#D4D4D8]'
                    }`}
                  >
                    All ({bookmarks.length})
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto koma-scroll p-3 space-y-2">
                  {visibleBookmarks.length === 0 ? (
                    <div className="py-10 px-3 text-center space-y-1">
                      <p className="text-xs font-medium text-[#A1A1AA]">No bookmarks yet</p>
                      <p className="text-[11px] text-[#71717A]">
                        Press <span className="font-mono text-[#D4D4D8]">B</span> while reading to pin a page.
                      </p>
                    </div>
                  ) : (
                    visibleBookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="group p-2.5 rounded-md bg-[#18181B]/70 hover:bg-[#1E1E22] border border-white/[0.06] transition-colors flex items-start gap-2.5"
                      >
                        {bm.thumbnailUrl && (
                          <button
                            type="button"
                            onClick={() => onJumpBookmark(bm)}
                            className="w-10 h-14 shrink-0 overflow-hidden rounded bg-[#0C0C0E] cursor-pointer"
                          >
                            <img
                              src={bm.thumbnailUrl}
                              alt={bm.label}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const btn = e.currentTarget.parentElement;
                                if (btn) btn.style.display = 'none';
                              }}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onJumpBookmark(bm)}
                          className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                        >
                          <p className="text-xs font-medium text-[#F4F4F5] group-hover:text-white line-clamp-2">
                            {bm.label}
                          </p>
                          <p className="text-[11px] text-[#71717A] truncate">{bm.chapterName}</p>
                          <p className="text-[11px] font-mono tabular-nums text-[#E11D48]">
                            {bm.isNovel ? `¶${bm.pageIndex + 1}` : `Page ${bm.pageIndex + 1}`} ·{' '}
                            {Math.round(bm.pageRatio * 100)}%
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteBookmark(bm.id)}
                          title="Delete bookmark"
                          aria-label={`Delete bookmark ${bm.label}`}
                          className="p-1 text-[#52525B] hover:text-[#E11D48] transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </aside>
        )}
      </div>

      {/* Toggleable Comic Thumbnail Filmstrip Scrubber */}
      {showFilmstrip && !focusMode && (
        <div
          ref={filmstripRef}
          aria-label="Page thumbnails"
          className="shrink-0 border-t border-white/[0.1] bg-[#0F0F12] px-4 py-2.5 flex items-center gap-2 overflow-x-auto koma-scroll z-20"
        >
          {chapter.pages.map((pg, idx) => {
            const active = isPaged
              ? currentSpreadPages.includes(idx)
              : idx === currentPage;
            return (
              <button
                key={pg.id}
                type="button"
                data-thumb-idx={idx}
                onClick={() => jumpToPage(idx)}
                className={`relative shrink-0 w-12 h-16 rounded overflow-hidden border transition-all cursor-pointer group ${
                  active
                    ? 'border-[#E11D48] ring-2 ring-[#E11D48]/50 scale-105'
                    : 'border-white/[0.1] opacity-70 hover:opacity-100'
                }`}
                title={`Jump to page ${idx + 1}`}
              >
                <img
                  src={pg.url}
                  alt={`Page ${idx + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[9px] font-mono tabular-nums text-white text-center leading-tight py-0.5">
                  {idx + 1}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Magnifying Zoom Loupe Lens */}
      {loupeState?.visible && (
        <div
          aria-hidden="true"
          className="fixed z-50 w-48 h-48 rounded-full border-2 border-[#E11D48] shadow-2xl pointer-events-none bg-[#0C0C0E] bg-no-repeat"
          style={{
            left: `${loupeState.x - 96}px`,
            top: `${loupeState.y - 96}px`,
            backgroundImage: `url("${loupeState.imgUrl}")`,
            backgroundSize: `${loupeState.bgSizeX}px ${loupeState.bgSizeY}px`,
            backgroundPosition: `${loupeState.bgPosX}px ${loupeState.bgPosY}px`,
            filter: imageFilterCss,
          }}
        />
      )}
    </div>
  );
}
