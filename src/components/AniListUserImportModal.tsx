import { useEffect, useMemo, useState } from 'react';
import { Check, Download, Loader2, Search, UserPlus, X } from 'lucide-react';
import { SeriesMeta } from '../types/reader';
import {
  AniListUserListEntry,
  AniListUserListStatus,
  fetchAniListUserList,
  formatAniListFormat,
} from '../utils/anilist';

interface AniListUserImportModalProps {
  seriesMetaMap: Record<string, SeriesMeta>;
  onImportEntries: (entries: AniListUserListEntry[]) => number;
  onClose: () => void;
}

const STATUS_LABELS: { id: AniListUserListStatus; label: string }[] = [
  { id: 'CURRENT', label: 'Reading' },
  { id: 'REPEATING', label: 'Re-reading' },
  { id: 'PLANNING', label: 'Plan to Read' },
  { id: 'PAUSED', label: 'Paused' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'DROPPED', label: 'Dropped' },
];

export function AniListUserImportModal({
  seriesMetaMap,
  onImportEntries,
  onClose,
}: AniListUserImportModalProps) {
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [entries, setEntries] = useState<AniListUserListEntry[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<Set<AniListUserListStatus>>(
    () => new Set(['CURRENT', 'REPEATING', 'PLANNING'])
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const existingExternalIds = useMemo(() => {
    const set = new Set<number>();
    for (const meta of Object.values(seriesMetaMap)) {
      if (meta.tracker?.externalId) set.add(meta.tracker.externalId);
    }
    return set;
  }, [seriesMetaMap]);

  const statusCounts = useMemo(() => {
    const map = new Map<AniListUserListStatus, number>();
    for (const e of entries) {
      map.set(e.listStatus, (map.get(e.listStatus) ?? 0) + 1);
    }
    return map;
  }, [entries]);

  const filteredEntries = useMemo(
    () => entries.filter((e) => selectedStatuses.has(e.listStatus)),
    [entries, selectedStatuses]
  );

  const newEntries = useMemo(
    () => filteredEntries.filter((e) => !existingExternalIds.has(e.media.id)),
    [filteredEntries, existingExternalIds]
  );

  const handleFetch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAniListUserList(username);
      setResolvedName(res.resolvedUserName);
      setEntries(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch that AniList user list.');
      setEntries([]);
      setResolvedName(null);
    } finally {
      setLoading(false);
    }
  };

  const toggleStatus = (status: AniListUserListStatus) => {
    setSelectedStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import public AniList list"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] bg-[#141417] border border-white/[0.12] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-white">
              Import Public AniList List
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto koma-scroll p-6 space-y-5">
          <p className="text-xs text-[#A1A1AA] leading-relaxed">
            Enter any public AniList username to pull their manga &amp; light novel list directly
            into your Library with status, covers, ratings, and update tracking enabled.
          </p>

          <form onSubmit={handleFetch} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="AniList username (e.g. josh)"
                autoFocus
                className="w-full pl-9 pr-3 py-2 text-sm rounded-md bg-[#0C0C0E] border border-white/[0.12] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !username.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>{loading ? 'Fetching…' : 'Load List'}</span>
            </button>
          </form>

          {error && (
            <div className="rounded-md border border-[#E11D48]/35 bg-[#E11D48]/10 px-4 py-3 text-xs text-[#FDA4AF]">
              {error}
            </div>
          )}

          {resolvedName && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-white">
                  {resolvedName}&apos;s list ·{' '}
                  <span className="font-mono text-[#A1A1AA]">{entries.length} total series</span>
                </p>
                <span className="text-[11px] font-mono tabular-nums text-[#FDA4AF]">
                  {newEntries.length} new to import
                </span>
              </div>

              {/* Status toggles */}
              <div className="flex flex-wrap gap-1.5">
                {STATUS_LABELS.map(({ id, label }) => {
                  const count = statusCounts.get(id) ?? 0;
                  if (count === 0) return null;
                  const active = selectedStatuses.has(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleStatus(id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#E11D48]/20 border-[#E11D48]/50 text-[#FDA4AF]'
                          : 'bg-[#0C0C0E] border-white/[0.08] text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      <span>{label}</span>
                      <span className="font-mono text-[10px] opacity-80">{count}</span>
                    </button>
                  );
                })}
              </div>

              {/* Preview list */}
              <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-md max-h-72 overflow-y-auto koma-scroll bg-[#0C0C0E]">
                {filteredEntries.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-[#71717A]">
                    Select at least one list status above.
                  </p>
                ) : (
                  filteredEntries.map((entry) => {
                    const already = existingExternalIds.has(entry.media.id);
                    return (
                      <div
                        key={entry.media.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {entry.media.coverUrl && (
                            <img
                              src={entry.media.coverUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-8 h-11 rounded object-cover shrink-0 bg-[#18181B]"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#F4F4F5] truncate">
                              {entry.media.title}
                            </p>
                            <p className="text-[11px] text-[#71717A] truncate font-mono">
                              {formatAniListFormat(entry.media.format)} ·{' '}
                              {STATUS_LABELS.find((s) => s.id === entry.listStatus)?.label}
                              {entry.progress > 0 ? ` · Ch. ${entry.progress}` : ''}
                              {entry.score > 0 ? ` · ${entry.score}★` : ''}
                            </p>
                          </div>
                        </div>
                        {already ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#71717A] shrink-0">
                            <Check className="w-3 h-3 text-[#E11D48]" aria-hidden="true" />
                            <span>In Library</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-[#FDA4AF] shrink-0">
                            New
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-white/[0.08] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={newEntries.length === 0}
            onClick={() => {
              onImportEntries(newEntries);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Import {newEntries.length > 0 ? `${newEntries.length} Series` : 'Selected'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
