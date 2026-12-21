import { MediaType } from '../types/reader';

export interface AniListSearchResult {
  id: number;
  title: string;
  nativeTitle?: string;
  format: string; // MANGA, NOVEL, ONE_SHOT, etc.
  status: string; // RELEASING, FINISHED, NOT_YET_RELEASED, CANCELLED, HIATUS
  chapters: number | null;
  volumes: number | null;
  coverUrl?: string;
  largeCoverUrl?: string;
  siteUrl: string;
  updatedAt?: number;
}

export interface SeriesTrackerInfo {
  provider: 'anilist';
  externalId: number;
  title: string;
  format: string;
  status: string;
  siteUrl: string;
  knownChapters: number | null;
  knownVolumes: number | null;
  latestChapters: number | null;
  latestVolumes: number | null;
  hasUpdate: boolean;
  lastCheckedAt: number;
}

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

const SEARCH_QUERY = `
query ($search: String, $type: MediaType) {
  Page(page: 1, perPage: 8) {
    media(search: $search, type: $type, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      format
      status
      chapters
      volumes
      siteUrl
      updatedAt
      title {
        english
        romaji
        native
      }
      coverImage {
        medium
        large
        extraLarge
      }
    }
  }
}
`;

const BY_IDS_QUERY = `
query ($ids: [Int]) {
  Page(page: 1, perPage: 50) {
    media(id_in: $ids, type: MANGA) {
      id
      format
      status
      chapters
      volumes
      siteUrl
      updatedAt
      title {
        english
        romaji
        native
      }
    }
  }
}
`;

interface RawAniListMedia {
  id: number;
  format?: string;
  status?: string;
  chapters?: number | null;
  volumes?: number | null;
  siteUrl?: string;
  updatedAt?: number;
  title?: { english?: string | null; romaji?: string | null; native?: string | null };
  coverImage?: { medium?: string | null; large?: string | null; extraLarge?: string | null };
}

function mapMedia(m: RawAniListMedia): AniListSearchResult {
  const title = m.title?.english || m.title?.romaji || m.title?.native || `AniList #${m.id}`;
  const largeCoverUrl = m.coverImage?.extraLarge || m.coverImage?.large || m.coverImage?.medium || undefined;
  return {
    id: m.id,
    title,
    nativeTitle: m.title?.native || undefined,
    format: m.format || 'MANGA',
    status: m.status || 'UNKNOWN',
    chapters: typeof m.chapters === 'number' ? m.chapters : null,
    volumes: typeof m.volumes === 'number' ? m.volumes : null,
    coverUrl: m.coverImage?.medium || m.coverImage?.large || undefined,
    largeCoverUrl,
    siteUrl: m.siteUrl || `https://anilist.co/manga/${m.id}`,
    updatedAt: m.updatedAt,
  };
}

export async function searchAniList(
  query: string,
  mediaType?: MediaType
): Promise<AniListSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      query: SEARCH_QUERY,
      variables: {
        search: trimmed,
        type: 'MANGA', // AniList stores both manga and light novels under MANGA (format=NOVEL)
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`AniList returned HTTP ${res.status}. Please try again shortly.`);
  }

  const json = (await res.json()) as {
    data?: { Page?: { media?: RawAniListMedia[] } };
    errors?: { message?: string }[];
  };

  if (json.errors?.length) {
    throw new Error(json.errors[0].message || 'AniList query error.');
  }

  const items = (json.data?.Page?.media ?? []).map(mapMedia);

  // Float matching format (NOVEL for light novels, MANGA/ONE_SHOT for comics) to the top
  if (mediaType === 'novel') {
    items.sort((a, b) => (b.format === 'NOVEL' ? 1 : 0) - (a.format === 'NOVEL' ? 1 : 0));
  } else if (mediaType === 'comic') {
    items.sort((a, b) => (b.format !== 'NOVEL' ? 1 : 0) - (a.format !== 'NOVEL' ? 1 : 0));
  }

  return items;
}

export async function checkAniListUpdates(
  ids: number[]
): Promise<Map<number, AniListSearchResult>> {
  const result = new Map<number, AniListSearchResult>();
  const uniqueIds = Array.from(new Set(ids.filter((n) => Number.isFinite(n) && n > 0)));
  if (uniqueIds.length === 0) return result;

  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      query: BY_IDS_QUERY,
      variables: { ids: uniqueIds.slice(0, 50) },
    }),
  });

  if (!res.ok) {
    throw new Error(`AniList returned HTTP ${res.status}.`);
  }

  const json = (await res.json()) as {
    data?: { Page?: { media?: RawAniListMedia[] } };
    errors?: { message?: string }[];
  };

  if (json.errors?.length) {
    throw new Error(json.errors[0].message || 'AniList update check failed.');
  }

  for (const raw of json.data?.Page?.media ?? []) {
    const mapped = mapMedia(raw);
    result.set(mapped.id, mapped);
  }
  return result;
}

export function formatAniListStatus(status: string): string {
  switch (status) {
    case 'RELEASING':
      return 'Releasing';
    case 'FINISHED':
      return 'Finished';
    case 'HIATUS':
      return 'Hiatus';
    case 'CANCELLED':
      return 'Cancelled';
    case 'NOT_YET_RELEASED':
      return 'Upcoming';
    default:
      return status || 'Unknown';
  }
}

export function formatAniListFormat(format: string): string {
  switch (format) {
    case 'NOVEL':
      return 'Light Novel';
    case 'ONE_SHOT':
      return 'One-shot';
    case 'MANGA':
      return 'Manga';
    default:
      return format || 'Series';
  }
}

/** Standard book estimate: ~250 words per printed page. */
export const WORDS_PER_NOVEL_PAGE = 250;

export function estimateNovelPages(wordCount: number): number {
  if (!wordCount || wordCount <= 0) return 0;
  return Math.max(1, Math.round(wordCount / WORDS_PER_NOVEL_PAGE));
}

export function getSeriesWordAndPageCounts(
  chapters: { contentType: 'images' | 'novel'; wordCount?: number; pages: unknown[]; estimatedPages?: number }[]
): {
  words: number;
  pages: number;
  isNovel: boolean;
} {
  let words = 0;
  let pages = 0;
  let hasNovel = false;
  for (const ch of chapters) {
    if (ch.contentType === 'novel') {
      hasNovel = true;
      const w = ch.wordCount ?? 0;
      words += w;
      pages += estimateNovelPages(w);
    } else {
      pages += ch.pages.length > 0 ? ch.pages.length : (ch.estimatedPages ?? 0);
    }
  }
  return { words, pages, isNovel: hasNovel };
}

export interface AniListMetadata {
  title?: string;
  author?: string;
  description?: string;
  coverUrl?: string;
}

const METADATA_QUERY = `
query ($id: Int) {
  Media(id: $id, type: MANGA) {
    title {
      english
      romaji
      native
    }
    description(asHtml: false)
    coverImage {
      extraLarge
      large
    }
    staff(perPage: 4, sort: [RELEVANCE, ROLE]) {
      edges {
        role
        node {
          name {
            full
          }
        }
      }
    }
  }
}
`;

function cleanAniListDescription(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned || undefined;
}

export async function fetchAniListMetadata(id: number): Promise<AniListMetadata> {
  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query: METADATA_QUERY, variables: { id } }),
  });
  if (!res.ok) {
    throw new Error(`AniList responded with status ${res.status}`);
  }
  const json = (await res.json()) as {
    data?: {
      Media?: {
        title?: { english?: string | null; romaji?: string | null; native?: string | null };
        description?: string | null;
        coverImage?: { extraLarge?: string | null; large?: string | null };
        staff?: {
          edges?: { role?: string | null; node?: { name?: { full?: string | null } } }[];
        };
      };
    };
    errors?: { message?: string }[];
  };
  if (json.errors && json.errors.length > 0) {
    throw new Error(json.errors[0]?.message || 'AniList query error');
  }
  const media = json.data?.Media;
  if (!media) throw new Error('Series not found on AniList');
  const title =
    media.title?.english || media.title?.romaji || media.title?.native || undefined;
  const staffEdges = media.staff?.edges ?? [];
  const preferred =
    staffEdges.find((e) => (e.role ?? '').toLowerCase().includes('story')) ?? staffEdges[0];
  const author = preferred?.node?.name?.full || undefined;
  return {
    title,
    author,
    description: cleanAniListDescription(media.description),
    coverUrl: media.coverImage?.extraLarge || media.coverImage?.large || undefined,
  };
}

export type BrowseCategory = 'trending' | 'popular' | 'top_rated' | 'releasing';
export type BrowseFormatFilter = 'ALL' | 'MANGA' | 'MANHWA' | 'MANHUA' | 'NOVEL' | 'ONE_SHOT';
export type BrowseStatusFilter = 'ALL' | 'RELEASING' | 'FINISHED' | 'HIATUS' | 'NOT_YET_RELEASED' | 'CANCELLED';
export type BrowseCountryFilter = 'ALL' | 'JP' | 'KR' | 'CN' | 'TW';
export type BrowseSortOption =
  | 'AUTO'
  | 'TRENDING_DESC'
  | 'POPULARITY_DESC'
  | 'SCORE_DESC'
  | 'FAVOURITES_DESC'
  | 'START_DATE_DESC'
  | 'UPDATED_AT_DESC';

export const BROWSE_GENRES = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Ecchi',
  'Fantasy',
  'Horror',
  'Mahou Shoujo',
  'Mecha',
  'Music',
  'Mystery',
  'Psychological',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Sports',
  'Supernatural',
  'Thriller',
] as const;

export const FALLBACK_ANILIST_TAGS = [
  'Isekai',
  'Reincarnation',
  'Time Travel',
  'Magic',
  'Swordplay',
  'Martial Arts',
  'Male Protagonist',
  'Female Protagonist',
  'Anti-Hero',
  'Villainess',
  'School',
  'Demons',
  'Monsters',
  'Dungeons',
  'Survival',
  'Post-Apocalyptic',
  'Historical',
  'Super Power',
  'Harem',
  'Seinen',
  'Shounen',
  'Shoujo',
  'Josei',
  'Gore',
  'Tragedy',
  'Revenge',
  'Cultivation',
  'Video Games',
  'Cyberpunk',
  'Vampire',
] as const;

export interface AniListTag {
  name: string;
  category: string;
  description?: string;
}

export interface AniListBrowseItem {
  id: number;
  title: string;
  nativeTitle?: string;
  format: string;
  status: string;
  countryOfOrigin?: string;
  chapters: number | null;
  volumes: number | null;
  averageScore: number | null;
  popularity: number;
  trending: number;
  favourites: number;
  genres: string[];
  tags?: string[];
  description?: string;
  coverUrl?: string;
  bannerUrl?: string;
  author?: string;
  startYear?: number | null;
  siteUrl: string;
}

export interface AniListBrowsePage {
  items: AniListBrowseItem[];
  page: number;
  hasNextPage: boolean;
}

const BROWSE_QUERY = `
query (
  $page: Int,
  $perPage: Int,
  $search: String,
  $sort: [MediaSort],
  $format: MediaFormat,
  $countryOfOrigin: CountryCode,
  $status: MediaStatus,
  $genre_in: [String],
  $genre_not_in: [String],
  $tag_in: [String],
  $tag_not_in: [String],
  $averageScore_greater: Int,
  $chapters_greater: Int,
  $startDate_greater: FuzzyDateInt,
  $startDate_lesser: FuzzyDateInt
) {
  Page(page: $page, perPage: $perPage) {
    pageInfo {
      currentPage
      hasNextPage
    }
    media(
      type: MANGA,
      isAdult: false,
      search: $search,
      sort: $sort,
      format: $format,
      countryOfOrigin: $countryOfOrigin,
      status: $status,
      genre_in: $genre_in,
      genre_not_in: $genre_not_in,
      tag_in: $tag_in,
      tag_not_in: $tag_not_in,
      averageScore_greater: $averageScore_greater,
      chapters_greater: $chapters_greater,
      startDate_greater: $startDate_greater,
      startDate_lesser: $startDate_lesser
    ) {
      id
      format
      status
      countryOfOrigin
      chapters
      volumes
      averageScore
      popularity
      trending
      favourites
      genres
      tags {
        name
        rank
        isMediaSpoiler
      }
      description(asHtml: false)
      siteUrl
      startDate {
        year
      }
      title {
        english
        romaji
        native
      }
      coverImage {
        extraLarge
        large
        medium
      }
      bannerImage
      staff(perPage: 4, sort: [RELEVANCE, ROLE]) {
        edges {
          role
          node {
            name {
              full
            }
          }
        }
      }
    }
  }
}
`;

const TAGS_QUERY = `
query {
  MediaTagCollection {
    name
    category
    description
    isAdult
  }
}
`;

let cachedAniListTags: AniListTag[] | null = null;

export async function fetchAniListTags(): Promise<AniListTag[]> {
  if (cachedAniListTags) return cachedAniListTags;
  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query: TAGS_QUERY }),
    });
    if (!res.ok) throw new Error('Tag fetch failed');
    const json = (await res.json()) as {
      data?: {
        MediaTagCollection?: {
          name: string;
          category?: string;
          description?: string;
          isAdult?: boolean;
        }[];
      };
    };
    const raw = json.data?.MediaTagCollection ?? [];
    const clean = raw
      .filter((t) => !t.isAdult && Boolean(t.name))
      .map((t) => ({
        name: t.name,
        category: t.category || 'Other',
        description: t.description || undefined,
      }));
    if (clean.length > 0) {
      cachedAniListTags = clean;
      return clean;
    }
  } catch {
    // Fall back to curated offline list
  }
  return FALLBACK_ANILIST_TAGS.map((name) => ({ name, category: 'Popular' }));
}

interface RawBrowseMedia {
  id: number;
  format?: string;
  status?: string;
  countryOfOrigin?: string | null;
  chapters?: number | null;
  volumes?: number | null;
  averageScore?: number | null;
  popularity?: number | null;
  trending?: number | null;
  favourites?: number | null;
  genres?: string[] | null;
  tags?: { name?: string; rank?: number; isMediaSpoiler?: boolean }[] | null;
  description?: string | null;
  siteUrl?: string | null;
  startDate?: { year?: number | null } | null;
  title?: { english?: string | null; romaji?: string | null; native?: string | null };
  coverImage?: { extraLarge?: string | null; large?: string | null; medium?: string | null };
  bannerImage?: string | null;
  staff?: {
    edges?: { role?: string | null; node?: { name?: { full?: string | null } } }[];
  };
}

export interface BrowseSearchOptions {
  category: BrowseCategory;
  format: BrowseFormatFilter;
  status?: BrowseStatusFilter;
  country?: BrowseCountryFilter;
  includedGenres?: string[];
  excludedGenres?: string[];
  includedTags?: string[];
  excludedTags?: string[];
  minScore?: number | null;
  minChapters?: number | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  sortBy?: BrowseSortOption;
  search?: string;
  page?: number;
  perPage?: number;
}

export async function fetchAniListBrowse(
  options: BrowseSearchOptions
): Promise<AniListBrowsePage> {
  const {
    category,
    format,
    status = 'ALL',
    country = 'ALL',
    includedGenres = [],
    excludedGenres = [],
    includedTags = [],
    excludedTags = [],
    minScore = null,
    minChapters = null,
    yearFrom = null,
    yearTo = null,
    sortBy = 'AUTO',
    search,
    page = 1,
    perPage = 24,
  } = options;
  const trimmedSearch = (search ?? '').trim();

  let sort: string[];
  let effectiveStatus: string | undefined = status !== 'ALL' ? status : undefined;

  if (sortBy && sortBy !== 'AUTO') {
    sort = sortBy === 'POPULARITY_DESC' ? ['POPULARITY_DESC'] : [sortBy, 'POPULARITY_DESC'];
  } else if (trimmedSearch) {
    sort = ['SEARCH_MATCH', 'POPULARITY_DESC'];
  } else if (category === 'trending') {
    sort = ['TRENDING_DESC', 'POPULARITY_DESC'];
  } else if (category === 'popular') {
    sort = ['POPULARITY_DESC'];
  } else if (category === 'top_rated') {
    sort = ['SCORE_DESC', 'POPULARITY_DESC'];
  } else {
    sort = ['TRENDING_DESC', 'POPULARITY_DESC'];
    if (!effectiveStatus) effectiveStatus = 'RELEASING';
  }

  const variables: Record<string, unknown> = {
    page,
    perPage,
    sort,
  };
  if (trimmedSearch) variables.search = trimmedSearch;
  if (effectiveStatus) variables.status = effectiveStatus;
  if (includedGenres.length > 0) variables.genre_in = includedGenres;
  if (excludedGenres.length > 0) variables.genre_not_in = excludedGenres;
  if (includedTags.length > 0) variables.tag_in = includedTags;
  if (excludedTags.length > 0) variables.tag_not_in = excludedTags;
  if (minScore && minScore > 0) variables.averageScore_greater = minScore - 1;
  if (minChapters && minChapters > 0) variables.chapters_greater = minChapters - 1;
  if (yearFrom && yearFrom >= 1950) variables.startDate_greater = yearFrom * 10000;
  if (yearTo && yearTo >= 1950) variables.startDate_lesser = yearTo * 10000 + 1232;

  if (format === 'NOVEL') {
    variables.format = 'NOVEL';
  } else if (format === 'ONE_SHOT') {
    variables.format = 'ONE_SHOT';
  } else if (format === 'MANGA') {
    variables.format = 'MANGA';
    if (country === 'ALL') variables.countryOfOrigin = 'JP';
  } else if (format === 'MANHWA') {
    variables.format = 'MANGA';
    if (country === 'ALL') variables.countryOfOrigin = 'KR';
  } else if (format === 'MANHUA') {
    variables.format = 'MANGA';
    if (country === 'ALL') variables.countryOfOrigin = 'CN';
  }

  if (country !== 'ALL') {
    variables.countryOfOrigin = country;
  }

  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query: BROWSE_QUERY, variables }),
  });

  if (!res.ok) {
    throw new Error(`AniList returned HTTP ${res.status}. Please try again shortly.`);
  }

  const json = (await res.json()) as {
    data?: {
      Page?: {
        pageInfo?: { currentPage?: number; hasNextPage?: boolean };
        media?: RawBrowseMedia[];
      };
    };
    errors?: { message?: string }[];
  };

  if (json.errors?.length) {
    throw new Error(json.errors[0]?.message || 'AniList browse query failed.');
  }

  const mediaList = json.data?.Page?.media ?? [];
  const items: AniListBrowseItem[] = mediaList.map((m) => {
    const title = m.title?.english || m.title?.romaji || m.title?.native || `AniList #${m.id}`;
    const staffEdges = m.staff?.edges ?? [];
    const preferred =
      staffEdges.find((e) => (e.role ?? '').toLowerCase().includes('story')) ?? staffEdges[0];
    const cleanTags = (m.tags ?? [])
      .filter((t) => !t.isMediaSpoiler && Boolean(t.name))
      .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))
      .slice(0, 10)
      .map((t) => t.name as string);

    return {
      id: m.id,
      title,
      nativeTitle: m.title?.native || undefined,
      format: m.format || 'MANGA',
      status: m.status || 'UNKNOWN',
      countryOfOrigin: m.countryOfOrigin || undefined,
      chapters: typeof m.chapters === 'number' ? m.chapters : null,
      volumes: typeof m.volumes === 'number' ? m.volumes : null,
      averageScore: typeof m.averageScore === 'number' ? m.averageScore : null,
      popularity: m.popularity ?? 0,
      trending: m.trending ?? 0,
      favourites: m.favourites ?? 0,
      genres: m.genres ?? [],
      tags: cleanTags,
      description: cleanAniListDescription(m.description),
      coverUrl: m.coverImage?.extraLarge || m.coverImage?.large || m.coverImage?.medium || undefined,
      bannerUrl: m.bannerImage || undefined,
      author: preferred?.node?.name?.full || undefined,
      startYear: m.startDate?.year ?? null,
      siteUrl: m.siteUrl || `https://anilist.co/manga/${m.id}`,
    };
  });

  return {
    items,
    page: json.data?.Page?.pageInfo?.currentPage ?? page,
    hasNextPage: Boolean(json.data?.Page?.pageInfo?.hasNextPage),
  };
}

export function buildCrossSiteLinks(item: {
  title: string;
  format: string;
  siteUrl: string;
}): { label: string; url: string }[] {
  const q = encodeURIComponent(item.title);
  const links: { label: string; url: string }[] = [
    { label: 'AniList', url: item.siteUrl },
    { label: 'MyAnimeList', url: `https://myanimelist.net/manga.php?q=${q}` },
  ];
  if (item.format === 'NOVEL') {
    links.push({ label: 'NovelUpdates', url: `https://www.novelupdates.com/?s=${q}` });
  } else {
    links.push({ label: 'MangaDex', url: `https://mangadex.org/search?q=${q}` });
    links.push({
      label: 'MangaUpdates',
      url: `https://www.mangaupdates.com/site/search/result?search=${q}`,
    });
  }
  return links;
}

const RECOMMENDATIONS_QUERY = `
query ($id: Int) {
  Media(id: $id, type: MANGA) {
    recommendations(page: 1, perPage: 10, sort: [RATING_DESC, ID]) {
      nodes {
        rating
        mediaRecommendation {
          id
          type
          isAdult
          format
          status
          countryOfOrigin
          chapters
          volumes
          averageScore
          popularity
          trending
          favourites
          genres
          tags {
            name
            rank
            isMediaSpoiler
          }
          description(asHtml: false)
          siteUrl
          startDate {
            year
          }
          title {
            english
            romaji
            native
          }
          coverImage {
            extraLarge
            large
            medium
          }
          bannerImage
          staff(perPage: 4, sort: [RELEVANCE, ROLE]) {
            edges {
              role
              node {
                name {
                  full
                }
              }
            }
          }
        }
      }
    }
  }
}
`;

function mapBrowseMedia(m: RawBrowseMedia): AniListBrowseItem {
  const title = m.title?.english || m.title?.romaji || m.title?.native || `AniList #${m.id}`;
  const staffEdges = m.staff?.edges ?? [];
  const preferred =
    staffEdges.find((e) => (e.role ?? '').toLowerCase().includes('story')) ?? staffEdges[0];
  const cleanTags = (m.tags ?? [])
    .filter((t) => !t.isMediaSpoiler && Boolean(t.name))
    .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))
    .slice(0, 10)
    .map((t) => t.name as string);

  return {
    id: m.id,
    title,
    nativeTitle: m.title?.native || undefined,
    format: m.format || 'MANGA',
    status: m.status || 'UNKNOWN',
    countryOfOrigin: m.countryOfOrigin || undefined,
    chapters: typeof m.chapters === 'number' ? m.chapters : null,
    volumes: typeof m.volumes === 'number' ? m.volumes : null,
    averageScore: typeof m.averageScore === 'number' ? m.averageScore : null,
    popularity: m.popularity ?? 0,
    trending: m.trending ?? 0,
    favourites: m.favourites ?? 0,
    genres: m.genres ?? [],
    tags: cleanTags,
    description: cleanAniListDescription(m.description),
    coverUrl: m.coverImage?.extraLarge || m.coverImage?.large || m.coverImage?.medium || undefined,
    bannerUrl: m.bannerImage || undefined,
    author: preferred?.node?.name?.full || undefined,
    startYear: m.startDate?.year ?? null,
    siteUrl: m.siteUrl || `https://anilist.co/manga/${m.id}`,
  };
}

export async function fetchAniListRecommendations(id: number): Promise<AniListBrowseItem[]> {
  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query: RECOMMENDATIONS_QUERY, variables: { id } }),
  });
  if (!res.ok) {
    throw new Error(`AniList returned HTTP ${res.status}.`);
  }
  const json = (await res.json()) as {
    data?: {
      Media?: {
        recommendations?: {
          nodes?: {
            rating?: number | null;
            mediaRecommendation?: (RawBrowseMedia & { type?: string; isAdult?: boolean }) | null;
          }[];
        };
      };
    };
    errors?: { message?: string }[];
  };
  if (json.errors?.length) {
    throw new Error(json.errors[0]?.message || 'Could not load recommendations.');
  }

  const nodes = json.data?.Media?.recommendations?.nodes ?? [];
  const seen = new Set<number>();
  const results: AniListBrowseItem[] = [];
  for (const node of nodes) {
    const rec = node.mediaRecommendation;
    if (!rec || rec.isAdult || (rec.type && rec.type !== 'MANGA')) continue;
    if (seen.has(rec.id)) continue;
    seen.add(rec.id);
    results.push(mapBrowseMedia(rec));
  }
  return results;
}

export type AniListUserListStatus =
  | 'CURRENT'
  | 'PLANNING'
  | 'COMPLETED'
  | 'PAUSED'
  | 'DROPPED'
  | 'REPEATING';

export interface AniListUserListEntry {
  listStatus: AniListUserListStatus;
  progress: number;
  score: number; // 0..5
  notes: string;
  media: AniListBrowseItem;
}

const USER_LIST_QUERY = `
query ($userName: String) {
  MediaListCollection(userName: $userName, type: MANGA, sort: [UPDATED_TIME_DESC]) {
    user {
      name
    }
    lists {
      status
      entries {
        status
        progress
        score(format: POINT_5)
        notes
        media {
          id
          isAdult
          format
          status
          countryOfOrigin
          chapters
          volumes
          averageScore
          popularity
          trending
          favourites
          genres
          tags {
            name
            rank
            isMediaSpoiler
          }
          description(asHtml: false)
          siteUrl
          startDate {
            year
          }
          title {
            english
            romaji
            native
          }
          coverImage {
            extraLarge
            large
            medium
          }
          bannerImage
          staff(perPage: 4, sort: [RELEVANCE, ROLE]) {
            edges {
              role
              node {
                name {
                  full
                }
              }
            }
          }
        }
      }
    }
  }
}
`;

export async function fetchAniListUserList(userName: string): Promise<{
  resolvedUserName: string;
  entries: AniListUserListEntry[];
}> {
  const cleanName = userName.trim();
  if (!cleanName) throw new Error('Enter an AniList username.');

  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query: USER_LIST_QUERY, variables: { userName: cleanName } }),
  });

  if (res.status === 404) {
    throw new Error(`No public AniList user found named "${cleanName}".`);
  }
  if (!res.ok) {
    throw new Error(`AniList returned HTTP ${res.status}. Please try again shortly.`);
  }

  const json = (await res.json()) as {
    data?: {
      MediaListCollection?: {
        user?: { name?: string };
        lists?: {
          status?: AniListUserListStatus;
          entries?: {
            status?: AniListUserListStatus;
            progress?: number;
            score?: number;
            notes?: string | null;
            media?: (RawBrowseMedia & { isAdult?: boolean }) | null;
          }[];
        }[];
      } | null;
    };
    errors?: { message?: string }[];
  };

  if (json.errors?.length) {
    throw new Error(json.errors[0]?.message || 'Could not load that AniList profile.');
  }

  const collection = json.data?.MediaListCollection;
  if (!collection) {
    throw new Error(`No public AniList manga list found for "${cleanName}".`);
  }

  const byId = new Map<number, AniListUserListEntry>();
  for (const list of collection.lists ?? []) {
    for (const entry of list.entries ?? []) {
      const m = entry.media;
      if (!m || m.isAdult) continue;
      const listStatus = entry.status ?? list.status ?? 'PLANNING';
      const existing = byId.get(m.id);
      if (existing) continue;
      byId.set(m.id, {
        listStatus,
        progress: typeof entry.progress === 'number' ? entry.progress : 0,
        score: typeof entry.score === 'number' ? Math.round(entry.score) : 0,
        notes: (entry.notes ?? '').trim(),
        media: mapBrowseMedia(m),
      });
    }
  }

  return {
    resolvedUserName: collection.user?.name || cleanName,
    entries: Array.from(byId.values()),
  };
}

