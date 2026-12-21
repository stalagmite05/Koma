import {
  BackupPayload,
  Bookmark,
  DEFAULT_IMAGE_FILTERS,
  DEFAULT_KEYBINDS,
  DEFAULT_READER_SETTINGS,
  EMPTY_READING_STATS,
  GlossaryEntry,
  Highlight,
  KeybindMap,
  ReaderSettings,
  ReadingProgress,
  ReadingStats,
  SeriesMeta,
} from '../types/reader';

const PROGRESS_KEY = 'koma_reading_progress_v1';
const BOOKMARKS_KEY = 'koma_bookmarks_v1';
const HIGHLIGHTS_KEY = 'koma_highlights_v1';
const GLOSSARY_KEY = 'koma_glossary_v1';
const SERIES_META_KEY = 'koma_series_meta_v1';
const SETTINGS_KEY = 'koma_reader_settings_v1';
const STATS_KEY = 'koma_reading_stats_v1';
const KEYBINDS_KEY = 'koma_keybinds_v1';

export type ProgressMap = Record<string, ReadingProgress>;
export type SeriesMetaMap = Record<string, SeriesMeta>;

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadProgressMap(): ProgressMap {
  return safeRead<ProgressMap>(PROGRESS_KEY, {});
}

export function saveProgressMap(map: ProgressMap): void {
  safeWrite(PROGRESS_KEY, map);
}

export function loadBookmarks(): Bookmark[] {
  const existing = safeRead<Bookmark[] | null>(BOOKMARKS_KEY, null);
  if (!Array.isArray(existing)) return [];
  const cleaned = existing.filter(
    (b) => b.id !== 'seed-bm-1' && !b.thumbnailUrl?.startsWith('blob:')
  );
  if (cleaned.length !== existing.length) {
    safeWrite(BOOKMARKS_KEY, cleaned);
  }
  return cleaned;
}

export function saveBookmarks(bookmarks: Bookmark[]): void {
  safeWrite(BOOKMARKS_KEY, bookmarks);
}

export function loadHighlights(): Highlight[] {
  const existing = safeRead<Highlight[] | null>(HIGHLIGHTS_KEY, null);
  if (!Array.isArray(existing)) return [];
  const cleaned = existing.filter((h) => h.id !== 'seed-hl-1');
  if (cleaned.length !== existing.length) {
    safeWrite(HIGHLIGHTS_KEY, cleaned);
  }
  return cleaned;
}

export function saveHighlights(highlights: Highlight[]): void {
  safeWrite(HIGHLIGHTS_KEY, highlights);
}

export function loadGlossary(): GlossaryEntry[] {
  const existing = safeRead<GlossaryEntry[] | null>(GLOSSARY_KEY, null);
  if (!Array.isArray(existing)) return [];
  const cleaned = existing.filter(
    (g) => g.id !== 'seed-gl-1' && g.id !== 'seed-gl-2' && g.id !== 'seed-gl-3'
  );
  if (cleaned.length !== existing.length) {
    safeWrite(GLOSSARY_KEY, cleaned);
  }
  return cleaned;
}

export function saveGlossary(entries: GlossaryEntry[]): void {
  safeWrite(GLOSSARY_KEY, entries);
}

export function loadSeriesMetaMap(): SeriesMetaMap {
  const existing = safeRead<SeriesMetaMap | null>(SERIES_META_KEY, null);
  if (!existing || typeof existing !== 'object') return {};
  if ('rain-over-kanda' in existing || 'glass-lanterns-at-dawn' in existing) {
    const cleaned = { ...existing };
    delete cleaned['rain-over-kanda'];
    delete cleaned['glass-lanterns-at-dawn'];
    safeWrite(SERIES_META_KEY, cleaned);
    return cleaned;
  }
  return existing;
}

export function saveSeriesMetaMap(map: SeriesMetaMap): void {
  safeWrite(SERIES_META_KEY, map);
}

export function loadReaderSettings(): ReaderSettings {
  const raw = safeRead<Partial<ReaderSettings>>(SETTINGS_KEY, {});
  return {
    ...DEFAULT_READER_SETTINGS,
    ...raw,
    imageFilters: {
      ...DEFAULT_IMAGE_FILTERS,
      ...(raw.imageFilters ?? {}),
    },
  };
}

export function saveReaderSettings(settings: ReaderSettings): void {
  safeWrite(SETTINGS_KEY, settings);
}

export function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadReadingStats(): ReadingStats {
  const raw = safeRead<Partial<ReadingStats>>(STATS_KEY, {});
  return {
    ...EMPTY_READING_STATS,
    ...raw,
    dailySeconds: raw.dailySeconds && typeof raw.dailySeconds === 'object' ? raw.dailySeconds : {},
    recentSessions: Array.isArray(raw.recentSessions) ? raw.recentSessions : [],
  };
}

export function saveReadingStats(stats: ReadingStats): void {
  safeWrite(STATS_KEY, stats);
}

export function loadKeybinds(): KeybindMap {
  const raw = safeRead<Partial<KeybindMap>>(KEYBINDS_KEY, {});
  return {
    ...DEFAULT_KEYBINDS,
    ...raw,
  };
}

export function saveKeybinds(keybinds: KeybindMap): void {
  safeWrite(KEYBINDS_KEY, keybinds);
}

export function downloadBackupJson(payload: BackupPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `koma-backup-${dateTag}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function parseBackupJson(raw: string): BackupPayload {
  const data = JSON.parse(raw) as Partial<BackupPayload>;
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid backup file format.');
  }
  const rawSettings: Partial<ReaderSettings> =
    data.settings && typeof data.settings === 'object' ? data.settings : {};
  return {
    version: Number(data.version) || 1,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString(),
    progressMap: data.progressMap && typeof data.progressMap === 'object' ? data.progressMap : {},
    bookmarks: Array.isArray(data.bookmarks) ? data.bookmarks : [],
    highlights: Array.isArray(data.highlights) ? data.highlights : [],
    glossary: Array.isArray(data.glossary) ? data.glossary : [],
    seriesMeta: data.seriesMeta && typeof data.seriesMeta === 'object' ? data.seriesMeta : {},
    settings: {
      ...DEFAULT_READER_SETTINGS,
      ...rawSettings,
      imageFilters: {
        ...DEFAULT_IMAGE_FILTERS,
        ...(rawSettings.imageFilters ?? {}),
      },
    },
    stats:
      data.stats && typeof data.stats === 'object'
        ? {
            ...EMPTY_READING_STATS,
            ...data.stats,
            dailySeconds:
              data.stats.dailySeconds && typeof data.stats.dailySeconds === 'object'
                ? data.stats.dailySeconds
                : {},
            recentSessions: Array.isArray(data.stats.recentSessions)
              ? data.stats.recentSessions
              : [],
          }
        : undefined,
    keybinds:
      data.keybinds && typeof data.keybinds === 'object'
        ? { ...DEFAULT_KEYBINDS, ...data.keybinds }
        : undefined,
  };
}

