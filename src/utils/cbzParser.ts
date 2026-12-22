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

function parseDimensionsFromHeader(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offsets 16..23
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) return { width, height };
  }

  // GIF: GIF87a / GIF89a, width/height at offsets 6..9 (little-endian)
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint16(6, true);
    const height = view.getUint16(8, true);
    if (width > 0 && height > 0) return { width, height };
  }

  // BMP: 'BM', width/height at 18..25
  if (bytes[0] === 0x42 && bytes[1] === 0x4d && bytes.length >= 26) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = Math.abs(view.getInt32(18, true));
    const height = Math.abs(view.getInt32(22, true));
    if (width > 0 && height > 0) return { width, height };
  }

  // WEBP: RIFF....WEBP
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (chunk === 'VP8X') {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8 ' && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      const width = view.getUint16(26, true) & 0x3fff;
      const height = view.getUint16(28, true) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    }
  }

  // JPEG: FF D8 ... scan SOF markers
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const height = view.getUint16(offset + 5, false);
        const width = view.getUint16(offset + 7, false);
        if (width > 0 && height > 0) return { width, height };
        break;
      }
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }

  return null;
}

export async function measureImageBlobDimensions(
  blob: Blob,
  objectUrl?: string
): Promise<{ width: number; height: number }> {
  try {
    const slice = blob.slice(0, Math.min(blob.size, 65536));
    const buf = await slice.arrayBuffer();
    const parsed = parseDimensionsFromHeader(new Uint8Array(buf));
    if (parsed) return parsed;
  } catch {
    // Fallback to DOM probe below
  }

  const tempUrl = objectUrl ?? URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const img = new Image();
      const finish = (w: number, h: number) => {
        img.onload = null;
        img.onerror = null;
        img.src = '';
        resolve({ width: w, height: h });
      };
      img.onload = () => finish(Math.max(1, img.naturalWidth || 900), Math.max(1, img.naturalHeight || 1280));
      img.onerror = () => finish(900, 1280);
      img.src = tempUrl;
    });
  } finally {
    if (!objectUrl) {
      URL.revokeObjectURL(tempUrl);
    }
  }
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

export async function peekZipCoverAndMeta(
  file: File
): Promise<{ coverBlob?: Blob; comicInfo?: ParsedComicInfo }> {
  const zip = await JSZip.loadAsync(file);
  let comicInfo: ParsedComicInfo | undefined;
  const xmlName = Object.keys(zip.files).find(
    (n) => !zip.files[n].dir && isComicInfoFilename(n)
  );
  if (xmlName) {
    const xmlText = await zip.files[xmlName].async('string');
    comicInfo = parseComicInfoXml(xmlText) ?? undefined;
  }
  const entryNames = Object.keys(zip.files)
    .filter((name) => !zip.files[name].dir && isImageFilename(name))
    .sort(naturalCompare);
  let coverBlob: Blob | undefined;
  if (entryNames.length > 0) {
    const first = entryNames[0];
    const rawBytes = await zip.files[first].async('blob');
    coverBlob = new Blob([rawBytes], { type: mimeFromName(first) });
  }
  return { coverBlob, comicInfo };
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
        try {
          const rawBytes = await zip.files[entryName].async('blob');
          const typedBlob = new Blob([rawBytes], { type: mimeFromName(entryName) });
          const url = URL.createObjectURL(typedBlob);
          objectUrls.push(url);
          const dims = await measureImageBlobDimensions(typedBlob, url);
          const shortName = entryName.split('/').pop() || entryName;
          pages.push({
            id: `${file.name}-p-${pIdx}`,
            name: shortName,
            url,
            width: dims.width,
            height: dims.height,
            alt: `${stripExtension(file.name)} page ${pIdx + 1}`,
          });
        } catch {
          // Skip unreadable page entry without failing the entire chapter
        }
        if ((pIdx + 1) % 10 === 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 0));
        }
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
        const dims = await measureImageBlobDimensions(imgFile, url);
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
