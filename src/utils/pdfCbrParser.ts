import { createExtractorFromData } from 'node-unrar-js/dist/index.esm.js';
import unrarWasmUrl from 'node-unrar-js/dist/js/unrar.wasm?url';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Chapter, ComicPage, Series } from '../types/reader';
import {
  isImageFilename,
  measureImageBlobDimensions,
  naturalCompare,
  nextUniqueId,
  stripExtension,
  type ParsedImportResult,
} from './cbzParser';
import { isComicInfoFilename, parseComicInfoXml, type ParsedComicInfo } from './comicInfo';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

let cachedUnrarWasm: ArrayBuffer | null = null;

async function getUnrarWasm(): Promise<ArrayBuffer> {
  if (cachedUnrarWasm) return cachedUnrarWasm;
  const res = await fetch(unrarWasmUrl);
  cachedUnrarWasm = await res.arrayBuffer();
  return cachedUnrarWasm;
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

const MAX_AUTO_PEEK_BYTES = 64 * 1024 * 1024;

export async function peekRarCoverAndMeta(
  file: File
): Promise<{ coverBlob?: Blob; comicInfo?: ParsedComicInfo }> {
  if (file.size > MAX_AUTO_PEEK_BYTES) {
    return {};
  }
  const wasmBinary = await getUnrarWasm();
  const data = await file.arrayBuffer();
  const extractor = await createExtractorFromData({ wasmBinary, data });
  const allHeaders = [...extractor.getFileList().fileHeaders].filter((h) => !h.flags.directory);

  let comicInfo: ParsedComicInfo | undefined;
  const xmlHeader = allHeaders.find((h) => isComicInfoFilename(h.name));
  if (xmlHeader) {
    const xmlExtracted = extractor.extract({ files: [xmlHeader.name] });
    for (const item of xmlExtracted.files) {
      if (item.extraction) {
        const text = new TextDecoder('utf-8').decode(item.extraction);
        comicInfo = parseComicInfoXml(text) ?? undefined;
        break;
      }
    }
  }

  const imageHeaders = allHeaders
    .filter((h) => isImageFilename(h.name))
    .sort((a, b) => naturalCompare(a.name, b.name));
  let coverBlob: Blob | undefined;
  if (imageHeaders.length > 0) {
    const first = imageHeaders[0];
    const extracted = extractor.extract({ files: [first.name] });
    for (const item of extracted.files) {
      if (item.extraction) {
        const copy = new Uint8Array(item.extraction);
        coverBlob = new Blob([copy], { type: mimeFromName(first.name) });
        break;
      }
    }
  }
  return { coverBlob, comicInfo };
}

export async function peekPdfCover(file: File): Promise<Blob | undefined> {
  if (file.size > MAX_AUTO_PEEK_BYTES) {
    return undefined;
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages < 1) return undefined;
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetScale = Math.min(1.5, Math.max(0.75, 900 / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale: targetScale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.85)
    );
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup?.();
    return blob ?? undefined;
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

/**
 * Extracts and naturally sorts images from one or more `.cbr` (RAR) comic archives
 * using WebAssembly `node-unrar-js` directly in the browser.
 */
export async function importCbrFiles(
  files: File[],
  onProgress?: (msg: string) => void
): Promise<ParsedImportResult> {
  const sortedFiles = [...files].sort((a, b) => naturalCompare(a.name, b.name));
  const objectUrls: string[] = [];
  const chapters: Chapter[] = [];
  let comicInfo: ParsedComicInfo | undefined;
  onProgress?.('Loading RAR extractor…');
  const wasmBinary = await getUnrarWasm();

  const MAX_CBR_BYTES = 256 * 1024 * 1024;
  for (let cIdx = 0; cIdx < sortedFiles.length; cIdx++) {
    const file = sortedFiles[cIdx];
    if (file.size > MAX_CBR_BYTES) {
      throw new Error(
        `[KOMA-3001] "${file.name}" is too large to extract safely in memory (max 256 MB).`
      );
    }
    onProgress?.(`Extracting ${file.name} (${cIdx + 1}/${sortedFiles.length})…`);
    let data: ArrayBuffer | null = await file.arrayBuffer();

    const extractor = await createExtractorFromData({
      wasmBinary,
      data,
    });
    // Release raw ArrayBuffer once WASM extractor holds its copy
    data = null;

    const list = extractor.getFileList();
    const allHeaders = [...list.fileHeaders].filter((h) => !h.flags.directory);

    if (!comicInfo) {
      const xmlHeader = allHeaders.find((h) => isComicInfoFilename(h.name));
      if (xmlHeader) {
        const xmlExtracted = extractor.extract({ files: [xmlHeader.name] });
        for (const item of xmlExtracted.files) {
          if (item.extraction) {
            const text = new TextDecoder('utf-8').decode(item.extraction);
            comicInfo = parseComicInfoXml(text) ?? undefined;
            break;
          }
        }
      }
    }

    const fileHeaders = allHeaders.filter((h) => isImageFilename(h.name));
    fileHeaders.sort((a, b) => naturalCompare(a.name, b.name));

    if (fileHeaders.length === 0) continue;

    const extracted = extractor.extract({
      files: fileHeaders.map((h) => h.name),
    });

    const pages: ComicPage[] = [];
    const extractedEntries: { name: string; bytes: Uint8Array | null }[] = [];

    for (const item of extracted.files) {
      if (!item.fileHeader.flags.directory && item.extraction) {
        extractedEntries.push({
          name: item.fileHeader.name,
          bytes: item.extraction,
        });
      }
    }

    extractedEntries.sort((a, b) => naturalCompare(a.name, b.name));

    for (let pIdx = 0; pIdx < extractedEntries.length; pIdx++) {
      const entry = extractedEntries[pIdx];
      if (!entry.bytes) continue;
      try {
        const copy = new Uint8Array(entry.bytes);
        // Release reference to the extracted WASM buffer immediately after copying
        entry.bytes = null;
        const blob = new Blob([copy], { type: mimeFromName(entry.name) });
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        const dims = await measureImageBlobDimensions(blob, url);
        pages.push({
          id: nextUniqueId(`cbr-${cIdx}-${pIdx}`),
          name: entry.name.split(/[/\\]/).pop() || entry.name,
          url,
          width: dims.width,
          height: dims.height,
          alt: `${stripExtension(file.name)} page ${pIdx + 1}`,
        });
      } catch {
        entry.bytes = null;
      }
      if ((pIdx + 1) % 8 === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }

    if (pages.length > 0) {
      chapters.push({
        id: nextUniqueId(`cbr-ch-${cIdx}`),
        name: stripExtension(file.name).replace(/_/g, ' '),
        subtitle: 'CBR Archive',
        contentType: 'images',
        pages,
        sourceType: 'cbr',
      });
    }
  }

  if (chapters.length === 0) {
    for (const u of objectUrls) URL.revokeObjectURL(u);
    throw new Error('No readable comic images were found inside that .cbr archive.');
  }

  const title =
    sortedFiles.length === 1
      ? stripExtension(sortedFiles[0].name).replace(/[_-]+/g, ' ')
      : stripExtension(sortedFiles[0].name)
          .replace(/\s*(ch|chapter|vol|volume|#)?\s*\d+.*$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim() || 'CBR Series';

  const finalTitle = comicInfo?.series || comicInfo?.title || title;
  const series: Series = {
    id: nextUniqueId(`cbr-${finalTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`),
    mediaType: 'comic',
    title: finalTitle,
    author: comicInfo?.author || 'Local Library',
    formatLabel: 'CBR Archive',
    coverUrl: chapters[0].pages[0].url,
    chapters,
    description:
      comicInfo?.summary ||
      `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'} extracted locally from RAR archive.`,
    isLocal: true,
    addedAt: Date.now(),
    defaultDirection: comicInfo?.defaultDirection,
    volume: comicInfo?.volume,
  };

  return { series, objectUrls, comicInfo };
}

/**
 * Renders PDF comic/manga/light-novel pages into crisp PNG images using `pdfjs-dist`
 * so they work seamlessly with Vertical Scroll, Single/Double spreads, and Fit Modes.
 */
export async function importPdfFiles(
  files: File[],
  onProgress?: (msg: string) => void
): Promise<ParsedImportResult> {
  const sortedFiles = [...files].sort((a, b) => naturalCompare(a.name, b.name));
  const objectUrls: string[] = [];
  const chapters: Chapter[] = [];

  const MAX_PDF_BYTES = 160 * 1024 * 1024;
  const MAX_PDF_RENDER_PAGES = 300;
  const MAX_PDF_CANVAS_DIM = 2400;

  for (let cIdx = 0; cIdx < sortedFiles.length; cIdx++) {
    const file = sortedFiles[cIdx];
    if (file.size > MAX_PDF_BYTES) {
      throw new Error(
        `[KOMA-3001] "${file.name}" is too large to render safely in memory (max 160 MB).`
      );
    }
    onProgress?.(`Opening ${file.name}…`);
    const data = new Uint8Array(await file.arrayBuffer());
    const loadingTask = pdfjsLib.getDocument({ data });
    const pages: ComicPage[] = [];

    try {
      const pdf = await loadingTask.promise;
      const totalPages = Math.min(pdf.numPages, MAX_PDF_RENDER_PAGES);
      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        onProgress?.(`Rendering ${file.name} — page ${pageNum} / ${totalPages}…`);
        let page: Awaited<ReturnType<typeof pdf.getPage>> | null = null;
        let canvas: HTMLCanvasElement | null = null;
        try {
          page = await pdf.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const desiredScale = Math.min(2.0, Math.max(1.0, 1400 / Math.max(1, baseViewport.width)));
          const maxDimScale = Math.min(
            MAX_PDF_CANVAS_DIM / Math.max(1, baseViewport.width),
            MAX_PDF_CANVAS_DIM / Math.max(1, baseViewport.height)
          );
          const targetScale = Math.max(0.25, Math.min(desiredScale, maxDimScale));
          const viewport = page.getViewport({ scale: targetScale });

          canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          await page.render({ canvas, canvasContext: ctx, viewport }).promise;

          const blob = await new Promise<Blob | null>((resolve) =>
            canvas!.toBlob((b) => resolve(b), 'image/webp', 0.88)
          );
          if (!blob) continue;

          const url = URL.createObjectURL(blob);
          objectUrls.push(url);
          pages.push({
            id: nextUniqueId(`pdf-${cIdx}-${pageNum}`),
            name: `page_${String(pageNum).padStart(3, '0')}.webp`,
            url,
            width: Math.round(viewport.width),
            height: Math.round(viewport.height),
            alt: `${stripExtension(file.name)} page ${pageNum}`,
          });
        } catch {
          // Skip unrenderable page safely
        } finally {
          if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
          }
          page?.cleanup?.();
        }
        if (pageNum % 4 === 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 0));
        }
      }
    } finally {
      await loadingTask.destroy().catch(() => {});
    }

    if (pages.length > 0) {
      chapters.push({
        id: nextUniqueId(`pdf-ch-${cIdx}`),
        name: stripExtension(file.name).replace(/_/g, ' '),
        subtitle: `PDF · ${pages.length} pages`,
        contentType: 'images',
        pages,
        sourceType: 'pdf',
      });
    }
  }

  if (chapters.length === 0) {
    for (const u of objectUrls) URL.revokeObjectURL(u);
    throw new Error('Could not render any pages from that PDF file.');
  }

  const title =
    sortedFiles.length === 1
      ? stripExtension(sortedFiles[0].name).replace(/[_-]+/g, ' ')
      : stripExtension(sortedFiles[0].name)
          .replace(/\s*(ch|chapter|vol|volume|#)?\s*\d+.*$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim() || 'PDF Series';

  const series: Series = {
    id: nextUniqueId(`pdf-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`),
    mediaType: 'comic',
    title,
    author: 'Local Library',
    formatLabel: 'PDF Document',
    coverUrl: chapters[0].pages[0].url,
    chapters,
    description: `${chapters.length} ${chapters.length === 1 ? 'document' : 'documents'} rendered locally from PDF.`,
    isLocal: true,
    addedAt: Date.now(),
  };

  return { series, objectUrls };
}
