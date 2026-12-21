import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Expand,
  Headphones,
  Highlighter,
  Images,
  Keyboard,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  PanelLeft,
  Pause,
  Play,
  Plus,
  Search,
  SkipBack,
  SkipForward,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AmbientAudioPopover } from './AmbientAudioPopover';
import { ProgressSidebar } from './ProgressSidebar';
import {
  Bookmark,
  Chapter,
  GlossaryEntry,
  Highlight,
  HighlightColor,
  KeybindMap,
  NovelBlock,
  NovelFont,
  NovelTheme,
  ReaderSettings,
  Series,
  TextRun,
} from '../types/reader';
import { estimateNovelPages, getSeriesWordAndPageCounts } from '../utils/anilist';
import { blockPlainText } from '../utils/novelParser';

interface NovelReaderViewProps {
  series: Series;
  chapter: Chapter;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  glossary: GlossaryEntry[];
  completedChapterIds: string[];
  settings: ReaderSettings;
  keybinds: KeybindMap;
  initialBlockIndex: number;
  initialBlockRatio: number;
  isChapterCompleted: boolean;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onProgressChange: (blockIndex: number, blockRatio: number) => void;
  onSelectChapter: (chapterId: string, blockIndex?: number, blockRatio?: number) => void;
  onToggleChapterComplete: (chapterId: string) => void;
  onMarkChapterComplete: (chapterId: string) => void;
  onAddBookmark: (
    blockIndex: number,
    blockRatio: number,
    label: string,
    thumbnailUrl?: string,
    excerpt?: string,
    isNovel?: boolean
  ) => void;
  onDeleteBookmark: (bookmarkId: string) => void;
  onJumpBookmark: (bookmark: Bookmark) => void;
  onAddHighlight: (
    blockIndex: number,
    text: string,
    note: string,
    color: HighlightColor
  ) => void;
  onDeleteHighlight: (highlightId: string) => void;
  onJumpHighlight: (highlight: Highlight) => void;
  onAddGlossaryEntry: (term: string, category: string, note: string) => void;
  onDeleteGlossaryEntry: (entryId: string) => void;
  onOpenShortcuts: () => void;
  onZenModeChange?: (zen: boolean) => void;
  onBackToLibrary: () => void;
}

const HIGHLIGHT_COLOR_MAP: Record<
  HighlightColor,
  { label: string; markLight: string; markDark: string; swatch: string }
> = {
  [HighlightColor.Amber]: {
    label: 'Amber',
    markLight: 'bg-amber-300/45 text-inherit',
    markDark: 'bg-amber-500/25 text-inherit',
    swatch: 'bg-amber-400',
  },
  [HighlightColor.Crimson]: {
    label: 'Crimson',
    markLight: 'bg-rose-300/45 text-inherit',
    markDark: 'bg-rose-500/28 text-inherit',
    swatch: 'bg-rose-500',
  },
  [HighlightColor.Slate]: {
    label: 'Slate',
    markLight: 'bg-sky-300/40 text-inherit',
    markDark: 'bg-sky-500/24 text-inherit',
    swatch: 'bg-sky-400',
  },
  [HighlightColor.Sage]: {
    label: 'Sage',
    markLight: 'bg-emerald-300/40 text-inherit',
    markDark: 'bg-emerald-500/24 text-inherit',
    swatch: 'bg-emerald-400',
  },
};

function keyMatches(e: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  if (binding === ' ') return e.key === ' ';
  if (binding.length === 1) return e.key.toLowerCase() === binding.toLowerCase();
  return e.key === binding;
}

function renderBionicText(seg: string, keyPrefix: string): ReactNode {
  return seg.split(/(\s+)/).map((token, i) => {
    if (!token || /^\s+$/.test(token)) return token;
    const match = token.match(/^([^A-Za-z0-9]*)([A-Za-z0-9]+)([^A-Za-z0-9]*)$/);
    if (!match) return token;
    const [, lead, word, trail] = match;
    const boldLen = word.length <= 2 ? 1 : Math.ceil(word.length * 0.45);
    return (
      <span key={`${keyPrefix}-bw-${i}`}>
        {lead}
        <strong className="font-semibold">{word.slice(0, boldLen)}</strong>
        {word.slice(boldLen)}
        {trail}
      </span>
    );
  });
}

function renderStyledRuns(
  runs: TextRun[],
  blockHighlights: Highlight[],
  glossaryTerms: GlossaryEntry[],
  isLightTheme: boolean,
  onClickGlossary: (term: string) => void,
  onClickFootnote: (footnoteId: string, label: string) => void,
  bionicMode = false
): ReactNode {
  const fullText = runs.map((r) => r.text).join('');
  if (!fullText) return null;

  // Decorate a single plain segment with saved highlights and optional glossary underline
  const decorateSegment = (seg: string, keyPrefix: string): ReactNode => {
    if (!seg) return null;

    // 1. Apply highlights first
    for (const hl of blockHighlights) {
      if (!hl.text || hl.text.length < 2) continue;
      const idx = seg.toLowerCase().indexOf(hl.text.toLowerCase());
      if (idx !== -1) {
        const before = seg.slice(0, idx);
        const match = seg.slice(idx, idx + hl.text.length);
        const after = seg.slice(idx + hl.text.length);
        const cls = isLightTheme
          ? HIGHLIGHT_COLOR_MAP[hl.color].markLight
          : HIGHLIGHT_COLOR_MAP[hl.color].markDark;
        return (
          <>
            {decorateSegment(before, `${keyPrefix}-b`)}
            <mark
              key={`${keyPrefix}-hl-${hl.id}`}
              title={hl.note || 'Saved highlight'}
              className={`rounded-sm px-0.5 ${cls}`}
            >
              {match}
            </mark>
            {decorateSegment(after, `${keyPrefix}-a`)}
          </>
        );
      }
    }

    // 2. Apply subtle glossary lookup underline
    for (const entry of glossaryTerms) {
      const term = entry.term.trim();
      if (term.length < 2) continue;
      const lowerSeg = seg.toLowerCase();
      const lowerTerm = term.toLowerCase();
      const idx = lowerSeg.indexOf(lowerTerm);
      if (idx !== -1) {
        const prevChar = idx > 0 ? lowerSeg[idx - 1] : ' ';
        const nextChar = idx + term.length < lowerSeg.length ? lowerSeg[idx + term.length] : ' ';
        const isBoundary = !/[a-z0-9]/.test(prevChar) && !/[a-z0-9]/.test(nextChar);
        if (isBoundary) {
          const before = seg.slice(0, idx);
          const match = seg.slice(idx, idx + term.length);
          const after = seg.slice(idx + term.length);
          return (
            <>
              {decorateSegment(before, `${keyPrefix}-gb`)}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClickGlossary(entry.term);
                }}
                title={`${entry.category}: ${entry.note}`}
                className="underline decoration-dotted decoration-[#E11D48]/60 underline-offset-4 hover:decoration-[#E11D48] cursor-help inline font-inherit text-inherit"
              >
                {match}
              </button>
              {decorateSegment(after, `${keyPrefix}-ga`)}
            </>
          );
        }
      }
    }

    return bionicMode ? renderBionicText(seg, keyPrefix) : seg;
  };

  return runs.map((run, idx) => {
    if (run.footnoteId) {
      const fnId = run.footnoteId;
      return (
        <sup key={idx} className="ml-0.5 align-super">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClickFootnote(fnId, run.text);
            }}
            className="px-1 py-0.2 rounded text-[11px] font-mono font-semibold text-[#E11D48] bg-[#E11D48]/12 hover:bg-[#E11D48] hover:text-white transition-colors cursor-pointer"
            title="View footnote"
          >
            {run.text}
          </button>
        </sup>
      );
    }
    const content = decorateSegment(run.text, `r-${idx}`);
    if (run.bold && run.italic) {
      return (
        <strong key={idx}>
          <em>{content}</em>
        </strong>
      );
    }
    if (run.bold) return <strong key={idx}>{content}</strong>;
    if (run.italic) return <em key={idx}>{content}</em>;
    return <span key={idx}>{content}</span>;
  });
}

function getThemeStyles(theme: NovelTheme) {
  switch (theme) {
    case NovelTheme.Paper:
      return {
        canvas: 'bg-[#F3EFE6]',
        text: 'text-[#1F1E1C]',
        muted: 'text-[#6A655D]',
        rule: 'border-[#DDD6C8]',
        quoteText: 'text-[#433E37]',
        quoteBorder: 'border-[#C8BFB0]',
        isLight: true,
      };
    case NovelTheme.Sepia:
      return {
        canvas: 'bg-[#1D1915]',
        text: 'text-[#E8DCC8]',
        muted: 'text-[#A3937D]',
        rule: 'border-[#332B23]',
        quoteText: 'text-[#D6C5A9]',
        quoteBorder: 'border-[#4D4033]',
        isLight: false,
      };
    case NovelTheme.Charcoal:
      return {
        canvas: 'bg-[#17181C]',
        text: 'text-[#E4E4E7]',
        muted: 'text-[#92959E]',
        rule: 'border-white/[0.09]',
        quoteText: 'text-[#C8CBD3]',
        quoteBorder: 'border-white/[0.16]',
        isLight: false,
      };
    case NovelTheme.Obsidian:
    default:
      return {
        canvas: 'bg-[#0A0A0C]',
        text: 'text-[#E9E9EC]',
        muted: 'text-[#8E8E98]',
        rule: 'border-white/[0.08]',
        quoteText: 'text-[#C4C4CC]',
        quoteBorder: 'border-white/[0.16]',
        isLight: false,
      };
  }
}

type DrawerTab = 'toc' | 'search' | 'pins' | 'glossary';

export function NovelReaderView({
  series,
  chapter,
  bookmarks,
  highlights,
  glossary,
  completedChapterIds,
  settings,
  keybinds,
  initialBlockIndex,
  initialBlockRatio,
  isChapterCompleted,
  onUpdateSettings,
  onProgressChange,
  onSelectChapter,
  onToggleChapterComplete,
  onMarkChapterComplete,
  onAddBookmark,
  onDeleteBookmark,
  onJumpBookmark,
  onAddHighlight,
  onDeleteHighlight,
  onJumpHighlight,
  onAddGlossaryEntry,
  onDeleteGlossaryEntry,
  onOpenShortcuts,
  onZenModeChange,
  onBackToLibrary,
}: NovelReaderViewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const blockRefs = useRef<(HTMLElement | null)[]>([]);
  const zenHudTimerRef = useRef<number | null>(null);
  const autoCompletedRef = useRef<string | null>(null);
  const blocks: NovelBlock[] = useMemo(() => chapter.blocks ?? [], [chapter.blocks]);

  useEffect(() => {
    autoCompletedRef.current = null;
  }, [chapter.id]);

  const markChapterDoneOnce = useCallback(() => {
    if (isChapterCompleted || autoCompletedRef.current === chapter.id) return;
    autoCompletedRef.current = chapter.id;
    onMarkChapterComplete(chapter.id);
  }, [isChapterCompleted, chapter.id, onMarkChapterComplete]);

  const [currentBlockIdx, setCurrentBlockIdx] = useState(
    Math.max(0, Math.min(Math.max(0, blocks.length - 1), initialBlockIndex))
  );
  const [currentRatio, setCurrentRatio] = useState(
    Math.max(0, Math.min(1, initialBlockRatio))
  );
  const [scrollPct, setScrollPct] = useState(0);

  const [showDrawer, setShowDrawer] = useState(true);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('pins');
  const [showTypography, setShowTypography] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [zenHudVisible, setZenHudVisible] = useState(false);
  const [autoScrolling, setAutoScrolling] = useState(false);
  const [activeFootnote, setActiveFootnote] = useState<{ label: string; text: string } | null>(
    null
  );

  const toggleZenMode = useCallback((next?: boolean) => {
    setFocusMode((prev) => {
      const target = typeof next === 'boolean' ? next : !prev;
      if (target) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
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
    const onFsChange = () => {
      if (!document.fullscreenElement && focusMode) setFocusMode(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [focusMode]);

  const [bookmarkNote, setBookmarkNote] = useState('');
  const [showAllPins, setShowAllPins] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Glossary form state
  const [glossTerm, setGlossTerm] = useState('');
  const [glossCategory, setGlossCategory] = useState('Character');
  const [glossNote, setGlossNote] = useState('');

  // Highlight selection state
  const [selectionDraft, setSelectionDraft] = useState<{
    blockIndex: number;
    text: string;
    note: string;
    color: HighlightColor;
  } | null>(null);

  // Image gallery & lightbox state
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [showGalleryModal, setShowGalleryModal] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [lightboxSource, setLightboxSource] = useState<'chapter' | 'series'>('chapter');
  const [lightboxZoomed, setLightboxZoomed] = useState(false);

  // Text-to-Speech (Read Aloud) state
  const [showTtsBar, setShowTtsBar] = useState(false);
  const [ttsSpeaking, setTtsSpeaking] = useState(false);
  const [ttsBlockIdx, setTtsBlockIdx] = useState<number | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepLeftSec, setSleepLeftSec] = useState<number>(0);
  const ttsActiveRef = useRef(false);

  // Stop TTS automatically when sleep timer reaches zero
  useEffect(() => {
    if (!sleepEndAt) {
      setSleepLeftSec(0);
      return;
    }
    const tick = () => {
      const remaining = Math.max(0, Math.round((sleepEndAt - Date.now()) / 1000));
      setSleepLeftSec(remaining);
      if (remaining <= 0) {
        ttsActiveRef.current = false;
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
        setTtsSpeaking(false);
        setSleepEndAt(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepEndAt]);

  const anchorRef = useRef({
    blockIndex: initialBlockIndex,
    blockRatio: initialBlockRatio,
  });
  const shouldRestoreAnchorRef = useRef(true);

  const chapterIndex = series.chapters.findIndex((c) => c.id === chapter.id);
  const prevChapter = chapterIndex > 0 ? series.chapters[chapterIndex - 1] : null;
  const nextChapter =
    chapterIndex >= 0 && chapterIndex + 1 < series.chapters.length
      ? series.chapters[chapterIndex + 1]
      : null;

  const seriesGlossary = useMemo(
    () => glossary.filter((g) => g.seriesId === series.id),
    [glossary, series.id]
  );

  const chapterHighlights = useMemo(
    () => highlights.filter((h) => h.seriesId === series.id && h.chapterId === chapter.id),
    [highlights, series.id, chapter.id]
  );

  const chapterIllustrations = useMemo(
    () =>
      blocks
        .map((b, blockIdx) => ({ block: b, blockIdx, chapterName: chapter.name }))
        .filter(
          (entry): entry is {
            block: Extract<NovelBlock, { type: 'image' }>;
            blockIdx: number;
            chapterName: string;
          } => entry.block.type === 'image'
        ),
    [blocks, chapter.name]
  );

  // All illustrations across the entire light novel (cover + all chapter plates)
  const seriesGallery = useMemo(() => {
    const items: { id: string; url: string; alt: string; caption?: string; chapterName: string; chapterId: string; blockIdx: number }[] = [];
    if (series.coverUrl) {
      items.push({
        id: `cover-${series.id}`,
        url: series.coverUrl,
        alt: `${series.title} cover`,
        caption: 'Cover Artwork',
        chapterName: series.title,
        chapterId: series.chapters[0]?.id ?? chapter.id,
        blockIdx: 0,
      });
    }
    for (const ch of series.chapters) {
      (ch.blocks ?? []).forEach((b, idx) => {
        if (b.type === 'image') {
          items.push({
            id: b.id,
            url: b.url,
            alt: b.alt,
            caption: b.caption,
            chapterName: ch.name,
            chapterId: ch.id,
            blockIdx: idx,
          });
        }
      });
    }
    return items;
  }, [series, chapter.id]);

  // Full-book search across every chapter
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: {
      chapterId: string;
      chapterName: string;
      blockIdx: number;
      snippet: string;
    }[] = [];

    for (const ch of series.chapters) {
      const chBlocks = ch.blocks ?? [];
      for (let i = 0; i < chBlocks.length; i++) {
        const text = blockPlainText(chBlocks[i]);
        if (!text) continue;
        const pos = text.toLowerCase().indexOf(q);
        if (pos !== -1) {
          const start = Math.max(0, pos - 36);
          const end = Math.min(text.length, pos + q.length + 64);
          const snippet = `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
          results.push({
            chapterId: ch.id,
            chapterName: ch.name,
            blockIdx: i,
            snippet,
          });
          if (results.length >= 60) return results;
        }
      }
    }
    return results;
  }, [searchQuery, series.chapters]);

  const totalWords = chapter.wordCount ?? 0;
  const totalPages = estimateNovelPages(totalWords);
  const seriesCounts = useMemo(
    () => getSeriesWordAndPageCounts(series.chapters),
    [series.chapters]
  );
  const remainingMinutes = useMemo(() => {
    if (totalWords <= 0) return 0;
    const fracLeft = 1 - Math.min(1, scrollPct / 100);
    return Math.max(1, Math.ceil((totalWords * fracLeft) / 235));
  }, [totalWords, scrollPct]);

  // Load browser TTS voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) setVoices(list);
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const stopTts = useCallback(() => {
    ttsActiveRef.current = false;
    setTtsSpeaking(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  // Stop speech when leaving chapter or unmounting
  useEffect(() => {
    return () => stopTts();
  }, [chapter.id, stopTts]);

  const speakFromBlock = useCallback(
    (startIdx: number) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();

      let nextIdx = startIdx;
      while (nextIdx < blocks.length) {
        const t = blockPlainText(blocks[nextIdx]);
        if (t && blocks[nextIdx].type !== 'image' && blocks[nextIdx].type !== 'divider') {
          break;
        }
        nextIdx += 1;
      }

      if (nextIdx >= blocks.length) {
        ttsActiveRef.current = false;
        setTtsSpeaking(false);
        setTtsBlockIdx(null);
        return;
      }

      const text = blockPlainText(blocks[nextIdx]);
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = settings.ttsRate;
      const chosen = voices.find((v) => v.voiceURI === settings.ttsVoiceURI);
      if (chosen) utter.voice = chosen;

      utter.onstart = () => {
        setTtsBlockIdx(nextIdx);
        setTtsSpeaking(true);
        const el = blockRefs.current[nextIdx];
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      utter.onend = () => {
        if (ttsActiveRef.current) {
          speakFromBlock(nextIdx + 1);
        }
      };
      utter.onerror = () => {
        ttsActiveRef.current = false;
        setTtsSpeaking(false);
      };

      ttsActiveRef.current = true;
      setTtsSpeaking(true);
      setTtsBlockIdx(nextIdx);
      window.speechSynthesis.speak(utter);
    },
    [blocks, settings.ttsRate, settings.ttsVoiceURI, voices]
  );

  // Auto-scroll loop
  useEffect(() => {
    if (!autoScrolling) return;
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
  }, [autoScrolling, settings.autoScrollSpeed]);

  useEffect(() => {
    const clampedIdx = Math.max(0, Math.min(Math.max(0, blocks.length - 1), initialBlockIndex));
    const clampedRatio = Math.max(0, Math.min(1, initialBlockRatio));
    anchorRef.current = { blockIndex: clampedIdx, blockRatio: clampedRatio };
    setCurrentBlockIdx(clampedIdx);
    setCurrentRatio(clampedRatio);
    shouldRestoreAnchorRef.current = true;
    setAutoScrolling(false);
  }, [chapter.id, blocks.length, initialBlockIndex, initialBlockRatio]);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || blocks.length === 0 || !shouldRestoreAnchorRef.current) return;

    const { blockIndex, blockRatio } = anchorRef.current;
    const targetEl = blockRefs.current[Math.min(blockIndex, blocks.length - 1)];
    if (targetEl) {
      const containerTop = scroller.getBoundingClientRect().top;
      const elTop = targetEl.getBoundingClientRect().top;
      const desiredOffset =
        scroller.scrollTop + (elTop - containerTop) + blockRatio * targetEl.offsetHeight - 40;
      scroller.scrollTop = Math.max(0, desiredOffset);
    }
    shouldRestoreAnchorRef.current = false;
  }, [
    blocks.length,
    settings.novelFont,
    settings.novelFontSize,
    settings.novelLineHeight,
    settings.novelMeasure,
    settings.novelParagraphSpacing,
    settings.novelIndent,
  ]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const observer = new ResizeObserver(() => {
      shouldRestoreAnchorRef.current = true;
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [showDrawer, focusMode]);

  const handleScroll = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller || blocks.length === 0) return;

    const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    const pct = Math.min(100, Math.max(0, (scroller.scrollTop / maxScroll) * 100));
    setScrollPct(pct);

    const anchorLineY = scroller.getBoundingClientRect().top + 56;
    let activeIdx = 0;
    let ratio = 0;

    for (let i = 0; i < blockRefs.current.length; i++) {
      const el = blockRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.bottom >= anchorLineY) {
        activeIdx = i;
        ratio = Math.max(0, Math.min(1, (anchorLineY - rect.top) / Math.max(1, rect.height)));
        break;
      }
      activeIdx = i;
      ratio = 1;
    }

    anchorRef.current = { blockIndex: activeIdx, blockRatio: ratio };
    setCurrentBlockIdx(activeIdx);
    setCurrentRatio(ratio);
    onProgressChange(activeIdx, ratio);

    const rawMaxScroll = scroller.scrollHeight - scroller.clientHeight;
    if (
      (rawMaxScroll > 0 && scroller.scrollTop >= rawMaxScroll - 64) ||
      (activeIdx === blocks.length - 1 && ratio >= 0.92)
    ) {
      markChapterDoneOnce();
    }
  }, [blocks.length, onProgressChange, markChapterDoneOnce]);

  // Auto-complete very short novel chapters that fit in the viewport without scrolling
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || blocks.length === 0) return;
    if (scroller.scrollHeight <= scroller.clientHeight + 48) {
      markChapterDoneOnce();
    }
  }, [blocks.length, chapter.id, markChapterDoneOnce]);

  const updateTypography = useCallback(
    (patch: Partial<ReaderSettings>) => {
      shouldRestoreAnchorRef.current = true;
      onUpdateSettings(patch);
    },
    [onUpdateSettings]
  );

  const handleAddBookmarkHere = useCallback(() => {
    const activeBlock = blocks[currentBlockIdx];
    const rawSnippet = blockPlainText(activeBlock);
    const excerpt =
      rawSnippet.length > 110 ? `${rawSnippet.slice(0, 107).trim()}…` : rawSnippet;
    const label =
      bookmarkNote.trim() ||
      (excerpt ? excerpt.slice(0, 48) : `${chapter.name} · ¶${currentBlockIdx + 1}`);
    const thumb = activeBlock?.type === 'image' ? activeBlock.url : series.coverUrl;
    onAddBookmark(
      currentBlockIdx,
      currentRatio,
      label,
      thumb,
      activeBlock?.type === 'image' ? undefined : excerpt || undefined,
      true
    );
    setBookmarkNote('');
  }, [blocks, currentBlockIdx, currentRatio, bookmarkNote, chapter.name, series.coverUrl, onAddBookmark]);

  // Capture text selection for inline highlight creation
  const handleTextMouseUp = (blockIndex: number) => {
    const sel = window.getSelection();
    const text = sel?.toString().replace(/\s+/g, ' ').trim() ?? '';
    if (text.length >= 3 && text.length <= 420) {
      setSelectionDraft({
        blockIndex,
        text,
        note: '',
        color: HighlightColor.Amber,
      });
    }
  };

  const handleSaveHighlight = () => {
    if (!selectionDraft) return;
    onAddHighlight(
      selectionDraft.blockIndex,
      selectionDraft.text,
      selectionDraft.note.trim(),
      selectionDraft.color
    );
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
  };

  const activeLightboxItems =
    lightboxSource === 'series'
      ? seriesGallery
      : chapterIllustrations.map((entry) => ({
          id: entry.block.id,
          url: entry.block.url,
          alt: entry.block.alt,
          caption: entry.block.caption,
          chapterName: entry.chapterName,
          chapterId: chapter.id,
          blockIdx: entry.blockIdx,
        }));

  // Keyboard shortcuts (remappable via keybinds)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (lightboxIdx !== null) {
        if (e.key === 'Escape') {
          setLightboxIdx(null);
          setLightboxZoomed(false);
        } else if (e.key === 'ArrowLeft' && lightboxIdx > 0) {
          setLightboxIdx(lightboxIdx - 1);
          setLightboxZoomed(false);
        } else if (e.key === 'ArrowRight' && lightboxIdx + 1 < activeLightboxItems.length) {
          setLightboxIdx(lightboxIdx + 1);
          setLightboxZoomed(false);
        }
        return;
      }

      if (activeFootnote && e.key === 'Escape') {
        setActiveFootnote(null);
        return;
      }

      if (showGalleryModal && e.key === 'Escape') {
        setShowGalleryModal(false);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (keyMatches(e, keybinds.toggleZen)) {
        e.preventDefault();
        toggleZenMode();
      } else if (keyMatches(e, keybinds.addBookmark)) {
        e.preventDefault();
        handleAddBookmarkHere();
      } else if (keyMatches(e, keybinds.toggleAutoScroll)) {
        e.preventDefault();
        setAutoScrolling((prev) => !prev);
      } else if (keyMatches(e, keybinds.showHelp)) {
        e.preventDefault();
        onOpenShortcuts();
      } else if (e.key === 'Escape' && focusMode) {
        toggleZenMode(false);
      } else if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        setShowDrawer(true);
        setDrawerTab('search');
      } else if (e.key === '[' && prevChapter) {
        onSelectChapter(prevChapter.id, 0, 0);
      } else if (e.key === ']' && nextChapter) {
        onSelectChapter(nextChapter.id, 0, 0);
      } else if ((e.key === '+' || e.key === '=') && settings.novelFontSize < 28) {
        updateTypography({ novelFontSize: Math.min(28, settings.novelFontSize + 1) });
      } else if (e.key === '-' && settings.novelFontSize > 14) {
        updateTypography({ novelFontSize: Math.max(14, settings.novelFontSize - 1) });
      } else if (e.key.toLowerCase() === 'j' && scrollRef.current) {
        scrollRef.current.scrollBy({ top: 320, behavior: 'smooth' });
      } else if (e.key.toLowerCase() === 'k' && scrollRef.current) {
        scrollRef.current.scrollBy({ top: -320, behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    lightboxIdx,
    activeLightboxItems.length,
    showGalleryModal,
    activeFootnote,
    handleAddBookmarkHere,
    toggleZenMode,
    onOpenShortcuts,
    keybinds,
    focusMode,
    prevChapter,
    nextChapter,
    onSelectChapter,
    settings.novelFontSize,
    updateTypography,
  ]);

  const theme = getThemeStyles(settings.novelTheme);
  const fontClass =
    settings.novelFont === NovelFont.Serif
      ? 'font-serif'
      : settings.novelFont === NovelFont.Readable
        ? 'font-readable'
        : settings.novelFont === NovelFont.Mono
          ? 'font-mono'
          : 'font-sans';

  const visibleBookmarks = showAllPins
    ? bookmarks
    : bookmarks.filter((b) => b.seriesId === series.id);
  const visibleHighlights = showAllPins
    ? highlights
    : highlights.filter((h) => h.seriesId === series.id);

  const handleGlossaryClick = (term: string) => {
    setShowDrawer(true);
    setDrawerTab('glossary');
    setSearchQuery(term);
  };

  const handleFootnoteClick = (footnoteId: string, label: string) => {
    const text = chapter.footnotes?.[footnoteId];
    setActiveFootnote({
      label,
      text: text || 'Footnote definition was not found inside this chapter.',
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

  return (
    <div
      className="flex-1 flex flex-col min-h-0 relative"
      onMouseMove={handleZenMouseMove}
    >
      {/* Slim reading progress bar */}
      <div className="h-[2px] w-full bg-white/[0.06] shrink-0">
        <div
          className="h-full bg-[#E11D48] transition-[width] duration-100"
          style={{ width: `${scrollPct}%` }}
        />
      </div>

      {/* Toolbar */}
      {!focusMode && (
        <div className="shrink-0 border-b border-white/[0.08] bg-[#111114] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 z-20">
          {/* Left: Back + Chapter selector */}
          <div className="flex items-center gap-1.5 min-w-0">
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
              className="bg-[#18181B] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs font-medium text-[#F4F4F5] max-w-[200px] truncate cursor-pointer focus:outline-none focus:border-[#E11D48]"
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

          {/* Center: Font size & Theme */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-0.5 bg-[#1A1A1F] border border-white/[0.07] rounded-md px-1 py-0.5">
              <button
                type="button"
                onClick={() =>
                  updateTypography({ novelFontSize: Math.max(14, settings.novelFontSize - 1) })
                }
                aria-label="Decrease font size"
                className="p-1 text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="px-1.5 text-xs font-mono tabular-nums text-[#F4F4F5]">
                {settings.novelFontSize}px
              </span>
              <button
                type="button"
                onClick={() =>
                  updateTypography({ novelFontSize: Math.min(28, settings.novelFontSize + 1) })
                }
                aria-label="Increase font size"
                className="p-1 text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div
              role="group"
              aria-label="Reading theme"
              className="flex items-center gap-0.5 p-0.5 bg-[#1A1A1F] border border-white/[0.07] rounded-md"
            >
              {[
                { id: NovelTheme.Obsidian, label: 'Obsidian' },
                { id: NovelTheme.Charcoal, label: 'Charcoal' },
                { id: NovelTheme.Sepia, label: 'Sepia' },
                { id: NovelTheme.Paper, label: 'Paper' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onUpdateSettings({ novelTheme: t.id })}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    settings.novelTheme === t.id
                      ? 'bg-[#E11D48] text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Right: Gallery + Auto-scroll + TTS + Aa + Panel + Focus */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowGalleryModal(true)}
              title="Color inserts & illustration gallery"
              aria-label="Open illustration gallery"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs text-[#A1A1AA] hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
            >
              <Images className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Gallery ({seriesGallery.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoScrolling((prev) => !prev)}
              title={autoScrolling ? 'Pause auto-scroll (Space)' : 'Start auto-scroll (Space)'}
              aria-label={autoScrolling ? 'Pause auto-scroll' : 'Start auto-scroll'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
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

            <button
              type="button"
              onClick={() => {
                if (showTtsBar) {
                  stopTts();
                  setShowTtsBar(false);
                } else {
                  setShowTtsBar(true);
                }
              }}
              title="Read aloud (Text-to-Speech)"
              aria-label="Toggle read aloud"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                showTtsBar
                  ? 'bg-[#E11D48] text-white'
                  : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowTypography((prev) => !prev)}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  showTypography
                    ? 'bg-white/[0.12] text-white'
                    : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
                }`}
                title="Typography settings"
              >
                <Type className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Aa</span>
              </button>

              {showTypography && (
                <div className="absolute right-0 top-10 w-72 bg-[#161619] border border-white/[0.12] rounded-lg p-4 shadow-2xl z-40 space-y-4">
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#A1A1AA]">Typeface</p>
                    <div className="grid grid-cols-4 gap-1">
                      {[
                        { id: NovelFont.Serif, label: 'Serif' },
                        { id: NovelFont.Sans, label: 'Sans' },
                        { id: NovelFont.Readable, label: 'Lexend' },
                        { id: NovelFont.Mono, label: 'Mono' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => updateTypography({ novelFont: f.id })}
                          className={`py-1.5 text-[11px] rounded transition-colors cursor-pointer ${
                            settings.novelFont === f.id
                              ? 'bg-[#E11D48] text-white font-medium'
                              : 'bg-[#222227] text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#A1A1AA]">Column width</span>
                      <span className="font-mono tabular-nums text-[#F4F4F5]">
                        {settings.novelMeasure}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={480}
                      max={960}
                      step={20}
                      value={settings.novelMeasure}
                      onChange={(e) =>
                        updateTypography({ novelMeasure: Number(e.target.value) })
                      }
                      className="koma-range w-full"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#A1A1AA]">Line height</span>
                      <span className="font-mono tabular-nums text-[#F4F4F5]">
                        {settings.novelLineHeight.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.45}
                      max={2.2}
                      step={0.05}
                      value={settings.novelLineHeight}
                      onChange={(e) =>
                        updateTypography({ novelLineHeight: Number(e.target.value) })
                      }
                      className="koma-range w-full"
                    />
                  </label>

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

                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#A1A1AA]">Alignment</p>
                    <div className="grid grid-cols-2 gap-1">
                      {(['left', 'justify'] as const).map((align) => (
                        <button
                          key={align}
                          type="button"
                          onClick={() => updateTypography({ novelAlign: align })}
                          className={`py-1.5 text-xs capitalize rounded transition-colors cursor-pointer ${
                            settings.novelAlign === align
                              ? 'bg-[#E11D48] text-white font-medium'
                              : 'bg-[#222227] text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {align}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between text-xs text-[#D4D4D8] cursor-pointer">
                    <span>First-line indent</span>
                    <input
                      type="checkbox"
                      checked={settings.novelIndent}
                      onChange={(e) =>
                        updateTypography({ novelIndent: e.target.checked })
                      }
                      className="accent-[#E11D48]"
                    />
                  </label>

                  <label className="flex items-center justify-between text-xs text-[#D4D4D8] cursor-pointer">
                    <span>Underline glossary terms</span>
                    <input
                      type="checkbox"
                      checked={settings.highlightGlossary}
                      onChange={(e) =>
                        onUpdateSettings({ highlightGlossary: e.target.checked })
                      }
                      className="accent-[#E11D48]"
                    />
                  </label>

                  <label className="flex items-center justify-between text-xs text-[#D4D4D8] cursor-pointer">
                    <span>Reading ruler (focus line)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.novelReadingRuler)}
                      onChange={(e) =>
                        onUpdateSettings({ novelReadingRuler: e.target.checked })
                      }
                      className="accent-[#E11D48]"
                    />
                  </label>

                  <label className="flex items-center justify-between text-xs text-[#D4D4D8] cursor-pointer">
                    <span>Bionic reading mode</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.novelBionicMode)}
                      onChange={(e) =>
                        onUpdateSettings({ novelBionicMode: e.target.checked })
                      }
                      className="accent-[#E11D48]"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setShowTypography(false);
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

            <AmbientAudioPopover />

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
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                showDrawer
                  ? 'bg-white/[0.12] text-white'
                  : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              Panel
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

      {/* Read Aloud (Text-to-Speech) Control Bar */}
      {showTtsBar && !focusMode && (
        <div className="shrink-0 border-b border-white/[0.08] bg-[#16161B] px-4 py-2 flex flex-wrap items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => speakFromBlock(Math.max(0, (ttsBlockIdx ?? currentBlockIdx) - 1))}
              aria-label="Previous paragraph"
              className="p-1.5 rounded text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (ttsSpeaking) {
                  stopTts();
                } else {
                  speakFromBlock(ttsBlockIdx ?? currentBlockIdx);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#E11D48] hover:bg-[#BE123C] text-xs font-semibold text-white cursor-pointer"
            >
              {ttsSpeaking ? (
                <>
                  <Pause className="w-3 h-3" aria-hidden="true" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3" aria-hidden="true" />
                  <span>Read Aloud</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => speakFromBlock((ttsBlockIdx ?? currentBlockIdx) + 1)}
              aria-label="Next paragraph"
              className="p-1.5 rounded text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="text-xs font-mono tabular-nums text-[#A1A1AA] pl-1">
              {ttsBlockIdx !== null ? `Reading ¶${ttsBlockIdx + 1}` : `Ready at ¶${currentBlockIdx + 1}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {voices.length > 0 && (
              <select
                aria-label="Speech voice"
                value={settings.ttsVoiceURI}
                onChange={(e) => onUpdateSettings({ ttsVoiceURI: e.target.value })}
                className="bg-[#0C0C0E] border border-white/[0.1] rounded px-2 py-1 text-xs text-[#F4F4F5] max-w-[180px] truncate"
              >
                <option value="">Default voice</option>
                {voices.slice(0, 24).map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Speech speed"
              value={settings.ttsRate}
              onChange={(e) => onUpdateSettings({ ttsRate: Number(e.target.value) })}
              className="bg-[#0C0C0E] border border-white/[0.1] rounded px-2 py-1 text-xs font-mono text-[#F4F4F5]"
            >
              {[0.75, 1.0, 1.25, 1.5, 1.75, 2.0].map((r) => (
                <option key={r} value={r}>
                  {r.toFixed(2)}×
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1 pl-1">
              <Moon className="w-3.5 h-3.5 text-[#A1A1AA]" aria-hidden="true" />
              <select
                aria-label="Sleep timer"
                value={sleepEndAt ? 'active' : '0'}
                onChange={(e) => {
                  const mins = Number(e.target.value);
                  if (mins > 0) setSleepEndAt(Date.now() + mins * 60 * 1000);
                  else setSleepEndAt(null);
                }}
                className="bg-[#0C0C0E] border border-white/[0.1] rounded px-2 py-1 text-xs text-[#F4F4F5]"
              >
                <option value="0">Sleep: Off</option>
                {sleepEndAt && (
                  <option value="active">
                    {Math.floor(sleepLeftSec / 60)}:{String(sleepLeftSec % 60).padStart(2, '0')} left
                  </option>
                )}
                {[5, 15, 30, 60].map((m) => (
                  <option key={m} value={m}>
                    {m}m
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                stopTts();
                setSleepEndAt(null);
                setShowTtsBar(false);
              }}
              aria-label="Close read aloud bar"
              className="p-1 text-[#71717A] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Selection Highlight Floating Popover */}
      {selectionDraft && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,440px)] bg-[#16161B] border border-white/[0.16] rounded-lg p-3.5 shadow-2xl space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#F4F4F5]">
              <Highlighter className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
              <span>Save highlight</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectionDraft(null)}
              aria-label="Dismiss highlight"
              className="text-[#71717A] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <p className="text-xs font-serif italic text-[#D4D4D8] line-clamp-2">
            “{selectionDraft.text}”
          </p>

          <input
            type="text"
            value={selectionDraft.note}
            onChange={(e) =>
              setSelectionDraft((prev) => (prev ? { ...prev, note: e.target.value } : null))
            }
            placeholder="Optional note..."
            className="w-full px-2.5 py-1.5 text-xs rounded bg-[#0C0C0E] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
          />

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              {(Object.values(HighlightColor) as HighlightColor[]).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() =>
                    setSelectionDraft((prev) => (prev ? { ...prev, color } : null))
                  }
                  aria-label={`Highlight color ${color}`}
                  className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                    HIGHLIGHT_COLOR_MAP[color].swatch
                  } ${
                    selectionDraft.color === color
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-[#16161B] scale-105'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={handleSaveHighlight}
              className="px-3 py-1.5 text-xs font-semibold rounded bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer"
            >
              Save Highlight
            </button>
          </div>
        </div>
      )}

      {/* Focus Mode Floating Exit Controls */}
      {focusMode && (
        <div
          className={`fixed bottom-5 right-5 z-40 flex items-center gap-2 transition-opacity duration-200 ${
            zenHudVisible ? 'opacity-100' : 'opacity-20 hover:opacity-100'
          }`}
        >
          <span className="px-3 py-1.5 rounded-md bg-[#0C0C0E]/85 border border-white/[0.12] text-xs font-mono tabular-nums text-[#F4F4F5] backdrop-blur-sm">
            {Math.round(scrollPct)}% · ¶{currentBlockIdx + 1}
            {remainingMinutes > 0 ? ` · ~${remainingMinutes}m` : ''}
          </span>
          <button
            type="button"
            onClick={() => setAutoScrolling((prev) => !prev)}
            className="p-2 rounded-md bg-[#0C0C0E]/85 border border-white/[0.12] text-[#F4F4F5] hover:bg-[#E11D48] transition-colors cursor-pointer"
            aria-label={autoScrolling ? 'Pause auto-scroll' : 'Start auto-scroll'}
          >
            {autoScrolling ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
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

      {/* Main Split: Progress Sidebar + Editorial Column + Multi-Tab Sidebar */}
      <div className="flex-1 flex min-h-0">
        {(settings.showProgressSidebar ?? true) && !focusMode && (
          <ProgressSidebar
            series={series}
            currentChapter={chapter}
            completedChapterIds={completedChapterIds}
            currentUnitIndex={currentBlockIdx}
            totalUnits={blocks.length}
            unitLabel="paragraph"
            chapterProgressPct={scrollPct}
            estMinutesLeft={remainingMinutes}
            isCurrentCompleted={completedChapterIds.includes(chapter.id)}
            onScrubChapter={(frac) => {
              const clamped = Math.max(0, Math.min(1, frac));
              const el = scrollRef.current;
              if (el) {
                const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
                el.scrollTo({ top: maxScroll * clamped, behavior: 'smooth' });
              }
            }}
            onSelectChapter={(chId) => onSelectChapter(chId, 0, 0)}
            onToggleCurrentComplete={() => onToggleChapterComplete(chapter.id)}
            onClose={() => onUpdateSettings({ showProgressSidebar: false })}
          />
        )}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onWheel={() => {
            if (autoScrolling) setAutoScrolling(false);
          }}
          className={`flex-1 overflow-y-auto koma-scroll transition-colors duration-200 ${theme.canvas}`}
        >
          <article
            className={`mx-auto px-6 sm:px-10 py-14 sm:py-16 ${fontClass} ${theme.text}`}
            style={{
              maxWidth: `${settings.novelMeasure + 80}px`,
              fontSize: `${settings.novelFontSize}px`,
              lineHeight: settings.novelLineHeight,
              textAlign: settings.novelAlign,
            }}
          >
            <header className={`mb-10 pb-6 border-b ${theme.rule} font-sans`}>
              <p className={`text-xs ${theme.muted}`}>
                {series.title}
                {totalWords > 0
                  ? ` · ${totalWords.toLocaleString()} words · ~${totalPages} ${
                      totalPages === 1 ? 'page' : 'pages'
                    }`
                  : ''}
                {chapterIllustrations.length > 0
                  ? ` · ${chapterIllustrations.length} ${
                      chapterIllustrations.length === 1 ? 'illustration' : 'illustrations'
                    }`
                  : ''}
                {remainingMinutes > 0 ? ` · ~${remainingMinutes} min left` : ''}
              </p>
            </header>

            <div>
              {blocks.map((block, idx) => {
                const marginBottom = `${settings.novelParagraphSpacing}em`;
                const isSpoken = ttsBlockIdx === idx && ttsSpeaking;
                const blockHls = chapterHighlights.filter((h) => h.blockIndex === idx);
                const glossaryList = settings.highlightGlossary ? seriesGlossary : [];

                if (block.type === 'heading') {
                  const headingClass =
                    block.level === 1
                      ? 'font-display text-3xl sm:text-4xl font-bold tracking-tight mt-2 mb-6 leading-tight text-left'
                      : block.level === 2
                        ? 'font-display text-2xl font-semibold tracking-tight mt-8 mb-4 leading-snug text-left'
                        : 'font-display text-lg font-semibold mt-6 mb-3 text-left';
                  return (
                    <h2
                      key={block.id}
                      ref={(el) => {
                        blockRefs.current[idx] = el;
                      }}
                      className={`${headingClass} ${isSpoken ? 'ring-1 ring-[#E11D48]/60 rounded px-2 -mx-2' : ''}`}
                    >
                      {block.text}
                    </h2>
                  );
                }

                if (block.type === 'divider') {
                  return (
                    <div
                      key={block.id}
                      ref={(el) => {
                        blockRefs.current[idx] = el;
                      }}
                      className={`my-9 flex items-center justify-center gap-3 ${theme.muted}`}
                      aria-hidden="true"
                    >
                      <span className={`h-px w-10 border-t ${theme.rule}`} />
                      <span className="text-xs tracking-widest">◆</span>
                      <span className={`h-px w-10 border-t ${theme.rule}`} />
                    </div>
                  );
                }

                if (block.type === 'blockquote') {
                  const dimmed =
                    Boolean(settings.novelReadingRuler) &&
                    !isSpoken &&
                    idx !== currentBlockIdx;
                  return (
                    <blockquote
                      key={block.id}
                      ref={(el) => {
                        blockRefs.current[idx] = el;
                      }}
                      onMouseUp={() => handleTextMouseUp(idx)}
                      style={{ marginBottom }}
                      className={`px-6 py-4 rounded-md border transition-opacity duration-200 ${theme.quoteBorder} ${theme.quoteText} ${
                        isSpoken ? 'ring-1 ring-[#E11D48]/60' : ''
                      } ${dimmed ? 'opacity-30 hover:opacity-100' : 'opacity-100'}`}
                    >
                      {renderStyledRuns(
                        block.runs,
                        blockHls,
                        glossaryList,
                        theme.isLight,
                        handleGlossaryClick,
                        handleFootnoteClick,
                        Boolean(settings.novelBionicMode)
                      )}
                    </blockquote>
                  );
                }

                if (block.type === 'image') {
                  const isFailed = failedImages[block.id];
                  const illustOrder = chapterIllustrations.findIndex(
                    (entry) => entry.block.id === block.id
                  );
                  return (
                    <figure
                      key={block.id}
                      ref={(el) => {
                        blockRefs.current[idx] = el;
                      }}
                      className="my-10 flex flex-col items-center gap-3 font-sans"
                    >
                      {isFailed ? (
                        <div
                          className={`w-full py-12 px-6 rounded-md border ${theme.rule} text-center space-y-1`}
                        >
                          <p className={`text-sm font-medium ${theme.text}`}>
                            {block.alt || 'Illustration'}
                          </p>
                          <p className={`text-xs ${theme.muted}`}>
                            Unable to load this embedded illustration.
                          </p>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setLightboxSource('chapter');
                            setLightboxIdx(illustOrder >= 0 ? illustOrder : 0);
                            setLightboxZoomed(false);
                          }}
                          className="group relative block max-w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E11D48] rounded-md overflow-hidden"
                          aria-label={`View illustration full size: ${block.alt}`}
                        >
                          <img
                            src={block.url}
                            alt={block.alt}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [block.id]: true }))
                            }
                            className={`max-w-full max-h-[82vh] w-auto object-contain block rounded-md border ${theme.rule}`}
                          />
                          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0C0C0E]/80 text-[11px] font-medium text-[#F4F4F5] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                            <Expand className="w-3 h-3" aria-hidden="true" />
                            <span>Expand</span>
                          </span>
                        </button>
                      )}
                      {block.caption && (
                        <figcaption className={`text-xs ${theme.muted} text-center max-w-[54ch]`}>
                          {block.caption}
                        </figcaption>
                      )}
                    </figure>
                  );
                }

                return (
                  <p
                    key={block.id}
                    ref={(el) => {
                      blockRefs.current[idx] = el;
                    }}
                    onMouseUp={() => handleTextMouseUp(idx)}
                    style={{
                      marginBottom,
                      textIndent: settings.novelIndent ? '1.8em' : undefined,
                    }}
                    className={`rounded transition-all duration-200 ${
                      isSpoken
                        ? theme.isLight
                          ? 'bg-[#E11D48]/10 px-2 -mx-2'
                          : 'bg-[#E11D48]/15 px-2 -mx-2'
                        : ''
                    } ${
                      settings.novelReadingRuler && !isSpoken && idx !== currentBlockIdx
                        ? 'opacity-30 hover:opacity-100'
                        : 'opacity-100'
                    }`}
                  >
                    {renderStyledRuns(
                      block.runs,
                      blockHls,
                      glossaryList,
                      theme.isLight,
                      handleGlossaryClick,
                      handleFootnoteClick,
                      Boolean(settings.novelBionicMode)
                    )}
                  </p>
                );
              })}
            </div>

            <footer
              className={`mt-16 pt-8 border-t ${theme.rule} flex flex-col items-center text-center gap-5 font-sans`}
            >
              <div className="space-y-1">
                <p className={`text-xs ${theme.muted}`}>End of chapter</p>
                <p className="font-display text-lg font-semibold">{chapter.name}</p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onToggleChapterComplete(chapter.id)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    isChapterCompleted
                      ? 'border-[#E11D48]/60 bg-[#E11D48]/15 text-[#E11D48]'
                      : `${theme.rule} hover:border-[#E11D48]/50 ${theme.text}`
                  }`}
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isChapterCompleted ? 'Marked as Read' : 'Mark as Read'}</span>
                </button>

                {prevChapter && (
                  <button
                    type="button"
                    onClick={() => onSelectChapter(prevChapter.id, 0, 0)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md border ${theme.rule} ${theme.text} hover:border-white/30 transition-colors cursor-pointer`}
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
            </footer>
          </article>
        </div>

        {/* Multi-Tab Sidebar: TOC / Search / Pins / Glossary */}
        {showDrawer && !focusMode && (
          <aside className="hidden lg:flex w-[320px] shrink-0 border-l border-white/[0.08] bg-[#111114] flex-col min-h-0">
            <div className="px-2.5 pt-2.5 pb-2 border-b border-white/[0.08] grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'toc', label: 'TOC' },
                  { id: 'search', label: 'Search' },
                  { id: 'pins', label: 'Pins' },
                  { id: 'glossary', label: 'Glossary' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDrawerTab(tab.id)}
                  className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                    drawerTab === tab.id
                      ? 'bg-white/[0.12] text-white'
                      : 'text-[#71717A] hover:text-[#D4D4D8]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Tab 1: Table of Contents */}
            {drawerTab === 'toc' && (
              <div className="flex-1 overflow-y-auto koma-scroll p-2.5 space-y-1">
                {seriesCounts.words > 0 && (
                  <div className="px-3 py-2 mb-1 rounded-md bg-white/[0.03] border border-white/[0.06] flex items-center justify-between text-[11px] font-mono tabular-nums text-[#A1A1AA]">
                    <span>{seriesCounts.words.toLocaleString()} words</span>
                    <span>~{seriesCounts.pages.toLocaleString()} pp total</span>
                  </div>
                )}
                {series.chapters.map((ch, idx) => {
                  const isCurrent = ch.id === chapter.id;
                  const isDone = completedChapterIds.includes(ch.id);
                  const chWords = ch.wordCount ?? 0;
                  const chPages = chWords > 0 ? estimateNovelPages(chWords) : 0;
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
                        <p className="text-[11px] text-[#71717A] truncate font-mono tabular-nums">
                          {chWords > 0
                            ? `${chWords.toLocaleString()}w · ~${chPages} pp`
                            : ch.subtitle || `${ch.blocks?.length ?? 0} blocks`}
                        </p>
                      </div>
                      {isDone && (
                        <Check className="w-3.5 h-3.5 text-[#E11D48] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Tab 2: Full-Book Search */}
            {drawerTab === 'search' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="p-3 border-b border-white/[0.08]">
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search across all chapters..."
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-md bg-[#18181B] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto koma-scroll p-3 space-y-2">
                  {searchQuery.trim().length < 2 ? (
                    <p className="text-xs text-[#71717A] text-center py-8">
                      Type at least 2 characters to search every chapter in this book.
                    </p>
                  ) : searchResults.length === 0 ? (
                    <p className="text-xs text-[#71717A] text-center py-8">
                      No matches found for “{searchQuery}”.
                    </p>
                  ) : (
                    searchResults.map((res, i) => (
                      <button
                        key={`${res.chapterId}-${res.blockIdx}-${i}`}
                        type="button"
                        onClick={() => onSelectChapter(res.chapterId, res.blockIdx, 0)}
                        className="w-full text-left p-2.5 rounded-md bg-[#18181B]/80 hover:bg-[#222227] border border-white/[0.06] space-y-1 transition-colors cursor-pointer"
                      >
                        <p className="text-[11px] font-medium text-[#E11D48] truncate">
                          {res.chapterName} · ¶{res.blockIdx + 1}
                        </p>
                        <p className="text-xs font-serif text-[#D4D4D8] line-clamp-3">
                          {res.snippet}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Tab 3: Bookmarks & Highlights */}
            {drawerTab === 'pins' && (
              <>
                <div className="p-3.5 border-b border-white/[0.08] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#D4D4D8]">Bookmark paragraph</span>
                    <span className="text-[11px] font-mono tabular-nums text-[#71717A]">
                      ¶{currentBlockIdx + 1} · {Math.round(currentRatio * 100)}%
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
                      placeholder="Optional note..."
                      className="w-full px-3 py-1.5 text-xs rounded-md bg-[#18181B] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                    />
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Save Bookmark</span>
                    </button>
                  </form>
                </div>

                <div className="px-3.5 py-2 border-b border-white/[0.06] flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowAllPins(false)}
                    className={`px-2 py-1 text-xs rounded transition-colors cursor-pointer ${
                      !showAllPins
                        ? 'bg-white/[0.1] text-white font-medium'
                        : 'text-[#71717A] hover:text-[#D4D4D8]'
                    }`}
                  >
                    This Book
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllPins(true)}
                    className={`px-2 py-1 text-xs rounded transition-colors cursor-pointer ${
                      showAllPins
                        ? 'bg-white/[0.1] text-white font-medium'
                        : 'text-[#71717A] hover:text-[#D4D4D8]'
                    }`}
                  >
                    All
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto koma-scroll p-3 space-y-4">
                  {/* Bookmarks list */}
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium text-[#71717A]">
                      Bookmarks ({visibleBookmarks.length})
                    </p>
                    {visibleBookmarks.length === 0 ? (
                      <p className="text-[11px] text-[#52525B]">Press B to pin a passage.</p>
                    ) : (
                      visibleBookmarks.map((bm) => (
                        <div
                          key={bm.id}
                          className="p-2.5 rounded-md bg-[#18181B]/70 hover:bg-[#1E1E22] border border-white/[0.06] flex items-start gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => onJumpBookmark(bm)}
                            className="flex-1 min-w-0 text-left space-y-0.5 cursor-pointer"
                          >
                            <p className="text-xs font-medium text-[#F4F4F5] line-clamp-1">
                              {bm.label}
                            </p>
                            {bm.excerpt && (
                              <p className="text-[11px] italic font-serif text-[#A1A1AA] line-clamp-2">
                                “{bm.excerpt}”
                              </p>
                            )}
                            <p className="text-[11px] font-mono tabular-nums text-[#E11D48]">
                              {bm.isNovel ? `¶${bm.pageIndex + 1}` : `Page ${bm.pageIndex + 1}`} ·{' '}
                              {Math.round(bm.pageRatio * 100)}%
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteBookmark(bm.id)}
                            aria-label={`Delete bookmark ${bm.label}`}
                            className="p-1 text-[#52525B] hover:text-[#E11D48] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Highlights list */}
                  <div className="space-y-2 border-t border-white/[0.06] pt-3">
                    <p className="text-[11px] font-medium text-[#71717A]">
                      Highlights ({visibleHighlights.length})
                    </p>
                    {visibleHighlights.length === 0 ? (
                      <p className="text-[11px] text-[#52525B]">
                        Select any sentence to highlight it.
                      </p>
                    ) : (
                      visibleHighlights.map((hl) => (
                        <div
                          key={hl.id}
                          className="p-2.5 rounded-md bg-[#18181B]/70 hover:bg-[#1E1E22] border border-white/[0.06] flex items-start gap-2"
                        >
                          <span
                            className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${HIGHLIGHT_COLOR_MAP[hl.color].swatch}`}
                          />
                          <button
                            type="button"
                            onClick={() => onJumpHighlight(hl)}
                            className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                          >
                            <p className="text-xs font-serif italic text-[#F4F4F5] line-clamp-3">
                              “{hl.text}”
                            </p>
                            {hl.note && (
                              <p className="text-[11px] text-[#A1A1AA] line-clamp-2">{hl.note}</p>
                            )}
                            <p className="text-[10px] font-mono tabular-nums text-[#71717A]">
                              ¶{hl.blockIndex + 1} · {hl.chapterName}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteHighlight(hl.id)}
                            aria-label="Delete highlight"
                            className="p-1 text-[#52525B] hover:text-[#E11D48] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}

            {/* Tab 4: Character & Term Glossary */}
            {drawerTab === 'glossary' && (
              <div className="flex-1 flex flex-col min-h-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!glossTerm.trim() || !glossNote.trim()) return;
                    onAddGlossaryEntry(glossTerm.trim(), glossCategory, glossNote.trim());
                    setGlossTerm('');
                    setGlossNote('');
                  }}
                  className="p-3 border-b border-white/[0.08] space-y-2"
                >
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={glossTerm}
                      onChange={(e) => setGlossTerm(e.target.value)}
                      placeholder="Name or term..."
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded bg-[#18181B] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                    />
                    <select
                      value={glossCategory}
                      onChange={(e) => setGlossCategory(e.target.value)}
                      aria-label="Glossary category"
                      className="px-2 py-1.5 text-xs rounded bg-[#18181B] border border-white/[0.1] text-[#F4F4F5]"
                    >
                      <option value="Character">Character</option>
                      <option value="Place">Place</option>
                      <option value="Item">Item</option>
                      <option value="Term">Term</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={glossNote}
                    onChange={(e) => setGlossNote(e.target.value)}
                    placeholder="Short bio or reminder note..."
                    className="w-full px-2.5 py-1.5 text-xs rounded bg-[#18181B] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                  />
                  <button
                    type="submit"
                    className="w-full py-1.5 text-xs font-semibold rounded bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer"
                  >
                    Add Glossary Entry
                  </button>
                </form>

                <div className="flex-1 overflow-y-auto koma-scroll p-3 space-y-2">
                  {seriesGlossary.length === 0 ? (
                    <p className="text-xs text-[#71717A] text-center py-8">
                      Track characters, factions, and places for this light novel.
                    </p>
                  ) : (
                    seriesGlossary.map((entry) => (
                      <div
                        key={entry.id}
                        className="p-2.5 rounded-md bg-[#18181B]/70 border border-white/[0.06] space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#F4F4F5] truncate">
                              {entry.term}
                            </p>
                            <p className="text-[11px] text-[#E11D48]">{entry.category}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDeleteGlossaryEntry(entry.id)}
                            aria-label={`Delete ${entry.term}`}
                            className="p-1 text-[#52525B] hover:text-[#E11D48] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <p className="text-[11px] text-[#A1A1AA] leading-relaxed">{entry.note}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery(entry.term);
                            setDrawerTab('search');
                          }}
                          className="text-[11px] font-medium text-[#D4D4D8] hover:text-[#E11D48] cursor-pointer"
                        >
                          Find mentions →
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Color Insert & Illustration Gallery Modal */}
      {showGalleryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Illustration gallery"
          className="fixed inset-0 z-50 bg-[#050507]/95 backdrop-blur-sm flex flex-col"
          onClick={() => setShowGalleryModal(false)}
        >
          <div
            className="shrink-0 px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Illustrations — {series.title}
              </h2>
              <p className="text-xs text-[#A1A1AA]">
                {seriesGallery.length} {seriesGallery.length === 1 ? 'plate' : 'plates'} collected across all chapters
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGalleryModal(false)}
              aria-label="Close gallery"
              className="p-2 rounded-md bg-white/[0.08] hover:bg-[#E11D48] text-white cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div
            className="flex-1 overflow-y-auto koma-scroll p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-w-[1200px] mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {seriesGallery.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setLightboxSource('series');
                    setLightboxIdx(idx);
                    setLightboxZoomed(false);
                  }}
                  className="group text-left bg-[#141417] border border-white/[0.08] hover:border-[#E11D48]/70 rounded-lg overflow-hidden transition-colors cursor-pointer"
                >
                  <div className="aspect-[4/3] bg-[#0C0C0E] overflow-hidden flex items-center justify-center">
                    <img
                      src={item.url}
                      alt={item.alt}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </div>
                  <div className="p-3 space-y-0.5">
                    <p className="text-xs font-medium text-[#F4F4F5] truncate">
                      {item.caption || item.alt}
                    </p>
                    <p className="text-[11px] text-[#71717A] truncate">{item.chapterName}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Illustration Lightbox */}
      {lightboxIdx !== null && activeLightboxItems[lightboxIdx] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Illustration viewer"
          className="fixed inset-0 z-[60] bg-[#050507]/95 backdrop-blur-sm flex flex-col"
          onClick={() => {
            setLightboxIdx(null);
            setLightboxZoomed(false);
          }}
        >
          <div
            className="shrink-0 px-6 py-4 flex items-center justify-between gap-4 border-b border-white/[0.08]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">
                {activeLightboxItems[lightboxIdx].caption ||
                  activeLightboxItems[lightboxIdx].alt}
              </p>
              <p className="text-xs font-mono tabular-nums text-[#A1A1AA]">
                {activeLightboxItems[lightboxIdx].chapterName} · {lightboxIdx + 1} /{' '}
                {activeLightboxItems.length}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLightboxZoomed((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white cursor-pointer"
              >
                {lightboxZoomed ? (
                  <>
                    <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Fit Screen</span>
                  </>
                ) : (
                  <>
                    <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Zoom In</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLightboxIdx(null);
                  setLightboxZoomed(false);
                }}
                aria-label="Close illustration viewer"
                className="p-2 rounded-md bg-white/[0.08] hover:bg-[#E11D48] text-white cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 overflow-auto koma-scroll flex items-center justify-center p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            {lightboxIdx > 0 && (
              <button
                type="button"
                onClick={() => {
                  setLightboxIdx(lightboxIdx - 1);
                  setLightboxZoomed(false);
                }}
                aria-label="Previous illustration"
                className="fixed left-5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-[#111114]/90 border border-white/[0.15] text-white hover:bg-[#E11D48] cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>
            )}

            <img
              src={activeLightboxItems[lightboxIdx].url}
              alt={activeLightboxItems[lightboxIdx].alt}
              referrerPolicy="no-referrer"
              onClick={() => setLightboxZoomed((prev) => !prev)}
              className={
                lightboxZoomed
                  ? 'max-w-none w-auto h-auto cursor-zoom-out rounded'
                  : 'max-w-full max-h-full object-contain cursor-zoom-in rounded'
              }
            />

            {lightboxIdx + 1 < activeLightboxItems.length && (
              <button
                type="button"
                onClick={() => {
                  setLightboxIdx(lightboxIdx + 1);
                  setLightboxZoomed(false);
                }}
                aria-label="Next illustration"
                className="fixed right-5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-[#111114]/90 border border-white/[0.15] text-white hover:bg-[#E11D48] cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Clickable Inline Footnote Popup */}
      {activeFootnote && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={`Footnote ${activeFootnote.label}`}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-[92vw] max-w-md bg-[#16161B] border border-white/[0.16] rounded-lg shadow-2xl p-4 space-y-2"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-mono font-semibold text-[#E11D48]">
              Footnote {activeFootnote.label}
            </span>
            <button
              type="button"
              onClick={() => setActiveFootnote(null)}
              aria-label="Close footnote"
              className="p-1 rounded text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs leading-relaxed text-[#E4E4E7]">{activeFootnote.text}</p>
        </div>
      )}
    </div>
  );
}
