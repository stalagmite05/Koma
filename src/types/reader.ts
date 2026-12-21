import type { SeriesTrackerInfo } from '../utils/anilist';

export enum FitMode {
  FitWidth = 'fit_width',
  FitWidthClamped = 'fit_width_clamped',
  FitHeight = 'fit_height',
  Original = 'original',
  CustomZoom = 'custom_zoom',
}

export enum ComicLayoutMode {
  Vertical = 'vertical',
  Single = 'single',
  Double = 'double',
}

export enum ReadingDirection {
  LTR = 'ltr',
  RTL = 'rtl',
}

export enum ReaderCanvas {
  Obsidian = 'obsidian',
  Slate = 'slate',
  Paper = 'paper',
}

export enum NovelTheme {
  Obsidian = 'obsidian',
  Charcoal = 'charcoal',
  Sepia = 'sepia',
  Paper = 'paper',
}

export enum NovelFont {
  Serif = 'serif',
  Sans = 'sans',
  Readable = 'readable',
  Mono = 'mono',
}

export enum ActiveView {
  Library = 'library',
  Browse = 'browse',
  Reader = 'reader',
  Stats = 'stats',
}

export enum ReadingStatus {
  Reading = 'reading',
  PlanToRead = 'plan_to_read',
  Completed = 'completed',
  OnHold = 'on_hold',
}

export const READING_STATUS_OPTIONS: { id: ReadingStatus; label: string }[] = [
  { id: ReadingStatus.Reading, label: 'Reading' },
  { id: ReadingStatus.PlanToRead, label: 'Plan to Read' },
  { id: ReadingStatus.Completed, label: 'Completed' },
  { id: ReadingStatus.OnHold, label: 'On Hold' },
];

export enum LibrarySortMode {
  Recent = 'recent',
  Title = 'title',
  Progress = 'progress',
  Added = 'added',
  Favorites = 'favorites',
  Rating = 'rating',
}

export enum HighlightColor {
  Amber = 'amber',
  Crimson = 'crimson',
  Slate = 'slate',
  Sage = 'sage',
}

export type MediaType = 'comic' | 'novel';

export interface FitModeOption {
  id: FitMode;
  label: string;
  shortLabel: string;
  shortcut: string;
}

export const FIT_MODE_OPTIONS: FitModeOption[] = [
  { id: FitMode.FitWidth, label: 'Fit Width', shortLabel: 'Width', shortcut: '1' },
  { id: FitMode.FitWidthClamped, label: 'Fit Width (Clamped)', shortLabel: 'Clamped', shortcut: '2' },
  { id: FitMode.FitHeight, label: 'Fit Height', shortLabel: 'Height', shortcut: '3' },
  { id: FitMode.Original, label: 'Original (1:1)', shortLabel: '1:1', shortcut: '4' },
  { id: FitMode.CustomZoom, label: 'Custom Zoom', shortLabel: 'Zoom', shortcut: '5' },
];

export interface ImageFilterSettings {
  brightness: number; // 50..150 (%)
  contrast: number; // 50..160 (%)
  sepia: number; // 0..60 (%)
  invert: boolean;
  marginTrimPct: number; // 0..12 (%) horizontal trim per side
}

export const DEFAULT_IMAGE_FILTERS: ImageFilterSettings = {
  brightness: 100,
  contrast: 100,
  sepia: 0,
  invert: false,
  marginTrimPct: 0,
};

export interface ComicPage {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
  alt: string;
}

export interface TextRun {
  text: string;
  italic?: boolean;
  bold?: boolean;
  /** When present, renders as a clickable inline footnote superscript/reference. */
  footnoteId?: string;
}

export type NovelBlock =
  | {
      id: string;
      type: 'heading';
      level: 1 | 2 | 3;
      text: string;
    }
  | {
      id: string;
      type: 'paragraph';
      runs: TextRun[];
    }
  | {
      id: string;
      type: 'blockquote';
      runs: TextRun[];
    }
  | {
      id: string;
      type: 'divider';
    }
  | {
      id: string;
      type: 'image';
      url: string;
      alt: string;
      caption?: string;
    };

export interface WatchedChapterFileRef {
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

export interface WatchChapterSource {
  files: WatchedChapterFileRef[];
  stampNestedName?: boolean;
}

export interface Chapter {
  id: string;
  name: string;
  subtitle?: string;
  contentType: 'images' | 'novel';
  pages: ComicPage[];
  blocks?: NovelBlock[];
  footnotes?: Record<string, string>;
  wordCount?: number;
  illustrationCount?: number;
  sourceType: 'sample' | 'cbz' | 'cbr' | 'pdf' | 'folder' | 'epub' | 'text';
  watchSource?: WatchChapterSource;
  estimatedPages?: number;
  hasPersistedMedia?: boolean;
}

export interface Series {
  id: string;
  mediaType: MediaType;
  title: string;
  author: string;
  formatLabel: string;
  coverUrl: string;
  chapters: Chapter[];
  description: string;
  isLocal: boolean;
  addedAt?: number;
  defaultDirection?: ReadingDirection;
  volume?: string;
  watchKey?: string;
}

export interface SeriesMeta {
  seriesId: string;
  status: ReadingStatus;
  tags: string[];
  notes: string;
  favorite?: boolean;
  upNext?: boolean;
  rating?: number; // 1..5 stars
  collections?: string[];
  titleOverride?: string;
  authorOverride?: string;
  descriptionOverride?: string;
  coverUrlOverride?: string;
  chapterNameOverrides?: Record<string, string>;
  hiddenChapterIds?: string[];
  chapterOrder?: string[];
  imageFilters?: ImageFilterSettings;
  tracker?: SeriesTrackerInfo;
  updatedAt: number;
}

export interface ReadingProgress {
  seriesId: string;
  chapterId: string;
  chapterName: string;
  /** For comics: 0-based page index. For light novels: 0-based block/paragraph index. */
  pageIndex: number;
  /** 0.0 .. 1.0 scrolled within the current page or paragraph */
  pageRatio: number;
  completedChapterIds: string[];
  updatedAt: number;
}

export interface Bookmark {
  id: string;
  seriesId: string;
  seriesTitle: string;
  chapterId: string;
  chapterName: string;
  pageIndex: number;
  pageRatio: number;
  label: string;
  thumbnailUrl?: string;
  excerpt?: string;
  isNovel?: boolean;
  createdAt: number;
}

export interface Highlight {
  id: string;
  seriesId: string;
  seriesTitle: string;
  chapterId: string;
  chapterName: string;
  blockIndex: number;
  text: string;
  note: string;
  color: HighlightColor;
  createdAt: number;
}

export interface GlossaryEntry {
  id: string;
  seriesId: string;
  term: string;
  category: string;
  note: string;
  createdAt: number;
}

export interface ReadingSessionEntry {
  id: string;
  seriesId: string;
  seriesTitle: string;
  chapterId: string;
  chapterName: string;
  mediaType: MediaType;
  pagesRead: number;
  wordsRead: number;
  durationSec: number;
  dateKey: string; // YYYY-MM-DD
  endedAt: number;
}

export interface ReadingGoals {
  dailyMinutes: number;
  yearlyChapters: number;
}

export const DEFAULT_READING_GOALS: ReadingGoals = {
  dailyMinutes: 20,
  yearlyChapters: 52,
};

export interface ReadingStats {
  totalPagesRead: number;
  totalWordsRead: number;
  totalSecondsRead: number;
  /** Active reading seconds keyed by YYYY-MM-DD */
  dailySeconds: Record<string, number>;
  recentSessions: ReadingSessionEntry[];
  goals?: ReadingGoals;
}

export const EMPTY_READING_STATS: ReadingStats = {
  totalPagesRead: 0,
  totalWordsRead: 0,
  totalSecondsRead: 0,
  dailySeconds: {},
  recentSessions: [],
  goals: { ...DEFAULT_READING_GOALS },
};

export type KeybindAction =
  | 'nextPage'
  | 'prevPage'
  | 'toggleZen'
  | 'addBookmark'
  | 'toggleAutoScroll'
  | 'toggleSpreadOffset'
  | 'toggleLoupe'
  | 'showHelp';

export type KeybindMap = Record<KeybindAction, string>;

export const KEYBIND_LABELS: { action: KeybindAction; label: string; description: string }[] = [
  { action: 'nextPage', label: 'Next page / block', description: 'Advance forward in the chapter' },
  { action: 'prevPage', label: 'Previous page / block', description: 'Step backward in the chapter' },
  { action: 'toggleZen', label: 'Fullscreen / Zen mode', description: 'Hide all chrome and go fullscreen' },
  { action: 'addBookmark', label: 'Add bookmark', description: 'Save current page or paragraph' },
  { action: 'toggleAutoScroll', label: 'Auto-scroll', description: 'Start or pause automatic scrolling' },
  { action: 'toggleSpreadOffset', label: 'Spread +1 offset', description: 'Shift two-page spread pairing by one page' },
  { action: 'toggleLoupe', label: 'Zoom loupe', description: 'Toggle magnifying lens over scans' },
  { action: 'showHelp', label: 'Shortcuts panel', description: 'Open or close this cheat sheet' },
];

export const DEFAULT_KEYBINDS: KeybindMap = {
  nextPage: 'ArrowRight',
  prevPage: 'ArrowLeft',
  toggleZen: 'f',
  addBookmark: 'b',
  toggleAutoScroll: ' ',
  toggleSpreadOffset: 'o',
  toggleLoupe: 'z',
  showHelp: '?',
};

export interface ReaderSettings {
  fitMode: FitMode;
  maxClampWidth: number;
  zoomPct: number;
  pageGap: number;
  canvas: ReaderCanvas;
  showPageNumbers: boolean;
  showProgressSidebar?: boolean;
  comicLayout: ComicLayoutMode;
  readingDirection: ReadingDirection;
  coverSinglePage: boolean;
  spreadOffset: 0 | 1;
  autoScrollSpeed: number; // px per second
  loupeEnabled: boolean;
  loupeZoom: number;
  imageFilters: ImageFilterSettings;
  // Light novel typography & audio controls
  novelFont: NovelFont;
  novelFontSize: number;
  novelLineHeight: number;
  novelMeasure: number;
  novelAlign: 'left' | 'justify';
  novelTheme: NovelTheme;
  novelIndent: boolean;
  novelParagraphSpacing: number;
  novelReadingRuler?: boolean;
  novelBionicMode?: boolean;
  ttsRate: number;
  ttsVoiceURI: string;
  highlightGlossary: boolean;
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  fitMode: FitMode.FitWidthClamped,
  maxClampWidth: 860,
  zoomPct: 100,
  pageGap: 10,
  canvas: ReaderCanvas.Obsidian,
  showPageNumbers: true,
  showProgressSidebar: true,
  comicLayout: ComicLayoutMode.Vertical,
  readingDirection: ReadingDirection.RTL,
  coverSinglePage: true,
  spreadOffset: 0,
  autoScrollSpeed: 65,
  loupeEnabled: false,
  loupeZoom: 2.2,
  imageFilters: { ...DEFAULT_IMAGE_FILTERS },
  novelFont: NovelFont.Serif,
  novelFontSize: 18,
  novelLineHeight: 1.85,
  novelMeasure: 680,
  novelAlign: 'left',
  novelTheme: NovelTheme.Obsidian,
  novelIndent: false,
  novelParagraphSpacing: 1.15,
  novelReadingRuler: false,
  novelBionicMode: false,
  ttsRate: 1.0,
  ttsVoiceURI: '',
  highlightGlossary: true,
};

export interface BackupPayload {
  version: number;
  exportedAt: string;
  progressMap: Record<string, ReadingProgress>;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  glossary: GlossaryEntry[];
  seriesMeta: Record<string, SeriesMeta>;
  settings: ReaderSettings;
  stats?: ReadingStats;
  keybinds?: KeybindMap;
}
