import JSZip from 'jszip';
import { Series } from '../types/reader';
import {
  buildChapterSubtitle,
  countIllustrationsInBlocks,
  countWordsInBlocks,
} from '../utils/novelParser';

const NOVEL_COVER_URL = '/src/assets/images/novel_cover_lanterns_1797820118208.jpg';
const INSERT_FRONTISPIECE_URL = '/src/assets/images/novel_insert_harbor_dawn_1797820470573.jpg';
const INSERT_CLOCKSHOP_URL = '/src/assets/images/novel_insert_clockshop_1797820472124.jpg';

const ch1Blocks = [
  {
    id: 'gl-c1-img1',
    type: 'image' as const,
    url: INSERT_FRONTISPIECE_URL,
    alt: 'Color frontispiece: Misty harbor stone landing with amber glass lanterns glowing outside a tea warehouse at sunrise',
    caption: 'Frontispiece — Harbor stone landing at first light',
  },
  {
    id: 'gl-c1-h1',
    type: 'heading' as const,
    level: 1 as const,
    text: 'Prologue — Glass Lanterns',
  },
  {
    id: 'gl-c1-p1',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'By five in the morning, the canal along the eastern seawall kept two skies at once: the pale slate overcast that belonged to the city, and the wavering amber below that belonged to the lantern-keeper.',
      },
    ],
  },
  {
    id: 'gl-c1-p2',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'Renji paused midway over the arched wooden footbridge, tightening the brass clasp on his satchel. Inside rested three thin envelopes stamped with the clock tower seal',
      },
      {
        text: '[1]',
        footnoteId: 'fn-tower-seal',
      },
      {
        text: ', each folded carefully around a slip of paper that never listed a name—only an hour and a bridge.',
      },
    ],
  },
  {
    id: 'gl-c1-p3',
    type: 'paragraph' as const,
    runs: [
      { text: 'The oldest clerk at the harbor station had taught him the rule on his first night: ' },
      { text: 'never read the departure slip beneath a lit lantern.', italic: true },
      { text: ' The ink faded when held too close to the flame.' },
    ],
  },
  {
    id: 'gl-c1-d1',
    type: 'divider' as const,
  },
  {
    id: 'gl-c1-p4',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'Across the water, a single crimson paper ribbon stirred beneath the eaves of the tea warehouse. The tide pushed gently against the stone pylons, making the reflections break into neat vertical bands like pages fanning open.',
      },
    ],
  },
  {
    id: 'gl-c1-q1',
    type: 'blockquote' as const,
    runs: [
      {
        text: '“If the six-ten ferry sounds its horn twice before the mist clears, deliver the blue envelope first. Leave the receipt on the third step beside the oil tin.”',
        italic: true,
      },
    ],
  },
  {
    id: 'gl-c1-p5',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'Far up the hill, the silhouette of the harbor clock tower swallowed the upper edge of the fog. Its hands stood motionless at five minutes past the hour—or perhaps the mist simply refused to give up the minute hand. Renji adjusted his collar against the damp air and walked toward the opposite railing.',
      },
    ],
  },
  {
    id: 'gl-c1-p6',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'He had barely reached the timber steps on the north bank when a quiet bell chimed from behind the warehouse shutters. A girl in a dark wool coat slid the wooden door open just wide enough to show a warm rectangle of candlelight and the rim of a porcelain cup.',
      },
    ],
  },
  {
    id: 'gl-c1-p7',
    type: 'paragraph' as const,
    runs: [
      { text: '“You are early,” she said, looking down at the satchel. “The tide hasn’t turned yet.”' },
    ],
  },
  {
    id: 'gl-c1-p8',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'Renji drew out the envelope tied with red twine and held it out with both hands. “The clock tower runs six minutes ahead when a storm moves inland from the bay.”',
      },
    ],
  },
];

const ch2Blocks = [
  {
    id: 'gl-c2-h1',
    type: 'heading' as const,
    level: 1 as const,
    text: 'Chapter 01 — The Clockmaker’s Receipt',
  },
  {
    id: 'gl-c2-p1',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'The room behind the shutters smelled of cedar shavings, roasted barley tea, and machine oil. Three shelves along the far wall held rows of dismantled pocket watches laid neatly on squares of grey flannel, each labeled with a tiny paper tag.',
      },
    ],
  },
  {
    id: 'gl-c2-p2',
    type: 'paragraph' as const,
    runs: [
      {
        text: '“My grandfather kept every ticket from the harbor courier line,” the girl—Mina—explained as she set the red-twine envelope beside a brass magnifying glass. “He said people forget dates quickly, yet they always remember the exact minute they started waiting for someone.”',
      },
    ],
  },
  {
    id: 'gl-c2-img1',
    type: 'image' as const,
    url: INSERT_CLOCKSHOP_URL,
    alt: 'Black and white light novel interior illustration: Mina carefully opening the red-twine sealed envelope at the watchmaker workbench',
    caption: 'Plate I — Mina breaks the wax seal in the watchmaker workshop',
  },
  {
    id: 'gl-c2-p3',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'She slit the wax edge carefully with a thin bamboo knife and unfolded a single slip of heavy cotton paper. Printed across the top in faded ink was a timetable for a ferry route that had closed twelve winters ago.',
      },
    ],
  },
  {
    id: 'gl-c2-d1',
    type: 'divider' as const,
  },
  {
    id: 'gl-c2-p4',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'Outside, the morning wind shifted, sending a low rumble across the corrugated roof above the dock. The glass lanterns hanging along the eaves tapped lightly against one another in a calm, uneven rhythm.',
      },
    ],
  },
  {
    id: 'gl-c2-q1',
    type: 'blockquote' as const,
    runs: [
      {
        text: '“Platform Seven does not appear on the new harbor map. Follow the oil-stained bricks beneath the arch until the canal turns quiet.”',
        italic: true,
      },
    ],
  },
  {
    id: 'gl-c2-p5',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'Renji stared at the neat handwriting added in pencil along the bottom margin. ',
      },
      {
        text: 'He recognized the slant of the numerals immediately.',
        bold: true,
      },
      {
        text: ' It matched the entry written on the inside cover of his own route ledger—a ledger his mentor had supposedly locked away before leaving town.',
      },
    ],
  },
  {
    id: 'gl-c2-p6',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'Mina slipped a heavy iron key from beneath the counter and placed it gently in the center of the timetable. “If you are still carrying the blue envelope, the first train to the south breakwater leaves in twenty minutes. I’ll grab my coat.”',
      },
    ],
  },
  {
    id: 'gl-c2-p7',
    type: 'paragraph' as const,
    runs: [
      {
        text: 'They stepped back onto the damp stone landing just as the horizon thinned to a pale band of silver. Behind them, the harbor clock tower struck six clear notes across the canal, and for the first time all morning, every lantern flame leaned toward the sea.',
      },
    ],
  },
];

const ch1Words = countWordsInBlocks(ch1Blocks);
const ch1Illusts = countIllustrationsInBlocks(ch1Blocks);
const ch2Words = countWordsInBlocks(ch2Blocks);
const ch2Illusts = countIllustrationsInBlocks(ch2Blocks);

export const SAMPLE_NOVEL_SERIES: Series = {
  id: 'glass-lanterns-at-dawn',
  mediaType: 'novel',
  title: 'Glass Lanterns at Dawn',
  author: 'Haruka Sato',
  formatLabel: 'Light Novel',
  coverUrl: NOVEL_COVER_URL,
  description:
    'In a foggy harbor town governed by a temperamental clock tower, a dawn courier delivers sealed hour-slips that guide strangers to ferries long missing from the maps.',
  isLocal: false,
  chapters: [
    {
      id: 'gl-ch-01',
      name: 'Prologue — Glass Lanterns',
      subtitle: buildChapterSubtitle(ch1Words, ch1Illusts),
      contentType: 'novel',
      pages: [],
      blocks: ch1Blocks,
      footnotes: {
        'fn-tower-seal':
          'Harbor wax seals are stamped in blue for morning tides and slate gray for fog advisories. Any courier opening a seal before reaching the stated bridge forfeits their route license.',
      },
      wordCount: ch1Words,
      illustrationCount: ch1Illusts,
      sourceType: 'sample',
    },
    {
      id: 'gl-ch-02',
      name: 'Chapter 01 — The Clockmaker’s Receipt',
      subtitle: buildChapterSubtitle(ch2Words, ch2Illusts),
      contentType: 'novel',
      pages: [],
      blocks: ch2Blocks,
      wordCount: ch2Words,
      illustrationCount: ch2Illusts,
      sourceType: 'sample',
    },
  ],
};

function runsToHtml(runs: { text: string; italic?: boolean; bold?: boolean }[]): string {
  return runs
    .map((r) => {
      let s = r.text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      if (r.bold) s = `<strong>${s}</strong>`;
      if (r.italic) s = `<em>${s}</em>`;
      return s;
    })
    .join('');
}

/**
 * Generates and downloads a real illustrated `.epub` light novel sample file
 * with cover art and embedded interior illustrations.
 */
export async function downloadSampleEpub(): Promise<void> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
  );

  // Pack cover and interior illustrations into OEBPS/images/
  const imageUrlToHref = new Map<string, string>();
  const packedImages: { id: string; href: string }[] = [];

  const packAsset = async (url: string, filename: string, id: string) => {
    const res = await fetch(url);
    const blob = await res.blob();
    const href = `images/${filename}`;
    zip.file(`OEBPS/${href}`, blob);
    imageUrlToHref.set(url, href);
    packedImages.push({ id, href });
  };

  await packAsset(NOVEL_COVER_URL, 'cover.jpg', 'cover-img');
  await packAsset(INSERT_FRONTISPIECE_URL, 'frontispiece.jpg', 'img-frontispiece');
  await packAsset(INSERT_CLOCKSHOP_URL, 'plate_01.jpg', 'img-plate-01');

  const chapterFiles = SAMPLE_NOVEL_SERIES.chapters.map((ch, idx) => {
    const filename = `chapter_${idx + 1}.xhtml`;
    const body = (ch.blocks ?? [])
      .map((b) => {
        if (b.type === 'heading') return `<h1>${b.text}</h1>`;
        if (b.type === 'divider') return `<hr/>`;
        if (b.type === 'blockquote') return `<blockquote>${runsToHtml(b.runs)}</blockquote>`;
        if (b.type === 'paragraph') return `<p>${runsToHtml(b.runs)}</p>`;
        if (b.type === 'image') {
          const href = imageUrlToHref.get(b.url);
          if (!href) return '';
          const alt = b.alt.replace(/"/g, '&quot;');
          return b.caption
            ? `<figure><img src="${href}" alt="${alt}"/><figcaption>${b.caption}</figcaption></figure>`
            : `<figure><img src="${href}" alt="${alt}"/></figure>`;
        }
        return '';
      })
      .join('\n');
    const xhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
  <head><title>${ch.name}</title></head>
  <body>${body}</body>
</html>`;
    zip.file(`OEBPS/${filename}`, xhtml);
    return { id: `ch${idx + 1}`, filename };
  });

  const manifestImages = packedImages
    .map(
      (img) =>
        `<item id="${img.id}" href="${img.href}" media-type="image/jpeg"${
          img.id === 'cover-img' ? ' properties="cover-image"' : ''
        }/>`
    )
    .join('\n    ');
  const manifestItems = chapterFiles
    .map(
      (c) => `<item id="${c.id}" href="${c.filename}" media-type="application/xhtml+xml"/>`
    )
    .join('\n    ');
  const spineItems = chapterFiles
    .map((c) => `<itemref idref="${c.id}"/>`)
    .join('\n    ');

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:koma:glass-lanterns-at-dawn</dc:identifier>
    <dc:title>${SAMPLE_NOVEL_SERIES.title}</dc:title>
    <dc:creator>${SAMPLE_NOVEL_SERIES.author}</dc:creator>
    <dc:language>en</dc:language>
    <dc:description>${SAMPLE_NOVEL_SERIES.description}</dc:description>
    <meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    ${manifestImages}
    ${manifestItems}
  </manifest>
  <spine>
    ${spineItems}
  </spine>
</package>`
  );

  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Glass_Lanterns_at_Dawn.epub';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
