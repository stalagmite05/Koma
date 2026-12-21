import JSZip from 'jszip';
import { Series } from '../types/reader';

const COVER_URL = '/src/assets/images/manga_cover_kanda_1797819684743.jpg';
const CH1_P1_URL = '/src/assets/images/manga_ch1_page1_1797819684714.jpg';
const CH1_P2_URL = '/src/assets/images/manga_ch1_page2_1797819685799.jpg';
const CH1_P3_URL = '/src/assets/images/manga_ch1_page3_1797819686700.jpg';
const CH2_P1_URL = '/src/assets/images/manga_ch2_page1_1797819685891.jpg';
const CH2_P2_URL = '/src/assets/images/manga_ch2_page2_1797819686984.jpg';

export const SAMPLE_SERIES: Series[] = [
  {
    id: 'rain-over-kanda',
    mediaType: 'comic',
    title: 'Rain over Kanda',
    author: 'Kenji Takahashi',
    formatLabel: 'Manga & Webtoon',
    coverUrl: COVER_URL,
    description:
      'A late-night courier rides the final commuter line through wet Tokyo arches to deliver an unmarked parcel before dawn.',
    isLocal: false,
    chapters: [
      {
        id: 'rok-ch-01',
        name: 'Chapter 01 — Last Local',
        subtitle: 'Black & White Ink',
        contentType: 'images',
        sourceType: 'sample',
        pages: [
          {
            id: 'rok-ch1-p1',
            name: 'page_01.jpg',
            url: CH1_P1_URL,
            width: 896,
            height: 1152,
            alt: 'Rain over Kanda Chapter 1 Page 1: Elevated tracks, gloved hand holding pocket watch, approaching headlight',
          },
          {
            id: 'rok-ch1-p2',
            name: 'page_02.jpg',
            url: CH1_P2_URL,
            width: 896,
            height: 1152,
            alt: 'Rain over Kanda Chapter 1 Page 2: Stepping off the quiet train into lantern-lit alleys',
          },
          {
            id: 'rok-ch1-p3',
            name: 'page_03.jpg',
            url: CH1_P3_URL,
            width: 896,
            height: 1152,
            alt: 'Rain over Kanda Chapter 1 Page 3: Courier standing beneath historic brick railway overpass in rain',
          },
        ],
      },
      {
        id: 'rok-ch-02',
        name: 'Chapter 02 — After the Rain',
        subtitle: 'Full Color Webtoon',
        contentType: 'images',
        sourceType: 'sample',
        pages: [
          {
            id: 'rok-ch2-p1',
            name: 'page_01.jpg',
            url: CH2_P1_URL,
            width: 896,
            height: 1152,
            alt: 'Rain over Kanda Chapter 2 Page 1: Late-night jazz kissa cafe, steaming cup beside parcel tied in red twine',
          },
          {
            id: 'rok-ch2-p2',
            name: 'page_02.jpg',
            url: CH2_P2_URL,
            width: 896,
            height: 1152,
            alt: 'Rain over Kanda Chapter 2 Page 2: Dawn breaking over wet Tokyo rooftops from above',
          },
        ],
      },
    ],
  },
];

/**
 * Generates and downloads a real `.cbz` archive from Chapter 01
 * so users can immediately test local `.cbz` archive loading in Koma
 * or inside their Windows Rust reader.
 */
export async function downloadSampleCbz(): Promise<void> {
  const zip = new JSZip();
  const sampleChapter = SAMPLE_SERIES[0].chapters[0];

  for (let i = 0; i < sampleChapter.pages.length; i++) {
    const page = sampleChapter.pages[i];
    const response = await fetch(page.url);
    const blob = await response.blob();
    zip.file(page.name, blob);
  }

  const archiveBlob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(archiveBlob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'Rain_over_Kanda_Ch01.cbz';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
