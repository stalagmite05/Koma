import JSZip from 'jszip';
import { Chapter, NovelBlock, Series, TextRun } from '../types/reader';
import { isImageFilename, naturalCompare, nextUniqueId, stripExtension } from './cbzParser';

export interface ParsedNovelResult {
  series: Series;
  objectUrls: string[];
}

const XLINK_NS = 'http://www.w3.org/1999/xlink';

export function countWordsInBlocks(blocks: NovelBlock[]): number {
  let words = 0;
  for (const b of blocks) {
    if (b.type === 'heading') {
      words += b.text.trim().split(/\s+/).filter(Boolean).length;
    } else if (b.type === 'paragraph' || b.type === 'blockquote') {
      for (const r of b.runs) {
        words += r.text.trim().split(/\s+/).filter(Boolean).length;
      }
    }
  }
  return words;
}

export function countIllustrationsInBlocks(blocks: NovelBlock[]): number {
  return blocks.filter((b) => b.type === 'image').length;
}

export function buildChapterSubtitle(wordCount: number, illustrationCount: number): string {
  const parts: string[] = [];
  if (wordCount > 0) parts.push(`${wordCount.toLocaleString()} words`);
  if (illustrationCount > 0) {
    parts.push(`${illustrationCount} ${illustrationCount === 1 ? 'illustration' : 'illustrations'}`);
  }
  return parts.join(' · ') || 'Light Novel';
}

export function blockPlainText(block: NovelBlock | undefined): string {
  if (!block) return '';
  if (block.type === 'heading') return block.text.trim();
  if (block.type === 'image') return block.caption || block.alt || 'Illustration';
  if (block.type === 'paragraph' || block.type === 'blockquote') {
    return block.runs.map((r) => r.text).join('').trim();
  }
  return '';
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolveZipPath(baseFilePath: string, relativeHref: string): string {
  const stripped = safeDecode(relativeHref.trim().replace(/\\/g, '/').split('#')[0].split('?')[0]);
  if (stripped.startsWith('/')) return stripped.slice(1);
  const parts = baseFilePath.replace(/\\/g, '/').split('/');
  parts.pop();
  for (const segment of stripped.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

function isSafeDataImageUrl(src: string): boolean {
  return /^data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml);base64,/i.test(src.trim());
}

function mimeFromHref(href: string): string {
  const lower = href.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'image/jpeg';
}

function getImageHrefAttr(el: Element): string {
  return (
    el.getAttribute('src') ||
    el.getAttributeNS(XLINK_NS, 'href') ||
    el.getAttribute('xlink:href') ||
    el.getAttribute('href') ||
    el.getAttribute('data-src') ||
    ''
  ).trim();
}

function mergeAdjacentRuns(runs: TextRun[]): TextRun[] {
  const merged: TextRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(r.bold) &&
      Boolean(prev.italic) === Boolean(r.italic) &&
      !prev.footnoteId &&
      !r.footnoteId
    ) {
      prev.text += r.text;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

function extractRunsFromNode(
  node: Node,
  state: { bold?: boolean; italic?: boolean; footnoteId?: string } = {}
): TextRun[] {
  const runs: TextRun[] = [];
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = (node.textContent ?? '').replace(/\s+/g, ' ');
    if (raw) {
      runs.push({
        text: raw,
        bold: state.bold,
        italic: state.italic,
        ...(state.footnoteId ? { footnoteId: state.footnoteId } : {}),
      });
    }
    return runs;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return runs;

  const el = node as Element;
  const tag = el.localName.toLowerCase();
  if (
    tag === 'script' ||
    tag === 'style' ||
    tag === 'rt' ||
    tag === 'rp' ||
    tag === 'img' ||
    tag === 'svg' ||
    tag === 'image'
  ) {
    return runs;
  }
  if (tag === 'br') {
    runs.push({ text: '\n' });
    return runs;
  }

  let detectedFootnoteId = state.footnoteId;
  if (tag === 'a') {
    const href = el.getAttribute('href') || '';
    const epubType = (
      el.getAttribute('epub:type') ||
      el.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ||
      ''
    ).toLowerCase();
    const looksLikeNoteref =
      epubType.includes('noteref') ||
      el.classList.contains('noteref') ||
      el.classList.contains('footnote-ref') ||
      (href.startsWith('#') && /^(fn|note|ftn|endnote)/i.test(href.slice(1)));
    if (looksLikeNoteref && href.includes('#')) {
      detectedFootnoteId = href.split('#').pop() || undefined;
    }
  }

  const nextState = {
    bold: state.bold || tag === 'strong' || tag === 'b',
    italic: state.italic || tag === 'em' || tag === 'i',
    footnoteId: detectedFootnoteId,
  };

  for (const child of Array.from(el.childNodes)) {
    runs.push(...extractRunsFromNode(child, nextState));
  }
  return runs;
}

function findZipEntry(zip: JSZip, targetPath: string): JSZip.JSZipObject | null {
  const exact = zip.file(targetPath);
  if (exact) return exact;

  const lowerTarget = targetPath.toLowerCase();
  const keys = Object.keys(zip.files).filter((k) => !zip.files[k].dir);

  const ciMatch = keys.find((k) => k.toLowerCase() === lowerTarget);
  if (ciMatch) return zip.file(ciMatch);

  const decodedTarget = safeDecode(lowerTarget);
  const decodedMatch = keys.find((k) => safeDecode(k.toLowerCase()) === decodedTarget);
  if (decodedMatch) return zip.file(decodedMatch);

  // Fallback: match by basename if an EPUB has sloppy relative paths
  const targetBase = decodedTarget.split('/').pop();
  if (targetBase) {
    const baseMatch = keys.find(
      (k) => safeDecode(k.toLowerCase()).split('/').pop() === targetBase
    );
    if (baseMatch) return zip.file(baseMatch);
  }
  return null;
}

async function resolveEpubImageUrl(
  zip: JSZip,
  chapterPath: string,
  srcAttr: string,
  urlCache: Map<string, string>,
  objectUrls: string[]
): Promise<string | null> {
  const trimmed = srcAttr.trim();
  if (!trimmed) return null;

  // Support embedded base64 data images safely
  if (isSafeDataImageUrl(trimmed)) return trimmed;
  if (/^https?:/i.test(trimmed)) return null;

  const resolved = resolveZipPath(chapterPath, trimmed);
  const cacheKey = resolved.toLowerCase();
  if (urlCache.has(cacheKey)) return urlCache.get(cacheKey) ?? null;

  const zipEntry = findZipEntry(zip, resolved);
  if (!zipEntry) return null;

  const blob = await zipEntry.async('blob');
  const typed = new Blob([blob], { type: mimeFromHref(zipEntry.name) });
  const url = URL.createObjectURL(typed);
  urlCache.set(cacheKey, url);
  objectUrls.push(url);
  return url;
}

async function collectNestedImageElements(
  root: Element,
  chapterPath: string,
  zip: JSZip,
  urlCache: Map<string, string>,
  objectUrls: string[],
  pushId: () => string,
  caption?: string
): Promise<NovelBlock[]> {
  const found: NovelBlock[] = [];
  const seen = new Set<Element>();

  // Walk in document order so interleaved img and svg/image stay ordered properly
  const all = Array.from(root.querySelectorAll('img, image'));
  for (const el of all) {
    if (seen.has(el)) continue;
    seen.add(el);
    const src = getImageHrefAttr(el);
    if (!src) continue;
    const url = await resolveEpubImageUrl(zip, chapterPath, src, urlCache, objectUrls);
    if (url) {
      found.push({
        id: pushId(),
        type: 'image',
        url,
        alt: el.getAttribute('alt') || caption || 'Light novel illustration',
        caption,
      });
    }
  }
  return found;
}

async function parseXhtmlToBlocks(
  xhtml: string,
  chapterPath: string,
  zip: JSZip,
  urlCache: Map<string, string>,
  objectUrls: string[]
): Promise<{ title?: string; blocks: NovelBlock[]; footnotes: Record<string, string> }> {
  const parser = new DOMParser();
  let doc = parser.parseFromString(xhtml, 'application/xhtml+xml');
  if (doc.querySelector('parsererror')) {
    doc = parser.parseFromString(xhtml, 'text/html');
  }

  const footnotes: Record<string, string> = {};
  for (const fnEl of Array.from(
    doc.querySelectorAll('aside[id], [role="doc-footnote"][id], li[id^="fn"], div[id^="fn"]')
  )) {
    const id = fnEl.getAttribute('id');
    const txt = (fnEl.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (id && txt) {
      footnotes[id] = txt;
    }
  }

  const docTitle = doc.querySelector('title')?.textContent?.trim() || undefined;
  const body = doc.body ?? doc.querySelector('body') ?? doc.documentElement;
  const blocks: NovelBlock[] = [];
  let seq = 0;

  const pushId = () => `${chapterPath.replace(/[^a-zA-Z0-9]/g, '')}-b-${seq++}`;

  const walk = async (container: Element) => {
    for (const node of Array.from(container.children)) {
      const tag = node.localName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'nav') continue;

      if (tag === 'hr') {
        blocks.push({ id: pushId(), type: 'divider' });
        continue;
      }

      if (tag === 'figure') {
        const captionText = node.querySelector('figcaption')?.textContent?.replace(/\s+/g, ' ').trim() || undefined;
        const imgBlocks = await collectNestedImageElements(
          node,
          chapterPath,
          zip,
          urlCache,
          objectUrls,
          pushId,
          captionText
        );
        if (imgBlocks.length > 0) {
          blocks.push(...imgBlocks);
        } else if (captionText) {
          blocks.push({
            id: pushId(),
            type: 'paragraph',
            runs: [{ text: captionText, italic: true }],
          });
        }
        continue;
      }

      if (tag === 'img' || tag === 'image') {
        const src = getImageHrefAttr(node);
        const url = await resolveEpubImageUrl(zip, chapterPath, src, urlCache, objectUrls);
        if (url) {
          blocks.push({
            id: pushId(),
            type: 'image',
            url,
            alt: node.getAttribute('alt') || 'Light novel illustration',
          });
        }
        continue;
      }

      if (tag === 'svg') {
        const imgBlocks = await collectNestedImageElements(
          node,
          chapterPath,
          zip,
          urlCache,
          objectUrls,
          pushId
        );
        blocks.push(...imgBlocks);
        continue;
      }

      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
        // Check if heading wraps a title illustration banner
        const imgBlocks = await collectNestedImageElements(
          node,
          chapterPath,
          zip,
          urlCache,
          objectUrls,
          pushId
        );
        blocks.push(...imgBlocks);

        const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text) {
          const level: 1 | 2 | 3 = tag === 'h1' ? 1 : tag === 'h2' ? 2 : 3;
          blocks.push({ id: pushId(), type: 'heading', level, text });
        }
        continue;
      }

      if (tag === 'blockquote') {
        const imgBlocks = await collectNestedImageElements(
          node,
          chapterPath,
          zip,
          urlCache,
          objectUrls,
          pushId
        );
        blocks.push(...imgBlocks);

        const runs = mergeAdjacentRuns(extractRunsFromNode(node));
        const text = runs.map((r) => r.text).join('').trim();
        if (text) {
          blocks.push({ id: pushId(), type: 'blockquote', runs });
        }
        continue;
      }

      if (tag === 'p' || tag === 'li') {
        const imgBlocks = await collectNestedImageElements(
          node,
          chapterPath,
          zip,
          urlCache,
          objectUrls,
          pushId
        );
        blocks.push(...imgBlocks);

        const runs = mergeAdjacentRuns(extractRunsFromNode(node));
        const joined = runs.map((r) => r.text).join('').trim();
        if (joined) {
          if (/^(\*\s*){3,}$|^(-\s*){3,}$|^(◆\s*)+$|^(◇\s*)+$/.test(joined)) {
            blocks.push({ id: pushId(), type: 'divider' });
          } else {
            blocks.push({
              id: pushId(),
              type: 'paragraph',
              runs: runs.map((r, idx) =>
                idx === 0 ? { ...r, text: r.text.replace(/^\s+/, '') } : r
              ),
            });
          }
        }
        continue;
      }

      // Recurse into containers (div, section, article, main, a, span, etc.)
      if (node.children.length > 0) {
        await walk(node);
      } else {
        const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text) {
          blocks.push({
            id: pushId(),
            type: 'paragraph',
            runs: [{ text }],
          });
        }
      }
    }
  };

  if (body) await walk(body);

  const firstHeading = blocks.find((b) => b.type === 'heading');
  const title =
    (firstHeading && firstHeading.type === 'heading' ? firstHeading.text : undefined) ||
    docTitle;

  return { title, blocks, footnotes };
}

function createTypographicCover(title: string, author: string): string {
  const safeTitle = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .slice(0, 42);
  const safeAuthor = author
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .slice(0, 32);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
    <rect width="600" height="800" fill="#17161B"/>
    <rect x="44" y="44" width="512" height="712" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
    <line x1="88" y1="220" x2="170" y2="220" stroke="#E11D48" stroke-width="3"/>
    <text x="88" y="300" fill="#F4F4F5" font-family="Georgia, serif" font-size="38" font-weight="600">${safeTitle}</text>
    <text x="88" y="690" fill="#A1A1AA" font-family="sans-serif" font-size="20">${safeAuthor}</text>
    <text x="88" y="720" fill="#71717A" font-family="monospace" font-size="14">LIGHT NOVEL</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function parseInlineMarkdown(line: string): TextRun[] {
  const runs: TextRun[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|__[^_]+__|_[^_]+_)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      runs.push({ text: line.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') || token.startsWith('__')) {
      runs.push({ text: token.slice(2, -2), bold: true });
    } else {
      runs.push({ text: token.slice(1, -1), italic: true });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    runs.push({ text: line.slice(lastIndex) });
  }
  return runs.length > 0 ? runs : [{ text: line }];
}

function resolveSiblingImage(
  ref: string,
  siblingImages: Map<string, string>
): string | null {
  const trimmed = ref.trim();
  if (!trimmed) return null;
  if (isSafeDataImageUrl(trimmed)) return trimmed;

  const normalized = safeDecode(trimmed.replace(/\\/g, '/').replace(/^\.\//, '')).toLowerCase();
  if (siblingImages.has(normalized)) return siblingImages.get(normalized) ?? null;

  const base = normalized.split('/').pop();
  if (base && siblingImages.has(base)) return siblingImages.get(base) ?? null;

  // Suffix match for relative paths like "../images/plate1.png"
  for (const [key, url] of siblingImages.entries()) {
    if (key.endsWith(`/${normalized}`) || normalized.endsWith(`/${key}`)) {
      return url;
    }
  }
  return null;
}

function parsePlainTextOrMarkdown(
  rawText: string,
  chapterIdPrefix: string,
  siblingImages: Map<string, string>
): NovelBlock[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawChunks = normalized.split(/\n{2,}/);
  const blocks: NovelBlock[] = [];
  let seq = 0;

  for (const rawChunk of rawChunks) {
    const trimmed = rawChunk.trim();
    if (!trimmed) continue;

    if (/^(\*\s*){3,}$|^(-\s*){3,}$|^(_\s*){3,}$|^(◆\s*)+$/.test(trimmed)) {
      blocks.push({ id: `${chapterIdPrefix}-b-${seq++}`, type: 'divider' });
      continue;
    }

    // Markdown image: ![alt text](path/to/image.jpg)
    const mdImg = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/);
    if (mdImg) {
      const resolvedUrl = resolveSiblingImage(mdImg[2], siblingImages);
      if (resolvedUrl) {
        blocks.push({
          id: `${chapterIdPrefix}-b-${seq++}`,
          type: 'image',
          url: resolvedUrl,
          alt: mdImg[1] || 'Light novel illustration',
          caption: mdImg[3] || (mdImg[1] || undefined),
        });
      }
      continue;
    }

    // Inline HTML image inside TXT/MD: <img src="..." alt="..." />
    const htmlImg = trimmed.match(/^<img\s+[^>]*src=["']([^"']+)["'][^>]*\/?>$/i);
    if (htmlImg) {
      const altMatch = trimmed.match(/alt=["']([^"']*)["']/i);
      const resolvedUrl = resolveSiblingImage(htmlImg[1], siblingImages);
      if (resolvedUrl) {
        blocks.push({
          id: `${chapterIdPrefix}-b-${seq++}`,
          type: 'image',
          url: resolvedUrl,
          alt: altMatch?.[1] || 'Light novel illustration',
        });
      }
      continue;
    }

    const mdHeading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (mdHeading) {
      const level = Math.min(3, mdHeading[1].length) as 1 | 2 | 3;
      blocks.push({
        id: `${chapterIdPrefix}-b-${seq++}`,
        type: 'heading',
        level,
        text: mdHeading[2].trim(),
      });
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteBody = trimmed
        .split('\n')
        .map((l) => l.replace(/^>\s?/, ''))
        .join(' ')
        .trim();
      blocks.push({
        id: `${chapterIdPrefix}-b-${seq++}`,
        type: 'blockquote',
        runs: parseInlineMarkdown(quoteBody),
      });
      continue;
    }

    // Handle lines containing embedded markdown images inside a larger paragraph block
    const inlineImgPattern = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g;
    if (inlineImgPattern.test(trimmed)) {
      inlineImgPattern.lastIndex = 0;
      let cursor = 0;
      let m: RegExpExecArray | null;
      while ((m = inlineImgPattern.exec(trimmed)) !== null) {
        const before = trimmed.slice(cursor, m.index).replace(/\n+/g, ' ').trim();
        if (before) {
          blocks.push({
            id: `${chapterIdPrefix}-b-${seq++}`,
            type: 'paragraph',
            runs: parseInlineMarkdown(before),
          });
        }
        const resolvedUrl = resolveSiblingImage(m[2], siblingImages);
        if (resolvedUrl) {
          blocks.push({
            id: `${chapterIdPrefix}-b-${seq++}`,
            type: 'image',
            url: resolvedUrl,
            alt: m[1] || 'Light novel illustration',
            caption: m[3] || (m[1] || undefined),
          });
        }
        cursor = m.index + m[0].length;
      }
      const after = trimmed.slice(cursor).replace(/\n+/g, ' ').trim();
      if (after) {
        blocks.push({
          id: `${chapterIdPrefix}-b-${seq++}`,
          type: 'paragraph',
          runs: parseInlineMarkdown(after),
        });
      }
      continue;
    }

    const singleLine = trimmed.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ');
    blocks.push({
      id: `${chapterIdPrefix}-b-${seq++}`,
      type: 'paragraph',
      runs: parseInlineMarkdown(singleLine),
    });
  }

  return blocks;
}

const CHAPTER_SPLIT_REGEX =
  /^(#{1,2}\s+.+|(?:chapter|prologue|epilogue|interlude|volume|part)\b(?:\s+\d+|\s+[ivxlcdm]+)?(?:\s*[:—–-]\s*.+)?)$/i;

function splitTextIntoChapters(
  rawText: string,
  fallbackName: string,
  siblingImages: Map<string, string>
): Chapter[] {
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const sections: { title: string; bodyLines: string[] }[] = [];
  let current: { title: string; bodyLines: string[] } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const isChapterHeader =
      trimmed.length > 0 &&
      trimmed.length < 90 &&
      CHAPTER_SPLIT_REGEX.test(trimmed);

    if (isChapterHeader && (current === null || current.bodyLines.join('').trim().length > 120)) {
      if (current) sections.push(current);
      current = {
        title: trimmed.replace(/^#{1,2}\s+/, ''),
        bodyLines: [],
      };
    } else {
      if (!current) {
        current = { title: fallbackName, bodyLines: [] };
      }
      current.bodyLines.push(line);
    }
  }
  if (current) sections.push(current);

  const valid = sections.filter((s) => s.bodyLines.join('').trim().length > 0);
  if (valid.length === 0) return [];

  return valid.map((section, idx) => {
    const id = nextUniqueId(`txt-${idx}`);
    const blocks = parsePlainTextOrMarkdown(section.bodyLines.join('\n'), id, siblingImages);
    const wordCount = countWordsInBlocks(blocks);
    const illustrationCount = countIllustrationsInBlocks(blocks);
    return {
      id,
      name: section.title,
      subtitle: buildChapterSubtitle(wordCount, illustrationCount),
      contentType: 'novel',
      pages: [],
      blocks,
      wordCount,
      illustrationCount,
      sourceType: 'text',
    };
  });
}

async function parseEpubFile(
  file: File,
  onProgress?: (msg: string) => void
): Promise<ParsedNovelResult> {
  const MAX_EPUB_BYTES = 128 * 1024 * 1024;
  if (file.size > MAX_EPUB_BYTES) {
    throw new Error(
      `[KOMA-3001] "${file.name}" is too large to unpack safely in memory (max 128 MB).`
    );
  }
  onProgress?.(`Opening ${file.name}...`);
  const zip = await JSZip.loadAsync(file);
  const objectUrls: string[] = [];
  const urlCache = new Map<string, string>();
  const parser = new DOMParser();

  const containerXml = await zip.file('META-INF/container.xml')?.async('string');
  let opfPath = '';
  if (containerXml) {
    const containerDoc = parser.parseFromString(containerXml, 'application/xml');
    opfPath =
      containerDoc.querySelector('rootfile')?.getAttribute('full-path') || '';
  }
  if (!opfPath) {
    opfPath =
      Object.keys(zip.files).find((k) => k.toLowerCase().endsWith('.opf')) || '';
  }
  const opfEntry = findZipEntry(zip, opfPath);
  if (!opfEntry) {
    throw new Error('Invalid EPUB: could not locate package metadata (.opf).');
  }
  opfPath = opfEntry.name;

  const opfXml = await opfEntry.async('string');
  const opfDoc = parser.parseFromString(opfXml, 'application/xml');

  const title =
    opfDoc.querySelector('title')?.textContent?.trim() ||
    stripExtension(file.name).replace(/[_-]+/g, ' ');
  const author =
    opfDoc.querySelector('creator')?.textContent?.trim() || 'Unknown Author';
  const description =
    opfDoc.querySelector('description')?.textContent?.replace(/<[^>]+>/g, '').trim() ||
    `Imported EPUB light novel (${file.name}).`;

  const manifest = new Map<
    string,
    { href: string; mediaType: string; properties: string }
  >();
  for (const item of Array.from(opfDoc.querySelectorAll('manifest > item'))) {
    const id = item.getAttribute('id') || '';
    const href = item.getAttribute('href') || '';
    if (!id || !href) continue;
    manifest.set(id, {
      href,
      mediaType: item.getAttribute('media-type') || '',
      properties: item.getAttribute('properties') || '',
    });
  }

  // Extract cover art if specified
  let coverUrl = '';
  const coverMeta = opfDoc.querySelector('meta[name="cover"]')?.getAttribute('content');
  const coverEntry =
    (coverMeta && manifest.get(coverMeta)) ||
    Array.from(manifest.values()).find((m) =>
      m.properties.toLowerCase().includes('cover-image')
    ) ||
    Array.from(manifest.values()).find(
      (m) => m.mediaType.startsWith('image/') && /cover/i.test(m.href)
    );

  if (coverEntry) {
    const resolvedCover = await resolveEpubImageUrl(
      zip,
      opfPath,
      coverEntry.href,
      urlCache,
      objectUrls
    );
    if (resolvedCover) coverUrl = resolvedCover;
  }

  const spineRefs = Array.from(opfDoc.querySelectorAll('spine > itemref'))
    .map((el) => el.getAttribute('idref') || '')
    .filter(Boolean);

  const chapters: Chapter[] = [];
  for (let i = 0; i < spineRefs.length; i++) {
    const entry = manifest.get(spineRefs[i]);
    if (!entry) continue;

    // Handle direct image spine items (common in light novel color inserts)
    const isDirectImage = entry.mediaType.startsWith('image/') || isImageFilename(entry.href);
    if (isDirectImage) {
      const url = await resolveEpubImageUrl(zip, opfPath, entry.href, urlCache, objectUrls);
      if (url) {
        chapters.push({
          id: nextUniqueId(`epub-img-${i}`),
          name: stripExtension(entry.href).replace(/[_-]+/g, ' ') || `Illustration ${i + 1}`,
          subtitle: buildChapterSubtitle(0, 1),
          contentType: 'novel',
          pages: [],
          blocks: [
            {
              id: `epub-img-b-${i}`,
              type: 'image',
              url,
              alt: `Illustration ${i + 1}`,
            },
          ],
          wordCount: 0,
          illustrationCount: 1,
          sourceType: 'epub',
        });
      }
      continue;
    }

    const isHtml =
      entry.mediaType.includes('html') ||
      /\.(xhtml|html|htm)$/i.test(entry.href);
    if (!isHtml) continue;

    const fullPath = resolveZipPath(opfPath, entry.href);
    const zipFile = findZipEntry(zip, fullPath);
    if (!zipFile) continue;

    onProgress?.(`Parsing chapter ${i + 1} / ${spineRefs.length}...`);
    const xhtml = await zipFile.async('string');
    const parsed = await parseXhtmlToBlocks(
      xhtml,
      zipFile.name,
      zip,
      urlCache,
      objectUrls
    );

    const hasContent = parsed.blocks.some(
      (b) =>
        b.type === 'image' ||
        b.type === 'heading' ||
        ((b.type === 'paragraph' || b.type === 'blockquote') &&
          b.runs.map((r) => r.text).join('').trim().length > 0)
    );
    if (!hasContent) continue;

    const chapterWords = countWordsInBlocks(parsed.blocks);
    const illustrationCount = countIllustrationsInBlocks(parsed.blocks);
    const isCoverOnly = chapterWords === 0 && illustrationCount > 0;
    const fallbackTitle = isCoverOnly
      ? chapters.length === 0
        ? 'Cover & Frontispiece'
        : `Illustrations (${illustrationCount})`
      : `Chapter ${String(chapters.length + 1).padStart(2, '0')}`;

    chapters.push({
      id: nextUniqueId(`epub-${i}`),
      name: parsed.title || fallbackTitle,
      subtitle: buildChapterSubtitle(chapterWords, illustrationCount),
      contentType: 'novel',
      pages: [],
      blocks: parsed.blocks,
      footnotes: Object.keys(parsed.footnotes).length > 0 ? parsed.footnotes : undefined,
      wordCount: chapterWords,
      illustrationCount,
      sourceType: 'epub',
    });
  }

  // Fallback cover: first extracted illustration if metadata lacked cover
  if (!coverUrl) {
    for (const ch of chapters) {
      const firstImg = ch.blocks?.find((b) => b.type === 'image');
      if (firstImg && firstImg.type === 'image') {
        coverUrl = firstImg.url;
        break;
      }
    }
  }
  if (!coverUrl) {
    coverUrl = createTypographicCover(title, author);
  }

  if (chapters.length === 0) {
    for (const u of objectUrls) URL.revokeObjectURL(u);
    throw new Error('No readable chapters were found inside that EPUB file.');
  }

  return {
    series: {
      id: nextUniqueId(`epub-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`),
      mediaType: 'novel',
      title,
      author,
      formatLabel: 'EPUB Light Novel',
      coverUrl,
      chapters,
      description,
      isLocal: true,
    },
    objectUrls,
  };
}

/**
 * Parses `.epub`, `.txt`, or `.md` light novel files locally in memory,
 * including embedded EPUB illustrations (SVG xlink:href, img, figure, data URIs)
 * and sibling image files dropped alongside Markdown/TXT chapters.
 */
export async function importLightNovelFiles(
  files: File[],
  onProgress?: (msg: string) => void
): Promise<ParsedNovelResult> {
  const epubFiles = files
    .filter((f) => /\.epub$/i.test(f.name))
    .sort((a, b) => naturalCompare(a.name, b.name));

  if (epubFiles.length === 1) {
    return parseEpubFile(epubFiles[0], onProgress);
  }

  if (epubFiles.length > 1) {
    const combinedChapters: Chapter[] = [];
    const combinedUrls: string[] = [];
    let primary: ParsedNovelResult | null = null;

    for (let i = 0; i < epubFiles.length; i++) {
      const epubFile = epubFiles[i];
      onProgress?.(`Opening ${epubFile.name} (${i + 1}/${epubFiles.length})...`);
      const parsed = await parseEpubFile(epubFile, onProgress);
      if (!primary) primary = parsed;
      const volLabel = stripExtension(epubFile.name).replace(/[_-]+/g, ' ').trim();
      const prefixed = parsed.series.chapters.map((ch) => ({
        ...ch,
        name:
          volLabel && !ch.name.toLowerCase().includes(volLabel.toLowerCase())
            ? `${volLabel} — ${ch.name}`
            : ch.name,
      }));
      combinedChapters.push(...prefixed);
      combinedUrls.push(...parsed.objectUrls);
    }

    if (!primary || combinedChapters.length === 0) {
      throw new Error('No readable chapters were found inside those EPUB files.');
    }

    return {
      series: {
        ...primary.series,
        chapters: combinedChapters,
        description: `${epubFiles.length} EPUB volumes (${combinedChapters.length} chapters) imported locally.`,
      },
      objectUrls: combinedUrls,
    };
  }

  const textFiles = files
    .filter((f) => /\.(txt|md|markdown)$/i.test(f.name))
    .sort((a, b) => naturalCompare(a.name, b.name));

  if (textFiles.length === 0) {
    throw new Error('No .epub, .txt, or .md light novel files found.');
  }

  // Index any sibling image files dropped alongside TXT/MD chapters
  const objectUrls: string[] = [];
  const siblingImages = new Map<string, string>();
  const rawImgFiles = files.filter((f) => isImageFilename(f.name));
  let firstSiblingCover = '';

  for (const imgFile of rawImgFiles) {
    const url = URL.createObjectURL(imgFile);
    objectUrls.push(url);
    if (!firstSiblingCover) firstSiblingCover = url;
    siblingImages.set(imgFile.name.toLowerCase(), url);
    const rel = (imgFile as File & { webkitRelativePath?: string }).webkitRelativePath;
    if (rel) {
      siblingImages.set(rel.replace(/\\/g, '/').toLowerCase(), url);
    }
  }

  let chapters: Chapter[] = [];
  let title = stripExtension(textFiles[0].name).replace(/[_-]+/g, ' ');

  if (textFiles.length === 1) {
    onProgress?.(`Reading ${textFiles[0].name}...`);
    const raw = await textFiles[0].text();
    chapters = splitTextIntoChapters(raw, title, siblingImages);
  } else {
    const commonPrefix = stripExtension(textFiles[0].name)
      .replace(/\s*(ch|chapter|vol|volume|#)?\s*\d+.*$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    title = commonPrefix || 'Imported Light Novel';

    for (let i = 0; i < textFiles.length; i++) {
      const f = textFiles[i];
      onProgress?.(`Reading ${f.name} (${i + 1}/${textFiles.length})...`);
      const raw = await f.text();
      const id = nextUniqueId(`txt-${i}`);
      const blocks = parsePlainTextOrMarkdown(raw, id, siblingImages);
      const wordCount = countWordsInBlocks(blocks);
      const illustrationCount = countIllustrationsInBlocks(blocks);
      chapters.push({
        id,
        name: stripExtension(f.name).replace(/[_-]+/g, ' '),
        subtitle: buildChapterSubtitle(wordCount, illustrationCount),
        contentType: 'novel',
        pages: [],
        blocks,
        wordCount,
        illustrationCount,
        sourceType: 'text',
      });
    }
  }

  if (chapters.length === 0) {
    for (const u of objectUrls) URL.revokeObjectURL(u);
    throw new Error('Those text files appear to be empty.');
  }

  // Pick cover: first referenced illustration in chapters, else first sibling image, else typographic cover
  let coverUrl = '';
  for (const ch of chapters) {
    const firstImg = ch.blocks?.find((b) => b.type === 'image');
    if (firstImg && firstImg.type === 'image') {
      coverUrl = firstImg.url;
      break;
    }
  }
  if (!coverUrl) {
    coverUrl = firstSiblingCover || createTypographicCover(title, 'Local Light Novel');
  }

  return {
    series: {
      id: nextUniqueId(`novel-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`),
      mediaType: 'novel',
      title,
      author: 'Local Library',
      formatLabel: textFiles[0].name.toLowerCase().endsWith('.md')
        ? 'Markdown Novel'
        : 'Text Light Novel',
      coverUrl,
      chapters,
      description: `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'} imported from your device.`,
      isLocal: true,
    },
    objectUrls,
  };
}
