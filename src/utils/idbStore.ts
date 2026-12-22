import { Chapter, ComicPage, NovelBlock, Series, WatchChapterSource } from '../types/reader';
import { reportCrashCode } from './crashCodes';

const DB_NAME = 'koma_reader_library_v1';
const DB_VERSION = 2;
const STORE_SERIES = 'local_series';
const STORE_COVERS = 'custom_covers';
const STORE_CHAPTER_MEDIA = 'chapter_media';

interface StoredPage {
  id: string;
  name: string;
  width: number;
  height: number;
  alt: string;
  blob?: Blob;
  url?: string;
}

interface StoredNovelBlockImage {
  id: string;
  type: 'image';
  alt: string;
  caption?: string;
  blob?: Blob;
  url?: string;
}

type StoredNovelBlock = Exclude<NovelBlock, { type: 'image' }> | StoredNovelBlockImage;

interface StoredChapterMediaRecord {
  key: string; // `${seriesId}::${chapterId}`
  seriesId: string;
  chapterId: string;
  pages: StoredPage[];
  blocks?: StoredNovelBlock[];
}

interface StoredChapter {
  id: string;
  name: string;
  subtitle?: string;
  contentType: 'images' | 'novel';
  pages: StoredPage[];
  blocks?: StoredNovelBlock[];
  footnotes?: Record<string, string>;
  wordCount?: number;
  illustrationCount?: number;
  sourceType: Chapter['sourceType'];
  watchSource?: WatchChapterSource;
  estimatedPages?: number;
  externalMedia?: boolean;
}

interface StoredSeriesRecord {
  id: string;
  mediaType: Series['mediaType'];
  title: string;
  author: string;
  formatLabel: string;
  description: string;
  coverBlob?: Blob;
  coverUrl?: string;
  chapters: StoredChapter[];
  defaultDirection?: Series['defaultDirection'];
  volume?: string;
  watchKey?: string;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SERIES)) {
        db.createObjectStore(STORE_SERIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_COVERS)) {
        db.createObjectStore(STORE_COVERS, { keyPath: 'seriesId' });
      }
      if (!db.objectStoreNames.contains(STORE_CHAPTER_MEDIA)) {
        db.createObjectStore(STORE_CHAPTER_MEDIA, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function urlToBlobIfObjectUrl(url: string): Promise<{ blob?: Blob; url?: string }> {
  if (!url) return {};
  if (url.startsWith('blob:')) {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      return { blob };
    } catch {
      return {};
    }
  }
  return { url };
}

const IDB_READING_KEY = 'koma_idb_reading_key_v1';
const IDB_SKIP_KEYS_STORAGE = 'koma_idb_skip_keys_v1';

export function loadSkippedIdbKeys(): string[] {
  try {
    const raw = localStorage.getItem(IDB_SKIP_KEYS_STORAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

function addSkippedIdbKey(key: string): void {
  if (!key) return;
  try {
    const current = new Set(loadSkippedIdbKeys());
    current.add(key);
    localStorage.setItem(IDB_SKIP_KEYS_STORAGE, JSON.stringify(Array.from(current)));
  } catch {
    // Ignore storage write errors
  }
}

export function clearSkippedIdbKeys(): void {
  try {
    localStorage.removeItem(IDB_SKIP_KEYS_STORAGE);
    localStorage.removeItem(IDB_READING_KEY);
  } catch {
    // Ignore storage write errors
  }
}

function getAllKeysFast(db: IDBDatabase, storeName: string): Promise<IDBValidKey[]> {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve([]);
      return;
    }
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAllKeys();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function getOneByKey<T>(
  db: IDBDatabase,
  storeName: string,
  key: IDBValidKey
): Promise<T | undefined> {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve(undefined);
      return;
    }
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function deleteOneByKey(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<void> {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve();
      return;
    }
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function yieldForGc(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

async function readAllWithCursor<T>(
  db: IDBDatabase,
  storeName: string,
  onItem: (item: T) => void
): Promise<void> {
  if (!db.objectStoreNames.contains(storeName)) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        try {
          onItem(cursor.value as T);
        } catch {
          // Skip malformed record safely
        }
        cursor.continue();
      } else {
        resolve();
      }
    };
    req.onerror = () => resolve();
  });
}

/**
 * Serializes and saves an imported local Series into IndexedDB.
 * - Lazy desktop watch-folder chapters store only lightweight watchSource pointers (0 duplicate page bytes).
 * - Manually imported/browser chapters save media per-chapter in `chapter_media` to keep series metadata lightweight.
 * - Already-persisted unhydrated chapters (`hasPersistedMedia` with empty pages) keep their existing `chapter_media` intact.
 */
export async function persistLocalSeries(series: Series): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const activeDb = db;
    const coverData = await urlToBlobIfObjectUrl(series.coverUrl);
    const hasExternalStore = activeDb.objectStoreNames.contains(STORE_CHAPTER_MEDIA);

    const storedChapters: StoredChapter[] = [];
    for (const ch of series.chapters) {
      const isLazyWatchChapter = Boolean(ch.watchSource && ch.watchSource.files.length > 0);
      if (isLazyWatchChapter) {
        storedChapters.push({
          id: ch.id,
          name: ch.name,
          subtitle: ch.subtitle,
          contentType: ch.contentType,
          pages: [],
          footnotes: ch.footnotes,
          wordCount: ch.wordCount,
          illustrationCount: ch.illustrationCount,
          sourceType: ch.sourceType,
          watchSource: ch.watchSource,
          estimatedPages: ch.estimatedPages,
          externalMedia: false,
        });
        continue;
      }

      const isAlreadyExternalUnhydrated =
        Boolean(ch.hasPersistedMedia) &&
        ch.pages.length === 0 &&
        !(ch.blocks && ch.blocks.length > 0);
      if (isAlreadyExternalUnhydrated && hasExternalStore) {
        storedChapters.push({
          id: ch.id,
          name: ch.name,
          subtitle: ch.subtitle,
          contentType: ch.contentType,
          pages: [],
          footnotes: ch.footnotes,
          wordCount: ch.wordCount,
          illustrationCount: ch.illustrationCount,
          sourceType: ch.sourceType,
          watchSource: ch.watchSource,
          estimatedPages: ch.estimatedPages,
          externalMedia: true,
        });
        continue;
      }

      const storedPages: StoredPage[] = [];
      for (const p of ch.pages) {
        const media = await urlToBlobIfObjectUrl(p.url);
        storedPages.push({
          id: p.id,
          name: p.name,
          width: p.width,
          height: p.height,
          alt: p.alt,
          blob: media.blob,
          url: media.url,
        });
      }

      let storedBlocks: StoredNovelBlock[] | undefined;
      if (ch.blocks) {
        storedBlocks = [];
        for (const b of ch.blocks) {
          if (b.type === 'image') {
            const media = await urlToBlobIfObjectUrl(b.url);
            storedBlocks.push({
              id: b.id,
              type: 'image',
              alt: b.alt,
              caption: b.caption,
              blob: media.blob,
              url: media.url,
            });
          } else {
            storedBlocks.push(b);
          }
        }
      }

      if (hasExternalStore && (storedPages.length > 0 || (storedBlocks && storedBlocks.length > 0))) {
        const mediaRecord: StoredChapterMediaRecord = {
          key: `${series.id}::${ch.id}`,
          seriesId: series.id,
          chapterId: ch.id,
          pages: storedPages,
          blocks: storedBlocks,
        };
        await new Promise<void>((resolve, reject) => {
          const tx = activeDb.transaction(STORE_CHAPTER_MEDIA, 'readwrite');
          tx.objectStore(STORE_CHAPTER_MEDIA).put(mediaRecord);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });

        storedChapters.push({
          id: ch.id,
          name: ch.name,
          subtitle: ch.subtitle,
          contentType: ch.contentType,
          pages: [],
          footnotes: ch.footnotes,
          wordCount: ch.wordCount,
          illustrationCount: ch.illustrationCount,
          sourceType: ch.sourceType,
          watchSource: ch.watchSource,
          estimatedPages: ch.estimatedPages ?? storedPages.length,
          externalMedia: true,
        });
      } else {
        storedChapters.push({
          id: ch.id,
          name: ch.name,
          subtitle: ch.subtitle,
          contentType: ch.contentType,
          pages: storedPages,
          blocks: storedBlocks,
          footnotes: ch.footnotes,
          wordCount: ch.wordCount,
          illustrationCount: ch.illustrationCount,
          sourceType: ch.sourceType,
          watchSource: ch.watchSource,
          estimatedPages: ch.estimatedPages,
        });
      }
    }

    const record: StoredSeriesRecord = {
      id: series.id,
      mediaType: series.mediaType,
      title: series.title,
      author: series.author,
      formatLabel: series.formatLabel,
      description: series.description,
      coverBlob: coverData.blob,
      coverUrl: coverData.url,
      chapters: storedChapters,
      defaultDirection: series.defaultDirection,
      volume: series.volume,
      watchKey: series.watchKey,
      savedAt: series.addedAt ?? Date.now(),
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_SERIES, 'readwrite');
      tx.objectStore(STORE_SERIES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    reportCrashCode('KOMA-4001', `persistLocalSeries (${series.title}): ${err instanceof Error ? err.message : err}`);
    // Gracefully skip if storage quota is full or IndexedDB is disabled
  } finally {
    db?.close();
  }
}

/**
 * Fast startup manifest loader:
 * Reads ONLY series metadata (`local_series`) and cover thumbnails (`custom_covers`) in a single transaction,
 * skipping `chapter_media` completely so the Library shelf renders immediately even with huge collections.
 */
export async function loadPersistedLocalSeries(): Promise<{
  seriesList: Series[];
  urlMap: Map<string, string[]>;
  customCovers: Map<string, string>;
  legacyMigrationIds: string[];
  skippedIds: string[];
}> {
  const urlMap = new Map<string, string[]>();
  const customCovers = new Map<string, string>();
  const legacyMigrationIds: string[] = [];
  const skippedIds: string[] = [];

  // Circuit-breaker: if a previous launch OOM'd (0xe0000008) while deserializing a single
  // oversized IndexedDB record, auto-skip that record so Koma opens reliably.
  try {
    const interruptedKey = localStorage.getItem(IDB_READING_KEY);
    if (interruptedKey) {
      addSkippedIdbKey(interruptedKey);
      localStorage.removeItem(IDB_READING_KEY);
      reportCrashCode(
        'KOMA-4002',
        `Auto-skipped oversized saved record "${interruptedKey}" after previous out-of-memory crash`
      );
    }
  } catch {
    // Ignore localStorage failures
  }

  const skipSet = new Set(loadSkippedIdbKeys());
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const activeDb = db;

    // Stream custom covers one key at a time (never store.getAll())
    const coverKeys = await getAllKeysFast(activeDb, STORE_COVERS);
    for (const key of coverKeys) {
      const keyStr = String(key);
      if (skipSet.has(`cover::${keyStr}`)) {
        skippedIds.push(`cover::${keyStr}`);
        continue;
      }
      try {
        localStorage.setItem(IDB_READING_KEY, `cover::${keyStr}`);
      } catch {
        // Ignore
      }
      const row = await getOneByKey<{ seriesId: string; blob: Blob }>(activeDb, STORE_COVERS, key);
      if (row?.blob) {
        customCovers.set(row.seriesId, URL.createObjectURL(row.blob));
      }
      try {
        localStorage.removeItem(IDB_READING_KEY);
      } catch {
        // Ignore
      }
    }

    // Stream series records one key at a time so Chromium never allocates all legacy blobs at once
    const seriesKeys = await getAllKeysFast(activeDb, STORE_SERIES);
    const seriesList: Series[] = [];

    for (const key of seriesKeys) {
      const keyStr = String(key);
      if (skipSet.has(keyStr)) {
        skippedIds.push(keyStr);
        continue;
      }
      try {
        localStorage.setItem(IDB_READING_KEY, keyStr);
      } catch {
        // Ignore
      }
      let rec = await getOneByKey<StoredSeriesRecord>(activeDb, STORE_SERIES, key);
      if (rec) {
        const createdUrls: string[] = [];
        let coverUrl = rec.coverUrl ?? '';
        if (rec.coverBlob) {
          coverUrl = URL.createObjectURL(rec.coverBlob);
          createdUrls.push(coverUrl);
        }

        let needsLegacyMigration = false;
        const chapters: Chapter[] = (rec.chapters ?? []).map((ch) => {
          const isWatch = Boolean(ch.watchSource && ch.watchSource.files.length > 0);
          const inlinePageCount = ch.pages?.length ?? 0;
          const inlineBlockCount = ch.blocks?.length ?? 0;
          const hasInlineData = inlinePageCount > 0 || inlineBlockCount > 0;

          if (hasInlineData) {
            needsLegacyMigration = true;
          }

          const estimatedPages =
            ch.estimatedPages ?? (inlinePageCount > 0 ? inlinePageCount : undefined);

          return {
            id: ch.id,
            name: ch.name,
            subtitle: ch.subtitle,
            contentType: ch.contentType,
            pages: [],
            blocks: undefined,
            footnotes: ch.footnotes,
            wordCount: ch.wordCount,
            illustrationCount: ch.illustrationCount,
            sourceType: ch.sourceType,
            watchSource: ch.watchSource,
            estimatedPages,
            hasPersistedMedia: !isWatch && (Boolean(ch.externalMedia) || hasInlineData),
          };
        });

        if (needsLegacyMigration) {
          legacyMigrationIds.push(rec.id);
        }

        urlMap.set(rec.id, createdUrls);

        seriesList.push({
          id: rec.id,
          mediaType: rec.mediaType,
          title: rec.title,
          author: rec.author,
          formatLabel: rec.formatLabel,
          coverUrl,
          chapters,
          description: rec.description,
          isLocal: true,
          addedAt: rec.savedAt,
          defaultDirection: rec.defaultDirection,
          volume: rec.volume,
          watchKey: rec.watchKey,
        });

        // Release inline legacy blobs immediately before reading the next record
        rec = undefined;
      }

      try {
        localStorage.removeItem(IDB_READING_KEY);
      } catch {
        // Ignore
      }
      await yieldForGc();
    }

    seriesList.sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
    return { seriesList, urlMap, customCovers, legacyMigrationIds, skippedIds };
  } catch (err) {
    reportCrashCode('KOMA-4002', err);
    return { seriesList: [], urlMap, customCovers, legacyMigrationIds, skippedIds };
  } finally {
    try {
      localStorage.removeItem(IDB_READING_KEY);
    } catch {
      // Ignore
    }
    db?.close();
  }
}

/**
 * Loads media (page blobs or novel blocks) for a single chapter on demand when opened in the reader.
 */
export async function loadChapterMedia(
  seriesId: string,
  chapterId: string
): Promise<{
  pages: ComicPage[];
  blocks?: NovelBlock[];
  objectUrls: string[];
} | null> {
  try {
    const db = await openDb();
    let storedPages: StoredPage[] | undefined;
    let storedBlocks: StoredNovelBlock[] | undefined;

    if (db.objectStoreNames.contains(STORE_CHAPTER_MEDIA)) {
      const mediaRec = await new Promise<StoredChapterMediaRecord | undefined>((resolve) => {
        const tx = db.transaction(STORE_CHAPTER_MEDIA, 'readonly');
        const req = tx.objectStore(STORE_CHAPTER_MEDIA).get(`${seriesId}::${chapterId}`);
        req.onsuccess = () => resolve(req.result as StoredChapterMediaRecord | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (mediaRec) {
        storedPages = mediaRec.pages;
        storedBlocks = mediaRec.blocks;
      }
    }

    // Legacy fallback if record still lives inline inside STORE_SERIES before background migration finishes
    if (!storedPages && !storedBlocks && db.objectStoreNames.contains(STORE_SERIES)) {
      let seriesRec = await getOneByKey<StoredSeriesRecord>(db, STORE_SERIES, seriesId);
      const legacyCh = seriesRec?.chapters.find((c) => c.id === chapterId);
      if (legacyCh) {
        storedPages = legacyCh.pages;
        storedBlocks = legacyCh.blocks;
      }
      // Drop reference to the full series record immediately after extracting the requested chapter
      seriesRec = undefined;
    }

    db.close();

    if (!storedPages && !storedBlocks) return null;

    const objectUrls: string[] = [];
    const toUrl = (blob?: Blob, fallback?: string): string => {
      if (blob) {
        const u = URL.createObjectURL(blob);
        objectUrls.push(u);
        return u;
      }
      return fallback ?? '';
    };

    const pages: ComicPage[] = (storedPages ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      width: p.width,
      height: p.height,
      alt: p.alt,
      url: toUrl(p.blob, p.url),
    }));

    const blocks: NovelBlock[] | undefined = storedBlocks?.map((b) => {
      if (b.type === 'image') {
        return {
          id: b.id,
          type: 'image',
          alt: b.alt,
          caption: b.caption,
          url: toUrl(b.blob, b.url),
        };
      }
      return b;
    });

    return { pages, blocks, objectUrls };
  } catch (err) {
    reportCrashCode('KOMA-4003', `loadChapterMedia (${seriesId}/${chapterId}): ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/**
 * Quiet background migration that moves any v1 inline chapter blobs out of `local_series`
 * into per-chapter `chapter_media` records (or strips redundant watch-folder blobs) so
 * every future app launch reads only tiny metadata objects.
 */
export async function migrateLegacySeriesMedia(seriesIds: string[]): Promise<void> {
  if (seriesIds.length === 0) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const activeDb = db;
    if (!activeDb.objectStoreNames.contains(STORE_CHAPTER_MEDIA)) {
      return;
    }

    for (const seriesId of seriesIds) {
      try {
        try {
          localStorage.setItem(IDB_READING_KEY, seriesId);
        } catch {
          // Ignore
        }
        const rec = await getOneByKey<StoredSeriesRecord>(activeDb, STORE_SERIES, seriesId);
        if (!rec) {
          try {
            localStorage.removeItem(IDB_READING_KEY);
          } catch {
            // Ignore
          }
          continue;
        }

        let changed = false;
        const cleanedChapters: StoredChapter[] = [];

        for (const ch of rec.chapters) {
          const hasWatch = Boolean(ch.watchSource && ch.watchSource.files.length > 0);
          const hasInline = (ch.pages?.length ?? 0) > 0 || (ch.blocks?.length ?? 0) > 0;

          if (!hasInline) {
            cleanedChapters.push(ch);
            continue;
          }

          changed = true;
          if (hasWatch) {
            cleanedChapters.push({
              ...ch,
              pages: [],
              blocks: undefined,
              estimatedPages: ch.estimatedPages ?? (ch.pages.length > 0 ? ch.pages.length : undefined),
              externalMedia: false,
            });
          } else {
            const mediaRec: StoredChapterMediaRecord = {
              key: `${rec.id}::${ch.id}`,
              seriesId: rec.id,
              chapterId: ch.id,
              pages: ch.pages ?? [],
              blocks: ch.blocks,
            };
            await new Promise<void>((resolve, reject) => {
              const tx = activeDb.transaction(STORE_CHAPTER_MEDIA, 'readwrite');
              tx.objectStore(STORE_CHAPTER_MEDIA).put(mediaRec);
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            });
            cleanedChapters.push({
              ...ch,
              pages: [],
              blocks: undefined,
              estimatedPages: ch.estimatedPages ?? (ch.pages.length > 0 ? ch.pages.length : undefined),
              externalMedia: true,
            });
          }

          await new Promise((resolve) => window.setTimeout(resolve, 10));
        }

        if (changed) {
          await new Promise<void>((resolve, reject) => {
            const tx = activeDb.transaction(STORE_SERIES, 'readwrite');
            tx.objectStore(STORE_SERIES).put({ ...rec, chapters: cleanedChapters });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        }
      } catch {
        // Continue remaining records
      } finally {
        try {
          localStorage.removeItem(IDB_READING_KEY);
        } catch {
          // Ignore
        }
      }
      await new Promise((resolve) => window.setTimeout(resolve, 25));
    }
  } catch {
    // Ignore non-fatal background migration failures
  } finally {
    db?.close();
  }
}

export async function deletePersistedLocalSeriesRecord(seriesId: string): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    await deleteOneByKey(db, STORE_SERIES, seriesId);
  } catch {
    // Ignore
  } finally {
    db?.close();
  }
}

export async function removePersistedLocalSeries(seriesId: string): Promise<void> {
  try {
    const db = await openDb();
    const stores = [STORE_SERIES, STORE_COVERS];
    if (db.objectStoreNames.contains(STORE_CHAPTER_MEDIA)) {
      stores.push(STORE_CHAPTER_MEDIA);
    }

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      tx.objectStore(STORE_SERIES).delete(seriesId);
      tx.objectStore(STORE_COVERS).delete(seriesId);

      if (db.objectStoreNames.contains(STORE_CHAPTER_MEDIA)) {
        const mediaStore = tx.objectStore(STORE_CHAPTER_MEDIA);
        const prefix = `${seriesId}::`;
        const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
        const cursorReq = mediaStore.openCursor(range);
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

function measureStoredChapterBytes(
  pages: StoredPage[] | undefined,
  blocks: StoredNovelBlock[] | undefined
): number {
  let chBytes = 0;
  for (const p of pages ?? []) {
    chBytes += p.blob?.size ?? 0;
  }
  if (blocks) {
    for (const b of blocks) {
      if (b.type === 'image') {
        chBytes += b.blob?.size ?? 0;
      } else if (b.type === 'heading') {
        chBytes += b.text.length;
      } else if (b.type === 'paragraph' || b.type === 'blockquote') {
        for (const r of b.runs) chBytes += r.text.length;
      }
    }
  }
  return chBytes;
}

export async function getStoredSeriesSizeMap(): Promise<{
  seriesBytes: Map<string, number>;
  chapterBytes: Map<string, number>;
  totalBytes: number;
}> {
  const seriesBytes = new Map<string, number>();
  const chapterBytes = new Map<string, number>();
  let totalBytes = 0;
  let db: IDBDatabase | null = null;

  try {
    db = await openDb();
    const activeDb = db;

    // Measure external chapter_media records one key at a time (never keep media blobs in RAM)
    const externalChapterBytes = new Map<string, number>();
    const mediaKeys = await getAllKeysFast(activeDb, STORE_CHAPTER_MEDIA);
    for (const key of mediaKeys) {
      let m = await getOneByKey<StoredChapterMediaRecord>(activeDb, STORE_CHAPTER_MEDIA, key);
      if (m) {
        externalChapterBytes.set(m.key, measureStoredChapterBytes(m.pages, m.blocks));
        m = undefined;
      }
      await yieldForGc();
    }

    // Measure local_series one key at a time so legacy inline blobs are released immediately
    const seriesKeys = await getAllKeysFast(activeDb, STORE_SERIES);
    for (const key of seriesKeys) {
      let rec = await getOneByKey<StoredSeriesRecord>(activeDb, STORE_SERIES, key);
      if (rec) {
        let sBytes = rec.coverBlob?.size ?? 0;
        for (const ch of rec.chapters ?? []) {
          const extKey = `${rec.id}::${ch.id}`;
          let chBytes =
            ch.externalMedia && externalChapterBytes.has(extKey)
              ? externalChapterBytes.get(extKey)!
              : measureStoredChapterBytes(ch.pages, ch.blocks);
          if (chBytes === 0 && ch.watchSource) {
            chBytes = ch.watchSource.files.reduce((acc, f) => acc + (f.size || 0), 0);
          }
          chapterBytes.set(`${rec.id}:${ch.id}`, chBytes);
          sBytes += chBytes;
        }
        seriesBytes.set(rec.id, sBytes);
        totalBytes += sBytes;
        rec = undefined;
      }
      await yieldForGc();
    }

    // Measure custom_covers one key at a time
    const coverKeys = await getAllKeysFast(activeDb, STORE_COVERS);
    for (const key of coverKeys) {
      let row = await getOneByKey<{ seriesId: string; blob: Blob }>(activeDb, STORE_COVERS, key);
      if (row) {
        const sz = row.blob?.size ?? 0;
        seriesBytes.set(row.seriesId, (seriesBytes.get(row.seriesId) ?? 0) + sz);
        totalBytes += sz;
        row = undefined;
      }
      await yieldForGc();
    }
  } catch {
    // Ignore errors
  } finally {
    db?.close();
  }

  return { seriesBytes, chapterBytes, totalBytes };
}

export async function persistCustomCover(seriesId: string, blob: Blob): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_COVERS, 'readwrite');
      tx.objectStore(STORE_COVERS).put({ seriesId, blob, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function loadCustomCovers(): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const coverKeys = await getAllKeysFast(db, STORE_COVERS);
    for (const key of coverKeys) {
      const row = await getOneByKey<{ seriesId: string; blob: Blob }>(db, STORE_COVERS, key);
      if (row?.blob) {
        result.set(row.seriesId, URL.createObjectURL(row.blob));
      }
      await yieldForGc();
    }
  } catch {
    // Ignore errors
  } finally {
    db?.close();
  }
  return result;
}
