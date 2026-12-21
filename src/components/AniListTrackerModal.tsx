import { useState } from 'react';
import {
  Check,
  ExternalLink,
  ImageDown,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Unlink,
  X,
} from 'lucide-react';
import { Series } from '../types/reader';
import {
  AniListSearchResult,
  SeriesTrackerInfo,
  fetchAniListMetadata,
  formatAniListFormat,
  formatAniListStatus,
  searchAniList,
} from '../utils/anilist';

interface AniListTrackerModalProps {
  series: Series;
  tracker?: SeriesTrackerInfo;
  onLinkTracker: (seriesId: string, entry: AniListSearchResult) => void;
  onUnlinkTracker: (seriesId: string) => void;
  onApplyCover?: (seriesId: string, coverUrl: string) => void;
  onCheckSingleUpdate: (seriesId: string) => Promise<void>;
  onMarkUpdateSeen: (seriesId: string) => void;
  onClose: () => void;
}

export function AniListTrackerModal({
  series,
  tracker,
  onLinkTracker,
  onUnlinkTracker,
  onApplyCover,
  onCheckSingleUpdate,
  onMarkUpdateSeen,
  onClose,
}: AniListTrackerModalProps) {
  const [query, setQuery] = useState(series.title);
  const [results, setResults] = useState<AniListSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [checking, setChecking] = useState(false);
  const [pullingCover, setPullingCover] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setError(null);
    setSearching(true);
    setHasSearched(true);
    try {
      const items = await searchAniList(q, series.mediaType);
      setResults(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach AniList.');
    } finally {
      setSearching(false);
    }
  };

  const handleCheck = async () => {
    setError(null);
    setChecking(true);
    try {
      await onCheckSingleUpdate(series.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update check failed.');
    } finally {
      setChecking(false);
    }
  };

  const handleUseLinkedCover = async () => {
    if (!tracker || !onApplyCover) return;
    setError(null);
    setPullingCover(true);
    try {
      const info = await fetchAniListMetadata(tracker.externalId);
      if (info.coverUrl) {
        onApplyCover(series.id, info.coverUrl);
      } else {
        setError('No cover image found on AniList for this series.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch cover from AniList.');
    } finally {
      setPullingCover(false);
    }
  };

  const encodedTitle = encodeURIComponent(series.title);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Track ${series.title} on AniList`}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#141417] border border-white/[0.12] rounded-lg overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-white truncate">
              Series Updates &amp; Tracker
            </h2>
            <p className="text-xs text-[#71717A] truncate">
              Link “{series.title}” to AniList to detect new chapters &amp; volumes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tracker modal"
            className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto koma-scroll">
          {/* Currently Linked Entry */}
          {tracker && (
            <div className="p-4 rounded-lg bg-[#1C1C21] border border-white/[0.1] space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#E11D48]">
                      <Link2 className="w-3 h-3" aria-hidden="true" />
                      AniList
                    </span>
                    <span className="text-[11px] text-[#A1A1AA]">
                      {formatAniListFormat(tracker.format)} · {formatAniListStatus(tracker.status)}
                    </span>
                    {tracker.hasUpdate && (
                      <span className="px-1.5 py-0.5 rounded bg-[#E11D48] text-[10px] font-semibold text-white">
                        Update available
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-white truncate">{tracker.title}</p>
                  <p className="text-xs font-mono text-[#A1A1AA] tabular-nums">
                    Latest: {tracker.latestChapters ?? '?'} ch · {tracker.latestVolumes ?? '?'} vol
                    {` · Checked ${new Date(tracker.lastCheckedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`}
                  </p>
                </div>

                <a
                  href={tracker.siteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] shrink-0"
                  title="Open on AniList"
                >
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={checking}
                  onClick={handleCheck}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#27272A] hover:bg-[#3F3F46] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{checking ? 'Checking…' : 'Check now'}</span>
                </button>

                {onApplyCover && (
                  <button
                    type="button"
                    disabled={pullingCover}
                    onClick={() => void handleUseLinkedCover()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FDA4AF] bg-[#E11D48]/15 hover:bg-[#E11D48]/25 border border-[#E11D48]/35 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {pullingCover ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Use cover</span>
                  </button>
                )}

                {tracker.hasUpdate && (
                  <button
                    type="button"
                    onClick={() => onMarkUpdateSeen(series.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Acknowledge update</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onUnlinkTracker(series.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white transition-colors cursor-pointer ml-auto"
                >
                  <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Unlink</span>
                </button>
              </div>
            </div>
          )}

          {/* Live AniList Search Form */}
          <form onSubmit={handleSearch} className="space-y-3">
            <label className="block text-xs font-medium text-[#A1A1AA]">
              Search AniList catalog (manga &amp; light novels)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Enter series title..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer disabled:opacity-50"
              >
                {searching && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Search</span>
              </button>
            </div>
          </form>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-md px-3 py-2">
              {error}
            </p>
          )}

          {/* Search Results */}
          {results.length > 0 && (
            <div className="divide-y divide-white/[0.07] border border-white/[0.08] rounded-md overflow-hidden">
              {results.map((item) => {
                const isCurrent = tracker?.externalId === item.id;
                return (
                  <div
                    key={item.id}
                    className="p-3 bg-[#18181B]/70 hover:bg-[#1E1E22] flex items-center gap-3 transition-colors"
                  >
                    {item.coverUrl ? (
                      <img
                        src={item.coverUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-10 h-14 object-cover rounded shrink-0 bg-[#0C0C0E]"
                      />
                    ) : (
                      <div className="w-10 h-14 rounded shrink-0 bg-[#0C0C0E]" />
                    )}
                    <div className="flex-1 min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-[#A1A1AA]">
                        {formatAniListFormat(item.format)} · {formatAniListStatus(item.status)}
                      </p>
                      <p className="text-[11px] font-mono text-[#71717A] tabular-nums">
                        {item.chapters ?? '?'} ch · {item.volumes ?? '?'} vol
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onApplyCover && (item.largeCoverUrl || item.coverUrl) && (
                        <button
                          type="button"
                          onClick={() =>
                            onApplyCover(series.id, (item.largeCoverUrl || item.coverUrl)!)
                          }
                          title={`Use cover from ${item.title}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-white/[0.12] bg-[#222227] hover:bg-[#2E2E35] text-[#E4E4E7] transition-colors cursor-pointer"
                        >
                          <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Cover</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onLinkTracker(series.id, item)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-white/[0.12] text-white'
                            : 'bg-[#E11D48] hover:bg-[#BE123C] text-white'
                        }`}
                      >
                        {isCurrent ? 'Linked' : 'Link'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {hasSearched && !searching && !error && results.length === 0 && (
            <p className="text-xs text-[#71717A] text-center py-4">
              No AniList entries matched “{query}”. Try a shorter title or Japanese romaji name.
            </p>
          )}

          {/* Quick Cross-Site Reference Links */}
          <div className="pt-3 border-t border-white/[0.08] space-y-2">
            <p className="text-[11px] font-medium text-[#71717A]">
              Quick lookup on other sites
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`https://anilist.co/search/manga?search=${encodedTitle}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.08] rounded-md"
              >
                AniList <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={`https://myanimelist.net/manga.php?q=${encodedTitle}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.08] rounded-md"
              >
                MyAnimeList <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={`https://mangadex.org/titles?q=${encodedTitle}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.08] rounded-md"
              >
                MangaDex <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={`https://www.mangaupdates.com/search.html?search=${encodedTitle}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.08] rounded-md"
              >
                MangaUpdates <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
