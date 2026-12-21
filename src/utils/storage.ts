import {
  BackupPayload,
  Bookmark,
  DEFAULT_IMAGE_FILTERS,
  DEFAULT_KEYBINDS,
  DEFAULT_READER_SETTINGS,
  EMPTY_READING_STATS,
  GlossaryEntry,
  Highlight,
  HighlightColor,
  KeybindMap,
  ReaderSettings,
  ReadingProgress,
  ReadingStats,
  ReadingStatus,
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
  if (existing !== null) return existing;

  const seeded: Bookmark[] = [
    {
      id: 'seed-bm-1',
      seriesId: 'rain-over-kanda',
      seriesTitle: 'Rain over Kanda',
      chapterId: 'rok-ch-01',
      chapterName: 'Chapter 01 — Last Local',
      pageIndex: 2,
      pageRatio: 0.12,
      label: 'Brick overpass downpour',
      thumbnailUrl: '/src/assets/images/manga_ch1_page3_1797819686700.jpg',
      createdAt: Date.now() - 1000 * 60 * 42,
    },
  ];
  safeWrite(BOOKMARKS_KEY, seeded);
  return seeded;
}

export function saveBookmarks(bookmarks: Bookmark[]): void {
  safeWrite(BOOKMARKS_KEY, bookmarks);
}

export function loadHighlights(): Highlight[] {
  const existing = safeRead<Highlight[] | null>(HIGHLIGHTS_KEY, null);
  if (existing !== null) return existing;

  const seeded: Highlight[] = [
    {
      id: 'seed-hl-1',
      seriesId: 'glass-lanterns-at-dawn',
      seriesTitle: 'Glass Lanterns at Dawn',
      chapterId: 'gl-ch-01',
      chapterName: 'Prologue — Glass Lanterns',
      blockIndex: 4,
      text: 'never read the departure slip beneath a lit lantern.',
      note: 'Core courier rule—likely tied to the faded timetable.',
      color: HighlightColor.Amber,
      createdAt: Date.now() - 1000 * 60 * 28,
    },
  ];
  safeWrite(HIGHLIGHTS_KEY, seeded);
  return seeded;
}

export function saveHighlights(highlights: Highlight[]): void {
  safeWrite(HIGHLIGHTS_KEY, highlights);
}

export function loadGlossary(): GlossaryEntry[] {
  const existing = safeRead<GlossaryEntry[] | null>(GLOSSARY_KEY, null);
  if (existing !== null) return existing;

  const seeded: GlossaryEntry[] = [
    {
      id: 'seed-gl-1',
      seriesId: 'glass-lanterns-at-dawn',
      term: 'Renji',
      category: 'Character',
      note: 'Dawn harbor courier carrying sealed hour-slips from the clock tower.',
      createdAt: Date.now() - 1000 * 60 * 60,
    },
    {
      id: 'seed-gl-2',
      seriesId: 'glass-lanterns-at-dawn',
      term: 'Mina',
      category: 'Character',
      note: 'Watchmaker’s granddaughter at the tea warehouse. Holds the iron key for Platform Seven.',
      createdAt: Date.now() - 1000 * 60 * 50,
    },
    {
      id: 'seed-gl-3',
      seriesId: 'glass-lanterns-at-dawn',
      term: 'Platform Seven',
      category: 'Place',
      note: 'Unlisted ferry landing hidden beneath the brick canal arch.',
      createdAt: Date.now() - 1000 * 60 * 40,
    },
  ];
  safeWrite(GLOSSARY_KEY, seeded);
  return seeded;
}

export function saveGlossary(entries: GlossaryEntry[]): void {
  safeWrite(GLOSSARY_KEY, entries);
}

export function loadSeriesMetaMap(): SeriesMetaMap {
  const existing = safeRead<SeriesMetaMap | null>(SERIES_META_KEY, null);
  if (existing !== null) return existing;

  const seeded: SeriesMetaMap = {
    'rain-over-kanda': {
      seriesId: 'rain-over-kanda',
      status: ReadingStatus.Reading,
      tags: ['Seinen', 'Noir'],
      notes: 'Great rain ink linework in Chapter 01.',
      favorite: true,
      updatedAt: Date.now() - 1000 * 60 * 30,
    },
    'glass-lanterns-at-dawn': {
      seriesId: 'glass-lanterns-at-dawn',
      status: ReadingStatus.Reading,
      tags: ['Mystery', 'Harbor'],
      notes: 'Track every mention of the blue envelope and clock tower offsets.',
      favorite: false,
      updatedAt: Date.now() - 1000 * 60 * 20,
    },
  };
  safeWrite(SERIES_META_KEY, seeded);
  return seeded;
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

