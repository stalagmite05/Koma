import { Bookmark, Highlight } from '../types/reader';

function triggerDownload(content: string, filename: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'koma-notes'
  );
}

export function exportHighlightsMarkdown(
  highlights: Highlight[],
  bookmarks: Bookmark[] = [],
  title = 'Koma Reading Notes'
): boolean {
  if (highlights.length === 0 && bookmarks.length === 0) return false;

  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`Exported ${new Date().toLocaleDateString()}`);
  lines.push('');

  if (highlights.length > 0) {
    lines.push('## Highlights & Notes');
    lines.push('');

    const bySeries = new Map<string, Highlight[]>();
    for (const h of highlights) {
      const list = bySeries.get(h.seriesTitle) ?? [];
      list.push(h);
      bySeries.set(h.seriesTitle, list);
    }

    for (const [seriesTitle, items] of bySeries) {
      lines.push(`### ${seriesTitle}`);
      lines.push('');
      const byChapter = new Map<string, Highlight[]>();
      for (const h of items) {
        const list = byChapter.get(h.chapterName) ?? [];
        list.push(h);
        byChapter.set(h.chapterName, list);
      }
      for (const [chapterName, chItems] of byChapter) {
        lines.push(`#### ${chapterName}`);
        lines.push('');
        for (const h of chItems) {
          lines.push(`> ${h.text.replace(/\n/g, '\n> ')}`);
          if (h.note.trim()) {
            lines.push(`- **Note:** ${h.note.trim()}`);
          }
          lines.push(`- *Color:* ${h.color} · *¶${h.blockIndex + 1}*`);
          lines.push('');
        }
      }
    }
  }

  if (bookmarks.length > 0) {
    lines.push('## Bookmarks');
    lines.push('');
    for (const bm of bookmarks) {
      const loc = bm.isNovel ? `¶${bm.pageIndex + 1}` : `Page ${bm.pageIndex + 1}`;
      lines.push(`- **${bm.seriesTitle}** — ${bm.chapterName} (${loc}): ${bm.label}`);
      if (bm.excerpt) {
        lines.push(`  > ${bm.excerpt.replace(/\n/g, '\n  > ')}`);
      }
    }
    lines.push('');
  }

  triggerDownload(lines.join('\n'), `${safeFilename(title)}.md`);
  return true;
}
