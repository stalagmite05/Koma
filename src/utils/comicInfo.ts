import { ReadingDirection } from '../types/reader';

export interface ParsedComicInfo {
  series?: string;
  title?: string;
  author?: string;
  summary?: string;
  volume?: string;
  number?: string;
  tags: string[];
  defaultDirection?: ReadingDirection;
}

/**
 * Safely parses ComicInfo.xml (ComicRack / Komga / Kavita standard) using DOMParser.
 */
export function parseComicInfoXml(xmlText: string): ParsedComicInfo | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return null;

    const getTag = (name: string): string | undefined => {
      const el =
        doc.getElementsByTagName(name)[0] ??
        Array.from(doc.getElementsByTagName('*')).find(
          (n) => n.localName.toLowerCase() === name.toLowerCase()
        );
      const val = el?.textContent?.trim();
      return val || undefined;
    };

    const series = getTag('Series');
    const title = getTag('Title');
    const writer = getTag('Writer') ?? getTag('Penciller');
    const summary = getTag('Summary');
    const volume = getTag('Volume');
    const number = getTag('Number');
    const genreRaw = getTag('Genre');
    const tagsRaw = getTag('Tags');
    const mangaFlag = getTag('Manga')?.toLowerCase();

    const tags = Array.from(
      new Set(
        [genreRaw, tagsRaw]
          .filter(Boolean)
          .flatMap((s) => s!.split(/[,;/]/))
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

    let defaultDirection: ReadingDirection | undefined;
    if (mangaFlag === 'yesandrighttoleft' || mangaFlag === 'yes') {
      defaultDirection = ReadingDirection.RTL;
    } else if (mangaFlag === 'no') {
      defaultDirection = ReadingDirection.LTR;
    }

    if (!series && !title && !writer && !summary && tags.length === 0 && !defaultDirection) {
      return null;
    }

    return {
      series,
      title,
      author: writer,
      summary,
      volume,
      number,
      tags,
      defaultDirection,
    };
  } catch {
    return null;
  }
}

export function isComicInfoFilename(filename: string): boolean {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  return base.toLowerCase() === 'comicinfo.xml';
}
