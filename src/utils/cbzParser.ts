import JSZip from 'jszip';
import { Chapter, ComicPage, Series } from '../types/reader';
import { isComicInfoFilename, parseComicInfoXml, type ParsedComicInfo } from './comicInfo';

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function naturalCompare(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

let uniqueIdSeq = 0;

export function nextUniqueId(prefix: string): string {
  uniqueIdSeq += 1;
  return `${prefix}-${Date.now()}-${uniqueIdSeq}`;
}

export function isImageFilename(filename: string): boolean {
  if (filename.endsWith('/') || filename.startsWith('__MACOSX') || filename.includes('/__MACOSX')) {
    return false;
  }
  const lower = filename.toLowerCase();
  return (
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.jpe') ||
    lower.endsWith('.jfif') ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.avif') ||
    lower.endsWith('.bmp') ||
    lower.endsWith('.gif')
  );
}

export function stripExtension(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

function measureImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: Math.max(1, img.naturalWidth || 900),
        height: Math.max(1, img.naturalHeight || 1280),
      });
    };
    img.onerror = () => resolve({ width: 900, height: 1280 });
    img.src = url;
  });
}

function mimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'image/jpeg';
}

export interface ParsedImportResult {
  series: Series;
  objectUrls: string[];
  comicInfo?: ParsedComicInfo;
}

/**
 * Parses one or more local `.cbz` / `.zip` files and/or raw image files
 * into a naturally-sorted Series object ready for vertical scroll reading.
 */
export async function importLocalFiles(
  fileList: FileList | File[],
  onProgress?: (message: string) => void
): Promise<ParsedImportResult> {
  const files = Array.from(fileList);
  const archiveFiles = files
    .filter((f) => /\.(cbz|zip)$/i.test(f.name))
    .sort((a, b) => naturalCompare(a.name, b.name));
  const rawImageFiles = files
    .filter((f) => isImageFilename(f.name))
    .sort((a, b) => {
      const aPath = (a as File & { webkitRelativePath?: string }).webkitRelativePath || a.name;
      const bPath = (b as File & { webkitRelativePath?: string }).webkitRelativePath || b.name;
      return naturalCompare(aPath, bPath);
    });

  const objectUrls: string[] = [];
  const chapters: Chapter[] = [];
  let inferredTitle = 'Local Series';
  let comicInfo: ParsedComicInfo | undefined;

  if (archiveFiles.length > 0) {
    // Infer series title from folder path if uploaded via directory picker, else first CBZ stem
    const firstWithPath = archiveFiles[0] as File & { webkitRelativePath?: string };
    if (firstWithPath.webkitRelativePath) {
      const parts = firstWithPath.webkitRelativePath.split('/');
      if (parts.length > 1) {
        inferredTitle = parts[0];
      }
    } else if (archiveFiles.length === 1) {
      inferredTitle = stripExtension(archiveFiles[0].name).replace(/[_-]+/g, ' ');
    } else {
      const commonPrefix = stripExtension(archiveFiles[0].name)
        .replace(/\s*(ch|chapter|vol|volume|#)?\s*\d+.*$/i, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      inferredTitle = commonPrefix || 'Imported Series';
    }

    for (let cIdx = 0; cIdx < archiveFiles.length; cIdx++) {
      const file = archiveFiles[cIdx];
      onProgress?.(`Reading ${file.name} (${cIdx + 1}/${archiveFiles.length})...`);
      const zip = await JSZip.loadAsync(file);

      if (!comicInfo) {
        const xmlName = Object.keys(zip.files).find(
          (n) => !zip.files[n].dir && isComicInfoFilename(n)
        );
        if (xmlName) {
          const xmlText = await zip.files[xmlName].async('string');
          comicInfo = parseComicInfoXml(xmlText) ?? undefined;
        }
      }

      const entryNames = Object.keys(zip.files)
        .filter((name) => !zip.files[name].dir && isImageFilename(name))
        .sort(naturalCompare);

      if (entryNames.length === 0) continue;

      const pages: ComicPage[] = [];
      for (let pIdx = 0; pIdx < entryNames.length; pIdx++) {
        const entryName = entryNames[pIdx];
        const rawBytes = await zip.files[entryName].async('blob');
        const typedBlob = new Blob([rawBytes], { type: mimeFromName(entryName) });
        const url = URL.createObjectURL(typedBlob);
        objectUrls.push(url);
        const dims = await measureImageDimensions(url);
        const shortName = entryName.split('/').pop() || entryName;
        pages.push({
          id: `${file.name}-p-${pIdx}`,
          name: shortName,
          url,
          width: dims.width,
          height: dims.height,
          alt: `${stripExtension(file.name)} page ${pIdx + 1}`,
        });
      }

      chapters.push({
        id: nextUniqueId(`cbz-${cIdx}`),
        name: stripExtension(file.name).replace(/_/g, ' '),
        subtitle: 'CBZ Archive',
        contentType: 'images',
        pages,
        sourceType: 'cbz',
      });
    }
  } else if (rawImageFiles.length > 0) {
    // Group images by parent folder to automatically form chapters
    const grouped = new Map<string, File[]>();
    let rootTitle = '';

    for (const file of rawImageFiles) {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const parts = rel.split('/').filter(Boolean);
      if (parts.length >= 3) {
        rootTitle = rootTitle || parts[0];
        const folderName = parts[parts.length - 2];
        const bucket = grouped.get(folderName) ?? [];
        bucket.push(file);
        grouped.set(folderName, bucket);
      } else if (parts.length === 2) {
        rootTitle = rootTitle || parts[0];
        const folderName = parts[0];
        const bucket = grouped.get(folderName) ?? [];
        bucket.push(file);
        grouped.set(folderName, bucket);
      } else {
        const bucket = grouped.get('Chapter 01') ?? [];
        bucket.push(file);
        grouped.set('Chapter 01', bucket);
      }
    }

    inferredTitle = rootTitle || 'Image Folder';
    const sortedFolderNames = Array.from(grouped.keys()).sort(naturalCompare);

    for (let cIdx = 0; cIdx < sortedFolderNames.length; cIdx++) {
      const folderName = sortedFolderNames[cIdx];
      const bucket = grouped.get(folderName) ?? [];
      onProgress?.(`Indexing ${folderName} (${bucket.length} pages)...`);
      const pages: ComicPage[] = [];
      for (let pIdx = 0; pIdx < bucket.length; pIdx++) {
        const imgFile = bucket[pIdx];
        const url = URL.createObjectURL(imgFile);
        objectUrls.push(url);
        const dims = await measureImageDimensions(url);
        pages.push({
          id: nextUniqueId(`img-${cIdx}-${pIdx}`),
          name: imgFile.name,
          url,
          width: dims.width,
          height: dims.height,
          alt: `${folderName} page ${pIdx + 1}`,
        });
      }
      chapters.push({
        id: nextUniqueId(`folder-${cIdx}`),
        name: folderName,
        subtitle: 'Image Folder',
        contentType: 'images',
        pages,
        sourceType: 'folder',
      });
    }
  }

  if (chapters.length === 0) {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    throw new Error('No readable comic images or .cbz archives were found.');
  }

  const finalTitle = comicInfo?.series || comicInfo?.title || inferredTitle;
  const series: Series = {
    id: nextUniqueId(`local-${finalTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`),
    mediaType: 'comic',
    title: finalTitle,
    author: comicInfo?.author || 'Local Library',
    formatLabel: chapters[0].sourceType === 'cbz' ? 'CBZ Archive' : 'Image Folder',
    coverUrl: chapters[0].pages[0].url,
    chapters,
    description:
      comicInfo?.summary ||
      `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'} loaded directly in memory from your device.`,
    isLocal: true,
    addedAt: Date.now(),
    defaultDirection: comicInfo?.defaultDirection,
    volume: comicInfo?.volume,
  };

  return { series, objectUrls, comicInfo };
}
