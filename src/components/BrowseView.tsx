import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Check,
  Clock,
  ExternalLink,
  Flame,
  Heart,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { SeriesMeta } from '../types/reader';
import {
  AniListBrowseItem,
  AniListTag,
  BROWSE_GENRES,
  BrowseCategory,
  BrowseCountryFilter,
  BrowseFormatFilter,
  BrowseSortOption,
  BrowseStatusFilter,
  buildCrossSiteLinks,
  FALLBACK_ANILIST_TAGS,
  fetchAniListBrowse,
  fetchAniListRecommendations,
  fetchAniListTags,
  formatAniListFormat,
  formatAniListStatus,
} from '../utils/anilist';

interface BrowsePreset {
  id: string;
  name: string;
  category: BrowseCategory;
  format: BrowseFormatFilter;
  statusFilter: BrowseStatusFilter;
  countryFilter: BrowseCountryFilter;
  sortBy: BrowseSortOption;
  includedGenres: string[];
  excludedGenres: string[];
  includedTags: string[];
  excludedTags: string[];
  minScore: number | null;
  minChapters: number | null;
  yearFromInput: string;
  yearToInput: string;
}

const PRESETS_STORAGE_KEY = 'koma_browse_presets_v1';

function loadBrowsePresets(): BrowsePreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface BrowseViewProps {
  seriesMetaMap: Record<string, SeriesMeta>;
  onAddToLibrary: (item: AniListBrowseItem) => void;
  onOpenLibrarySeriesByExternalId: (externalId: number) => void;
  onOpenUserImport: () => void;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K`;
  return String(n);
}

const CATEGORIES: { id: BrowseCategory; label: string; icon: typeof Flame }[] = [
  { id: 'trending', label: 'Trending Now', icon: Flame },
  { id: 'popular', label: 'Most Popular', icon: Users },
  { id: 'top_rated', label: 'Top Rated', icon: Star },
  { id: 'releasing', label: 'Ongoing', icon: Clock },
];

const FORMATS: { id: BrowseFormatFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'MANGA', label: 'Manga' },
  { id: 'MANHWA', label: 'Manhwa' },
  { id: 'MANHUA', label: 'Manhua' },
  { id: 'NOVEL', label: 'Light Novels' },
  { id: 'ONE_SHOT', label: 'One-shot' },
];

const STATUS_OPTIONS: { id: BrowseStatusFilter; label: string }[] = [
  { id: 'ALL', label: 'Any Status' },
  { id: 'RELEASING', label: 'Ongoing' },
  { id: 'FINISHED', label: 'Completed' },
  { id: 'HIATUS', label: 'On Hiatus' },
  { id: 'NOT_YET_RELEASED', label: 'Upcoming' },
  { id: 'CANCELLED', label: 'Cancelled' },
];

const COUNTRY_OPTIONS: { id: BrowseCountryFilter; label: string }[] = [
  { id: 'ALL', label: 'All Regions' },
  { id: 'JP', label: 'Japan' },
  { id: 'KR', label: 'South Korea' },
  { id: 'CN', label: 'China' },
  { id: 'TW', label: 'Taiwan' },
];

const SORT_OPTIONS: { id: BrowseSortOption; label: string }[] = [
  { id: 'AUTO', label: 'Default (Match Tab)' },
  { id: 'TRENDING_DESC', label: 'Trending Now' },
  { id: 'POPULARITY_DESC', label: 'Most Readers' },
  { id: 'SCORE_DESC', label: 'Highest Score' },
  { id: 'FAVOURITES_DESC', label: 'Most Favorited' },
  { id: 'START_DATE_DESC', label: 'Newest Releases' },
  { id: 'UPDATED_AT_DESC', label: 'Recently Updated' },
];

const QUICK_POPULAR_TAGS = FALLBACK_ANILIST_TAGS.slice(0, 18);

export function BrowseView({
  seriesMetaMap,
  onAddToLibrary,
  onOpenLibrarySeriesByExternalId,
  onOpenUserImport,
}: BrowseViewProps) {
  const [category, setCategory] = useState<BrowseCategory>('trending');
  const [format, setFormat] = useState<BrowseFormatFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<BrowseStatusFilter>('ALL');
  const [countryFilter, setCountryFilter] = useState<BrowseCountryFilter>('ALL');
  const [sortBy, setSortBy] = useState<BrowseSortOption>('AUTO');
  const [includedGenres, setIncludedGenres] = useState<string[]>([]);
  const [excludedGenres, setExcludedGenres] = useState<string[]>([]);
  const [includedTags, setIncludedTags] = useState<string[]>([]);
  const [excludedTags, setExcludedTags] = useState<string[]>([]);
  const [minScore, setMinScore] = useState<number | null>(null);
  const [minChapters, setMinChapters] = useState<number | null>(null);
  const [yearFromInput, setYearFromInput] = useState('');
  const [yearToInput, setYearToInput] = useState('');

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [allTags, setAllTags] = useState<AniListTag[]>(() =>
    FALLBACK_ANILIST_TAGS.map((name) => ({ name, category: 'Popular' }))
  );
  const [tagSearchInput, setTagSearchInput] = useState('');

  const [presets, setPresets] = useState<BrowsePreset[]>(() => loadBrowsePresets());
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [items, setItems] = useState<AniListBrowseItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AniListBrowseItem | null>(null);
  const [recommendations, setRecommendations] = useState<AniListBrowseItem[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);

  const trackedIds = useMemo(() => {
    const set = new Set<number>();
    for (const meta of Object.values(seriesMetaMap)) {
      if (meta.tracker?.externalId) set.add(meta.tracker.externalId);
    }
    return set;
  }, [seriesMetaMap]);

  // Fetch full AniList tag catalog once when Advanced Search opens
  useEffect(() => {
    if (!showAdvanced) return;
    let active = true;
    void fetchAniListTags().then((tags) => {
      if (active && tags.length > 0) setAllTags(tags);
    });
    return () => {
      active = false;
    };
  }, [showAdvanced]);

  // Debounce title search typing
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const parsedYearFrom = useMemo(() => {
    const n = Number(yearFromInput);
    return Number.isInteger(n) && n >= 1950 && n <= 2035 ? n : null;
  }, [yearFromInput]);

  const parsedYearTo = useMemo(() => {
    const n = Number(yearToInput);
    return Number.isInteger(n) && n >= 1950 && n <= 2035 ? n : null;
  }, [yearToInput]);

  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (statusFilter !== 'ALL') count += 1;
    if (countryFilter !== 'ALL') count += 1;
    if (sortBy !== 'AUTO') count += 1;
    if (minScore) count += 1;
    if (minChapters) count += 1;
    if (parsedYearFrom || parsedYearTo) count += 1;
    count += includedGenres.length + excludedGenres.length;
    count += includedTags.length + excludedTags.length;
    return count;
  }, [
    statusFilter,
    countryFilter,
    sortBy,
    minScore,
    minChapters,
    parsedYearFrom,
    parsedYearTo,
    includedGenres.length,
    excludedGenres.length,
    includedTags.length,
    excludedTags.length,
  ]);

  const resetAllFilters = useCallback(() => {
    setFormat('ALL');
    setStatusFilter('ALL');
    setCountryFilter('ALL');
    setSortBy('AUTO');
    setIncludedGenres([]);
    setExcludedGenres([]);
    setIncludedTags([]);
    setExcludedTags([]);
    setMinScore(null);
    setMinChapters(null);
    setYearFromInput('');
    setYearToInput('');
    setSearchInput('');
    setDebouncedSearch('');
    setTagSearchInput('');
  }, []);

  const cycleGenre = useCallback((genreName: string) => {
    const isInc = includedGenres.includes(genreName);
    const isExc = excludedGenres.includes(genreName);
    if (!isInc && !isExc) {
      setIncludedGenres((prev) => [...prev, genreName]);
    } else if (isInc) {
      setIncludedGenres((prev) => prev.filter((g) => g !== genreName));
      setExcludedGenres((prev) => [...prev, genreName]);
    } else {
      setExcludedGenres((prev) => prev.filter((g) => g !== genreName));
    }
  }, [includedGenres, excludedGenres]);

  const cycleTag = useCallback((tagName: string) => {
    const isInc = includedTags.includes(tagName);
    const isExc = excludedTags.includes(tagName);
    if (!isInc && !isExc) {
      setIncludedTags((prev) => [...prev, tagName]);
    } else if (isInc) {
      setIncludedTags((prev) => prev.filter((t) => t !== tagName));
      setExcludedTags((prev) => [...prev, tagName]);
    } else {
      setExcludedTags((prev) => prev.filter((t) => t !== tagName));
    }
  }, [includedTags, excludedTags]);

  const setTagState = useCallback((tagName: string, mode: 'include' | 'exclude' | 'clear') => {
    setIncludedTags((prev) =>
      mode === 'include'
        ? prev.includes(tagName)
          ? prev
          : [...prev, tagName]
        : prev.filter((t) => t !== tagName)
    );
    setExcludedTags((prev) =>
      mode === 'exclude'
        ? prev.includes(tagName)
          ? prev
          : [...prev, tagName]
        : prev.filter((t) => t !== tagName)
    );
  }, []);

  const matchingTags = useMemo(() => {
    const q = tagSearchInput.trim().toLowerCase();
    if (!q) return [];
    return allTags
      .filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q)
      )
      .slice(0, 18);
  }, [allTags, tagSearchInput]);

  const loadPage = useCallback(
    async (targetPage: number, append: boolean) => {
      try {
        if (append) {
          setLoadingMore(true);
        } else {
          setLoading(true);
          setError(null);
        }
        const res = await fetchAniListBrowse({
          category,
          format,
          status: statusFilter,
          country: countryFilter,
          includedGenres,
          excludedGenres,
          includedTags,
          excludedTags,
          minScore,
          minChapters,
          yearFrom: parsedYearFrom,
          yearTo: parsedYearTo,
          sortBy,
          search: debouncedSearch,
          page: targetPage,
          perPage: 24,
        });
        setItems((prev) => {
          if (!append) return res.items;
          const existing = new Set(prev.map((i) => i.id));
          return [...prev, ...res.items.filter((i) => !existing.has(i.id))];
        });
        setPage(res.page);
        setHasNextPage(res.hasNextPage);
        setError(null);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load series from AniList right now.'
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      category,
      format,
      statusFilter,
      countryFilter,
      includedGenres,
      excludedGenres,
      includedTags,
      excludedTags,
      minScore,
      minChapters,
      parsedYearFrom,
      parsedYearTo,
      sortBy,
      debouncedSearch,
    ]
  );

  useEffect(() => {
    void loadPage(1, false);
  }, [loadPage]);

  useEffect(() => {
    try {
      localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
    } catch {
      // Ignore storage quota errors
    }
  }, [presets]);

  useEffect(() => {
    if (!selected) {
      setRecommendations([]);
      return;
    }
    let active = true;
    setLoadingRecs(true);
    setRecommendations([]);
    void fetchAniListRecommendations(selected.id)
      .then((recs) => {
        if (active) setRecommendations(recs);
      })
      .catch(() => {
        if (active) setRecommendations([]);
      })
      .finally(() => {
        if (active) setLoadingRecs(false);
      });
    return () => {
      active = false;
    };
  }, [selected]);

  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  const handleSavePreset = () => {
    const fallbackName = [
      statusFilter !== 'ALL' ? formatAniListStatus(statusFilter) : '',
      format !== 'ALL' ? format : '',
      includedGenres[0] ?? includedTags[0] ?? 'Custom Filter',
    ]
      .filter(Boolean)
      .join(' ');
    const name = presetNameDraft.trim() || fallbackName;
    const nextPreset: BrowsePreset = {
      id: `preset-${Date.now()}`,
      name,
      category,
      format,
      statusFilter,
      countryFilter,
      sortBy,
      includedGenres,
      excludedGenres,
      includedTags,
      excludedTags,
      minScore,
      minChapters,
      yearFromInput,
      yearToInput,
    };
    setPresets((prev) => [nextPreset, ...prev.filter((p) => p.name !== name)]);
    setSavingPreset(false);
    setPresetNameDraft('');
  };

  const handleApplyPreset = (preset: BrowsePreset) => {
    setCategory(preset.category);
    setFormat(preset.format);
    setStatusFilter(preset.statusFilter);
    setCountryFilter(preset.countryFilter);
    setSortBy(preset.sortBy);
    setIncludedGenres(preset.includedGenres);
    setExcludedGenres(preset.excludedGenres);
    setIncludedTags(preset.includedTags);
    setExcludedTags(preset.excludedTags);
    setMinScore(preset.minScore);
    setMinChapters(preset.minChapters);
    setYearFromInput(preset.yearFromInput);
    setYearToInput(preset.yearToInput);
  };

  const activeCategoryMeta = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  return (
    <main className="flex-1 overflow-y-auto koma-scroll">
      <div className="max-w-[1200px] mx-auto px-6 py-10 space-y-7">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
          <div className="space-y-1.5">
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Browse
            </h1>
            <p className="text-sm text-[#A1A1AA]">
              {debouncedSearch
                ? `Showing AniList results for “${debouncedSearch}”`
                : category === 'trending'
                  ? 'What readers are mainly reading right now on AniList.'
                  : category === 'popular'
                    ? 'All-time most popular manga, manhwa, and light novels.'
                    : category === 'top_rated'
                      ? 'Highest-rated series across the AniList community.'
                      : 'Trending ongoing series currently releasing new chapters.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenUserImport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import AniList User</span>
            </button>
            <a
              href="https://anilist.co/search/manga/trending"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors"
            >
              <span>AniList</span>
              <ExternalLink className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
            </a>
            <a
              href="https://mangadex.org/titles"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors"
            >
              <span>MangaDex</span>
              <ExternalLink className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
            </a>
            <a
              href="https://myanimelist.net/topmanga.php"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors"
            >
              <span>MyAnimeList</span>
              <ExternalLink className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
            </a>
            <a
              href="https://www.novelupdates.com/series-ranking/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.09] rounded-md transition-colors"
            >
              <span>NovelUpdates</span>
              <ExternalLink className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Controls Bar */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Categories */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#141417] border border-white/[0.08] rounded-md">
              {CATEGORIES.map(({ id, label, icon: Icon }) => {
                const active = category === id && !debouncedSearch && sortBy === 'AUTO';
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setCategory(id);
                      setSortBy('AUTO');
                      if (id === 'releasing') {
                        setStatusFilter('RELEASING');
                      } else if (statusFilter === 'RELEASING' && category === 'releasing') {
                        setStatusFilter('ALL');
                      }
                      if (debouncedSearch) {
                        setSearchInput('');
                        setDebouncedSearch('');
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#E11D48] text-white'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Search + Advanced Search toggle */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search
                  className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search title…"
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-md bg-[#141417] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                aria-expanded={showAdvanced}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                  showAdvanced || activeAdvancedCount > 0
                    ? 'bg-[#E11D48]/15 border-[#E11D48]/45 text-[#FDA4AF]'
                    : 'bg-[#141417] border-white/[0.1] text-[#D4D4D8] hover:text-white hover:border-white/[0.22]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Advanced Search</span>
                {activeAdvancedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[#E11D48] text-white font-mono text-[10px] leading-none tabular-nums">
                    {activeAdvancedCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Quick Format & Status Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {FORMATS.map((f) => {
                const active = format === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFormat(f.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white/[0.12] border-white/[0.25] text-white'
                        : 'bg-transparent border-white/[0.08] text-[#A1A1AA] hover:text-white hover:border-white/[0.2]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA]">
                <span>Status</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as BrowseStatusFilter)}
                  className="bg-[#141417] border border-white/[0.1] rounded-md px-2.5 py-1 text-xs text-[#F4F4F5] cursor-pointer focus:outline-none focus:border-[#E11D48]"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {(activeAdvancedCount > 0 || format !== 'ALL' || debouncedSearch) && (
                <>
                  {savingPreset ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSavePreset();
                      }}
                      className="inline-flex items-center gap-1"
                    >
                      <input
                        type="text"
                        value={presetNameDraft}
                        onChange={(e) => setPresetNameDraft(e.target.value)}
                        placeholder="Preset name…"
                        autoFocus
                        className="w-36 px-2 py-1 text-xs rounded bg-[#141417] border border-white/[0.14] text-white placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1 text-xs font-semibold rounded bg-[#E11D48] text-white cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSavingPreset(false);
                          setPresetNameDraft('');
                        }}
                        className="px-1.5 py-1 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSavingPreset(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#D4D4D8] hover:text-white bg-[#141417] border border-white/[0.09] rounded-md transition-colors cursor-pointer"
                    >
                      <Bookmark className="w-3 h-3 text-[#E11D48]" aria-hidden="true" />
                      <span>Save preset</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Saved Filter Presets */}
          {presets.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1 text-[#71717A] mr-1">
                <Bookmark className="w-3 h-3" aria-hidden="true" />
                <span>Saved presets:</span>
              </span>
              {presets.map((preset) => (
                <div
                  key={preset.id}
                  className="inline-flex items-center rounded-md bg-[#141417] border border-white/[0.09] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className="px-2.5 py-1 text-[#F4F4F5] hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    {preset.name}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPresets((prev) => prev.filter((p) => p.id !== preset.id))
                    }
                    aria-label={`Delete preset ${preset.name}`}
                    className="px-1.5 py-1 text-[#71717A] hover:text-[#FDA4AF] border-l border-white/[0.08] cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Collapsible Advanced Search Drawer */}
          {showAdvanced && (
            <section
              aria-label="Advanced search filters"
              className="rounded-lg border border-white/[0.1] bg-[#121216] p-5 space-y-5"
            >
              {/* Row 1: Dropdowns & Numeric Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <label className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                    Release Status
                  </span>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as BrowseStatusFilter)}
                    className="w-full bg-[#0C0C0E] border border-white/[0.1] rounded-md px-3 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#E11D48]"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                    Origin Region
                  </span>
                  <select
                    value={countryFilter}
                    onChange={(e) => setCountryFilter(e.target.value as BrowseCountryFilter)}
                    className="w-full bg-[#0C0C0E] border border-white/[0.1] rounded-md px-3 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#E11D48]"
                  >
                    {COUNTRY_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                    Sort Results
                  </span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as BrowseSortOption)}
                    className="w-full bg-[#0C0C0E] border border-white/[0.1] rounded-md px-3 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#E11D48]"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                    Min Score
                  </span>
                  <select
                    value={minScore ?? ''}
                    onChange={(e) =>
                      setMinScore(e.target.value ? Number(e.target.value) : null)
                    }
                    className="w-full bg-[#0C0C0E] border border-white/[0.1] rounded-md px-3 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#E11D48]"
                  >
                    <option value="">Any score</option>
                    <option value="60">60%+</option>
                    <option value="70">70%+</option>
                    <option value="75">75%+</option>
                    <option value="80">80%+</option>
                    <option value="85">85%+</option>
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                    Min Chapters
                  </span>
                  <select
                    value={minChapters ?? ''}
                    onChange={(e) =>
                      setMinChapters(e.target.value ? Number(e.target.value) : null)
                    }
                    className="w-full bg-[#0C0C0E] border border-white/[0.1] rounded-md px-3 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#E11D48]"
                  >
                    <option value="">Any length</option>
                    <option value="10">10+ chapters</option>
                    <option value="25">25+ chapters</option>
                    <option value="50">50+ chapters</option>
                    <option value="100">100+ chapters</option>
                    <option value="200">200+ chapters</option>
                  </select>
                </label>
              </div>

              {/* Row 2: Release Year Range */}
              <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.07] pt-4">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                  Start Year
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1950}
                    max={2030}
                    value={yearFromInput}
                    onChange={(e) => setYearFromInput(e.target.value)}
                    placeholder="From (e.g. 2018)"
                    className="w-32 px-2.5 py-1.5 text-xs rounded-md bg-[#0C0C0E] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] font-mono tabular-nums focus:outline-none focus:border-[#E11D48]"
                  />
                  <span className="text-xs text-[#71717A]">to</span>
                  <input
                    type="number"
                    min={1950}
                    max={2030}
                    value={yearToInput}
                    onChange={(e) => setYearToInput(e.target.value)}
                    placeholder="To (e.g. 2026)"
                    className="w-32 px-2.5 py-1.5 text-xs rounded-md bg-[#0C0C0E] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] font-mono tabular-nums focus:outline-none focus:border-[#E11D48]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: '2024+', from: '2024', to: '' },
                    { label: '2020s', from: '2020', to: '2029' },
                    { label: '2010s', from: '2010', to: '2019' },
                    { label: 'Classic (<2010)', from: '', to: '2009' },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setYearFromInput(preset.from);
                        setYearToInput(preset.to);
                      }}
                      className="px-2 py-1 text-[11px] rounded bg-[#18181D] border border-white/[0.08] text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 3: Multi-select Genres (Include / Exclude) */}
              <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                    Genres
                  </span>
                  <span className="text-[11px] text-[#71717A]">
                    Click once to <span className="text-[#FDA4AF]">+ include</span>, twice to{' '}
                    <span className="text-amber-300">− exclude</span>, third time to clear
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BROWSE_GENRES.map((g) => {
                    const isInc = includedGenres.includes(g);
                    const isExc = excludedGenres.includes(g);
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => cycleGenre(g)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                          isInc
                            ? 'bg-[#E11D48]/20 border-[#E11D48]/55 text-[#FDA4AF]'
                            : isExc
                              ? 'bg-amber-500/15 border-amber-500/45 text-amber-200 line-through'
                              : 'bg-[#0C0C0E] border-white/[0.08] text-[#A1A1AA] hover:text-white hover:border-white/[0.2]'
                        }`}
                      >
                        {isInc ? `+ ${g}` : isExc ? `− ${g}` : g}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Row 4: Searchable AniList Tags (Include / Exclude) */}
              <div className="space-y-3 border-t border-white/[0.07] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                      Tags ({allTags.length} available)
                    </span>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search
                      className="w-3 h-3 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={tagSearchInput}
                      onChange={(e) => setTagSearchInput(e.target.value)}
                      placeholder="Find tags (e.g. Isekai, Villainess)…"
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-[#0C0C0E] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                    />
                  </div>
                </div>

                {/* Live Tag Search Matches */}
                {matchingTags.length > 0 && (
                  <div className="rounded-md bg-[#0C0C0E] border border-white/[0.08] p-2.5 space-y-1.5">
                    <p className="text-[10px] uppercase tracking-wider text-[#71717A]">
                      Matching Tags
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {matchingTags.map((t) => {
                        const isInc = includedTags.includes(t.name);
                        const isExc = excludedTags.includes(t.name);
                        return (
                          <div
                            key={t.name}
                            title={t.description || t.category}
                            className="inline-flex items-center rounded border border-white/[0.1] bg-[#16161B] overflow-hidden text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setTagState(t.name, isInc ? 'clear' : 'include')
                              }
                              className={`px-2 py-1 transition-colors cursor-pointer ${
                                isInc
                                  ? 'bg-[#E11D48] text-white font-semibold'
                                  : 'text-[#D4D4D8] hover:text-white hover:bg-white/[0.06]'
                              }`}
                            >
                              + {t.name}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setTagState(t.name, isExc ? 'clear' : 'exclude')
                              }
                              title={`Exclude ${t.name}`}
                              aria-label={`Exclude ${t.name}`}
                              className={`px-1.5 py-1 border-l border-white/[0.08] transition-colors cursor-pointer ${
                                isExc
                                  ? 'bg-amber-500 text-black font-semibold'
                                  : 'text-[#71717A] hover:text-amber-200 hover:bg-white/[0.06]'
                              }`}
                            >
                              −
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Popular Tags Grid */}
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_POPULAR_TAGS.map((tag) => {
                    const isInc = includedTags.includes(tag);
                    const isExc = excludedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => cycleTag(tag)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                          isInc
                            ? 'bg-[#E11D48]/20 border-[#E11D48]/55 text-[#FDA4AF]'
                            : isExc
                              ? 'bg-amber-500/15 border-amber-500/45 text-amber-200 line-through'
                              : 'bg-[#0C0C0E] border-white/[0.08] text-[#A1A1AA] hover:text-white hover:border-white/[0.2]'
                        }`}
                      >
                        {isInc ? `+ ${tag}` : isExc ? `− ${tag}` : tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* Active Filters Chips Summary (visible even when drawer is closed) */}
          {(includedGenres.length > 0 ||
            excludedGenres.length > 0 ||
            includedTags.length > 0 ||
            excludedTags.length > 0 ||
            statusFilter !== 'ALL' ||
            countryFilter !== 'ALL' ||
            minScore ||
            minChapters ||
            parsedYearFrom ||
            parsedYearTo) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[#71717A] mr-1">Active:</span>
              {statusFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('ALL')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18181D] border border-white/[0.12] text-[#F4F4F5] cursor-pointer hover:border-[#E11D48]"
                >
                  <span>Status: {formatAniListStatus(statusFilter)}</span>
                  <X className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
                </button>
              )}
              {countryFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setCountryFilter('ALL')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18181D] border border-white/[0.12] text-[#F4F4F5] cursor-pointer hover:border-[#E11D48]"
                >
                  <span>
                    {COUNTRY_OPTIONS.find((c) => c.id === countryFilter)?.label ?? countryFilter}
                  </span>
                  <X className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
                </button>
              )}
              {minScore && (
                <button
                  type="button"
                  onClick={() => setMinScore(null)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18181D] border border-white/[0.12] text-[#F4F4F5] cursor-pointer hover:border-[#E11D48]"
                >
                  <span>Score ≥ {minScore}%</span>
                  <X className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
                </button>
              )}
              {minChapters && (
                <button
                  type="button"
                  onClick={() => setMinChapters(null)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18181D] border border-white/[0.12] text-[#F4F4F5] cursor-pointer hover:border-[#E11D48]"
                >
                  <span>{minChapters}+ chapters</span>
                  <X className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
                </button>
              )}
              {(parsedYearFrom || parsedYearTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setYearFromInput('');
                    setYearToInput('');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18181D] border border-white/[0.12] text-[#F4F4F5] cursor-pointer hover:border-[#E11D48]"
                >
                  <span>
                    Year: {parsedYearFrom ?? '…'}–{parsedYearTo ?? 'Present'}
                  </span>
                  <X className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
                </button>
              )}
              {includedGenres.map((g) => (
                <button
                  key={`inc-g-${g}`}
                  type="button"
                  onClick={() => setIncludedGenres((prev) => prev.filter((x) => x !== g))}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E11D48]/15 border border-[#E11D48]/40 text-[#FDA4AF] cursor-pointer"
                >
                  <span>+ {g}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
              {excludedGenres.map((g) => (
                <button
                  key={`exc-g-${g}`}
                  type="button"
                  onClick={() => setExcludedGenres((prev) => prev.filter((x) => x !== g))}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200 cursor-pointer"
                >
                  <span>− {g}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
              {includedTags.map((t) => (
                <button
                  key={`inc-t-${t}`}
                  type="button"
                  onClick={() => setTagState(t, 'clear')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E11D48]/15 border border-[#E11D48]/40 text-[#FDA4AF] cursor-pointer"
                >
                  <span>#{t}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
              {excludedTags.map((t) => (
                <button
                  key={`exc-t-${t}`}
                  type="button"
                  onClick={() => setTagState(t, 'clear')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200 cursor-pointer"
                >
                  <span>− #{t}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Error state */}
        {error && (
          <div className="rounded-lg border border-[#E11D48]/35 bg-[#E11D48]/[0.07] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[#FDA4AF]">{error}</p>
            <button
              type="button"
              onClick={() => void loadPage(1, false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Grid */}
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-5">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div key={idx} className="space-y-2.5 animate-pulse">
                <div className="aspect-[3/4] rounded-md bg-[#18181B] border border-white/[0.06]" />
                <div className="h-3.5 w-4/5 rounded bg-[#18181B]" />
                <div className="h-2.5 w-1/2 rounded bg-[#18181B]" />
              </div>
            ))}
          </div>
        ) : items.length === 0 && !error ? (
          <div className="py-20 text-center space-y-3 border border-white/[0.08] rounded-lg bg-[#111114]">
            <p className="font-display text-lg font-semibold text-white">No matching series found</p>
            <p className="text-xs text-[#A1A1AA]">
              Try removing a tag, lowering the minimum score, or clearing filters.
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset all filters</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-5">
            {items.map((item, idx) => {
              const isTracked = trackedIds.has(item.id);
              const formatBadge =
                item.countryOfOrigin === 'KR' && item.format === 'MANGA'
                  ? 'Manhwa'
                  : item.countryOfOrigin === 'CN' && item.format === 'MANGA'
                    ? 'Manhua'
                    : formatAniListFormat(item.format);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelected(item)}
                  className="group flex flex-col text-left gap-2.5 cursor-pointer"
                >
                  <div className="relative w-full aspect-[3/4] rounded-md overflow-hidden bg-[#141417] border border-white/[0.08] group-hover:border-white/[0.24] transition-all">
                    {item.coverUrl ? (
                      <img
                        src={item.coverUrl}
                        alt={`${item.title} cover`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-3 text-center text-xs text-[#71717A]">
                        {item.title}
                      </div>
                    )}

                    {/* Top badges */}
                    <div className="absolute top-2 inset-x-2 flex items-start justify-between gap-1 pointer-events-none">
                      {!debouncedSearch && idx < 12 ? (
                        <span className="px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-sm text-[10px] font-mono font-semibold tabular-nums text-white border border-white/[0.12]">
                          #{idx + 1}
                        </span>
                      ) : (
                        <span />
                      )}
                      {item.averageScore !== null && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-sm text-[10px] font-mono font-semibold tabular-nums text-amber-300 border border-white/[0.12]">
                          <Star className="w-2.5 h-2.5 fill-amber-300" aria-hidden="true" />
                          {item.averageScore}%
                        </span>
                      )}
                    </div>

                    {/* Tracked indicator */}
                    {isTracked && (
                      <div className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E11D48] text-[10px] font-semibold text-white shadow">
                        <Check className="w-2.5 h-2.5" aria-hidden="true" />
                        <span>In Library</span>
                      </div>
                    )}

                    {/* Subtle hover info */}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-2.5 pt-8 opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between text-[10px] font-mono tabular-nums text-[#E4E4E7] pointer-events-none">
                      <span>{formatCompactCount(item.popularity)} readers</span>
                      {item.chapters && <span>{item.chapters} ch</span>}
                    </div>
                  </div>

                  <div className="space-y-0.5 min-w-0">
                    <h3 className="text-xs font-semibold text-[#F4F4F5] group-hover:text-white line-clamp-2 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-[11px] text-[#71717A] truncate">
                      {formatBadge}
                      {item.startYear ? ` · ${item.startYear}` : ''}
                      {` · ${formatAniListStatus(item.status)}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {!loading && hasNextPage && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadPage(page + 1, true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md text-xs font-semibold text-[#F4F4F5] bg-[#141417] hover:bg-[#1E1E22] border border-white/[0.12] transition-colors cursor-pointer disabled:opacity-50"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>{loadingMore ? 'Loading more…' : `Load more ${activeCategoryMeta.label.toLowerCase()}`}</span>
            </button>
          </div>
        )}
      </div>

      {/* Series Detail Modal */}
      {selected && (() => {
        const isTracked = trackedIds.has(selected.id);
        const crossLinks = buildCrossSiteLinks(selected);
        const formatLabel =
          selected.countryOfOrigin === 'KR' && selected.format === 'MANGA'
            ? 'Manhwa'
            : selected.countryOfOrigin === 'CN' && selected.format === 'MANGA'
              ? 'Manhua'
              : formatAniListFormat(selected.format);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selected.title}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSelected(null);
            }}
          >
            <div className="w-full max-w-3xl max-h-[88vh] bg-[#141417] border border-white/[0.12] rounded-lg shadow-2xl overflow-hidden flex flex-col">
              {/* Banner */}
              <div className="relative h-32 sm:h-40 bg-[#0C0C0E] shrink-0 overflow-hidden">
                {selected.bannerUrl ? (
                  <img
                    src={selected.bannerUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-55"
                  />
                ) : (
                  selected.coverUrl && (
                    <img
                      src={selected.coverUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover opacity-25 blur-md scale-110"
                    />
                  )
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#141417] via-[#141417]/40 to-transparent" />
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Close details"
                  className="absolute top-3 right-3 p-1.5 rounded-md bg-black/60 text-white/80 hover:text-white hover:bg-black/80 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto koma-scroll px-6 pb-6 -mt-14 relative space-y-5">
                <div className="flex flex-col sm:flex-row gap-5 items-start">
                  <div className="w-28 sm:w-32 aspect-[3/4] rounded-md overflow-hidden bg-[#18181B] border-2 border-[#141417] shadow-xl shrink-0">
                    {selected.coverUrl && (
                      <img
                        src={selected.coverUrl}
                        alt={`${selected.title} cover`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 sm:pt-14 space-y-2">
                    <h2 className="font-display text-2xl font-bold text-white leading-tight">
                      {selected.title}
                    </h2>
                    {selected.nativeTitle && (
                      <p className="text-xs text-[#71717A]">{selected.nativeTitle}</p>
                    )}
                    <p className="text-xs text-[#A1A1AA]">
                      {selected.author ? `${selected.author} · ` : ''}
                      {formatLabel}
                      {selected.startYear ? ` · ${selected.startYear}` : ''} ·{' '}
                      {formatAniListStatus(selected.status)}
                    </p>

                    {/* Stat strip */}
                    <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-mono tabular-nums text-[#D4D4D8]">
                      {selected.averageScore !== null && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Star className="w-3.5 h-3.5 fill-amber-300" aria-hidden="true" />
                          {selected.averageScore}%
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-[#71717A]" aria-hidden="true" />
                        {formatCompactCount(selected.popularity)} readers
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Heart className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                        {formatCompactCount(selected.favourites)}
                      </span>
                      {selected.chapters && <span>{selected.chapters} chapters</span>}
                      {selected.volumes && <span>{selected.volumes} volumes</span>}
                    </div>
                  </div>
                </div>

                {/* Primary action + cross-site links */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {isTracked ? (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenLibrarySeriesByExternalId(selected.id);
                        setSelected(null);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-white/[0.12] hover:bg-white/[0.2] text-white transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                      <span>Open in Library</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onAddToLibrary(selected)}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Track in Library</span>
                    </button>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    {crossLinks.map((link) => (
                      <a
                        key={link.label}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] rounded-md transition-colors"
                      >
                        <span>{link.label}</span>
                        <ExternalLink className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </div>

                {/* Genres & Tags (clickable to filter) */}
                {(selected.genres.length > 0 || (selected.tags && selected.tags.length > 0)) && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {selected.genres.map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => {
                            if (!includedGenres.includes(g)) {
                              setIncludedGenres((prev) => [...prev, g]);
                            }
                            setShowAdvanced(true);
                            setSelected(null);
                          }}
                          title={`Filter Browse by ${g}`}
                          className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#0C0C0E] border border-white/[0.1] text-[#F4F4F5] hover:border-[#E11D48] transition-colors cursor-pointer"
                        >
                          {g}
                        </button>
                      ))}
                      {(selected.tags ?? []).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setTagState(t, 'include');
                            setShowAdvanced(true);
                            setSelected(null);
                          }}
                          title={`Filter Browse by #${t}`}
                          className="px-2 py-1 text-[11px] rounded-md bg-[#18181D] border border-white/[0.07] text-[#A1A1AA] hover:text-white hover:border-[#E11D48] transition-colors cursor-pointer"
                        >
                          #{t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Description */}
                {selected.description && (
                  <div className="space-y-1.5 border-t border-white/[0.08] pt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                      Synopsis
                    </h3>
                    <p className="text-sm text-[#D4D4D8] leading-relaxed whitespace-pre-line">
                      {selected.description}
                    </p>
                  </div>
                )}

                {/* Similar & Recommended */}
                <div className="space-y-3 border-t border-white/[0.08] pt-4">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                      Similar &amp; Recommended
                    </h3>
                  </div>

                  {loadingRecs ? (
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <div key={i} className="space-y-1.5 animate-pulse">
                          <div className="aspect-[3/4] rounded bg-[#18181B]" />
                          <div className="h-3 w-4/5 rounded bg-[#18181B]" />
                        </div>
                      ))}
                    </div>
                  ) : recommendations.length === 0 ? (
                    <p className="text-xs text-[#71717A]">
                      No community recommendations listed on AniList yet.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      {recommendations.slice(0, 10).map((rec) => (
                        <button
                          key={rec.id}
                          type="button"
                          onClick={() => setSelected(rec)}
                          className="group text-left space-y-1.5 cursor-pointer"
                        >
                          <div className="relative aspect-[3/4] rounded overflow-hidden bg-[#18181B] border border-white/[0.08] group-hover:border-[#E11D48]/60 transition-colors">
                            {rec.coverUrl && (
                              <img
                                src={rec.coverUrl}
                                alt={`${rec.title} cover`}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-200"
                              />
                            )}
                            {rec.averageScore !== null && (
                              <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono tabular-nums text-amber-300">
                                {rec.averageScore}%
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-medium text-[#D4D4D8] group-hover:text-white line-clamp-2 leading-snug">
                            {rec.title}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-[#71717A] border-t border-white/[0.08] pt-3">
                  Tip: tracking a series adds it to your Library as Plan to Read with live AniList
                  update tracking — drop your .cbz, .cbr, .pdf, or .epub chapter files straight onto
                  its cover anytime.
                </p>
              </div>
            </div>
          </div>
        );
      })()}
    </main>
  );
}
