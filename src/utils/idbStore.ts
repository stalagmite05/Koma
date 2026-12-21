import { Chapter, ComicPage, NovelBlock, Series } from '../types/reader';

const DB_NAME = 'koma_reader_library_v1';
const DB_VERSION = 1;
const STORE_SERIES = 'local_series';
const STORE_COVERS = 'custom_covers';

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

/**
 * Serializes and saves an imported local Series (including all Blob pages & embedded images)
 * into IndexedDB so it survives full browser refreshes.
 */
export async function persistLocalSeries(series: Series): Promise<void> {
  try {
    const db = await openDb();
    const coverData = await urlToBlobIfObjectUrl(series.coverUrl);

    const storedChapters: StoredChapter[] = [];
    for (const ch of series.chapters) {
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
      });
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
      const tx = db.transaction(STORE_SERIES, 'readwrite');
      tx.objectStore(STORE_SERIES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully skip if storage quota is full or IndexedDB is disabled
  }
}

/**
 * Loads all persisted local series from IndexedDB and hydrates fresh Object URLs.
 */
export async function loadPersistedLocalSeries(): Promise<{
  seriesList: Series[];
  urlMap: Map<string, string[]>;
}> {
  const urlMap = new Map<string, string[]>();
  try {
    const db = await openDb();
    const records = await new Promise<StoredSeriesRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_SERIES, 'readonly');
      const req = tx.objectStore(STORE_SERIES).getAll();
      req.onsuccess = () => resolve((req.result as StoredSeriesRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    records.sort((a, b) => b.savedAt - a.savedAt);

    const seriesList: Series[] = records.map((rec) => {
      const createdUrls: string[] = [];
      const toUrl = (blob?: Blob, fallback?: string): string => {
        if (blob) {
          const u = URL.createObjectURL(blob);
          createdUrls.push(u);
          return u;
        }
        return fallback ?? '';
      };

      const coverUrl = toUrl(rec.coverBlob, rec.coverUrl);
      const chapters: Chapter[] = rec.chapters.map((ch) => {
        const pages: ComicPage[] = ch.pages.map((p) => ({
          id: p.id,
          name: p.name,
          width: p.width,
          height: p.height,
          alt: p.alt,
          url: toUrl(p.blob, p.url),
        }));

        const blocks: NovelBlock[] | undefined = ch.blocks?.map((b) => {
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

        return {
          id: ch.id,
          name: ch.name,
          subtitle: ch.subtitle,
          contentType: ch.contentType,
          pages,
          blocks,
          footnotes: ch.footnotes,
          wordCount: ch.wordCount,
          illustrationCount: ch.illustrationCount,
          sourceType: ch.sourceType,
        };
      });

      urlMap.set(rec.id, createdUrls);

      return {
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
      };
    });

    return { seriesList, urlMap };
  } catch {
    return { seriesList: [], urlMap };
  }
}

export async function removePersistedLocalSeries(seriesId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_SERIES, STORE_COVERS], 'readwrite');
      tx.objectStore(STORE_SERIES).delete(seriesId);
      tx.objectStore(STORE_COVERS).delete(seriesId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function getStoredSeriesSizeMap(): Promise<{
  seriesBytes: Map<string, number>;
  chapterBytes: Map<string, number>;
  totalBytes: number;
}> {
  const seriesBytes = new Map<string, number>();
  const chapterBytes = new Map<string, number>();
  let totalBytes = 0;

  try {
    const db = await openDb();
    const [records, coverRows] = await Promise.all([
      new Promise<StoredSeriesRecord[]>((resolve, reject) => {
        const tx = db.transaction(STORE_SERIES, 'readonly');
        const req = tx.objectStore(STORE_SERIES).getAll();
        req.onsuccess = () => resolve((req.result as StoredSeriesRecord[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
      new Promise<{ seriesId: string; blob: Blob }[]>((resolve, reject) => {
        const tx = db.transaction(STORE_COVERS, 'readonly');
        const req = tx.objectStore(STORE_COVERS).getAll();
        req.onsuccess = () => resolve((req.result as { seriesId: string; blob: Blob }[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
    ]);
    db.close();

    for (const rec of records) {
      let sBytes = rec.coverBlob?.size ?? 0;
      for (const ch of rec.chapters) {
        let chBytes = 0;
        for (const p of ch.pages) {
          chBytes += p.blob?.size ?? 0;
        }
        if (ch.blocks) {
          for (const b of ch.blocks) {
            if (b.type === 'image') {
              chBytes += b.blob?.size ?? 0;
            } else if (b.type === 'heading') {
              chBytes += b.text.length;
            } else if (b.type === 'paragraph' || b.type === 'blockquote') {
              for (const r of b.runs) chBytes += r.text.length;
            }
          }
        }
        chapterBytes.set(`${rec.id}:${ch.id}`, chBytes);
        sBytes += chBytes;
      }
      seriesBytes.set(rec.id, sBytes);
      totalBytes += sBytes;
    }

    for (const row of coverRows) {
      const sz = row.blob?.size ?? 0;
      seriesBytes.set(row.seriesId, (seriesBytes.get(row.seriesId) ?? 0) + sz);
      totalBytes += sz;
    }
  } catch {
    // Ignore errors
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
  try {
    const db = await openDb();
    const rows = await new Promise<{ seriesId: string; blob: Blob }[]>((resolve, reject) => {
      const tx = db.transaction(STORE_COVERS, 'readonly');
      const req = tx.objectStore(STORE_COVERS).getAll();
      req.onsuccess = () => resolve((req.result as { seriesId: string; blob: Blob }[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    for (const row of rows) {
      if (row.blob) {
        result.set(row.seriesId, URL.createObjectURL(row.blob));
      }
    }
  } catch {
    // Ignore errors
  }
  return result;
}
