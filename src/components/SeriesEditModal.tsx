import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FilePlus2,
  Heart,
  ImagePlus,
  Loader2,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  READING_STATUS_OPTIONS,
  ReadingStatus,
  Series,
  SeriesMeta,
} from '../types/reader';
import {
  AniListSearchResult,
  fetchAniListMetadata,
  searchAniList,
} from '../utils/anilist';

export interface SeriesEditPatch {
  status: ReadingStatus;
  tags: string[];
  collections: string[];
  notes: string;
  favorite: boolean;
  rating?: number;
  titleOverride?: string;
  authorOverride?: string;
  descriptionOverride?: string;
  coverUrlOverride?: string;
}

interface SeriesEditModalProps {
  series: Series;
  meta: SeriesMeta;
  allCollections?: string[];
  onSave: (patch: SeriesEditPatch) => void;
  onReplaceCover: (seriesId: string, file: File) => void;
  onAppendChapters: (seriesId: string, files: FileList) => void;
  onResetProgress: (seriesId: string) => void;
  onDeleteSeries: (seriesId: string) => void;
  onClose: () => void;
}

export function SeriesEditModal({
  series,
  meta,
  allCollections = [],
  onSave,
  onReplaceCover,
  onAppendChapters,
  onResetProgress,
  onDeleteSeries,
  onClose,
}: SeriesEditModalProps) {
  const [title, setTitle] = useState(series.title);
  const [author, setAuthor] = useState(series.author);
  const [description, setDescription] = useState(series.description);
  const [coverUrlInput, setCoverUrlInput] = useState(meta.coverUrlOverride ?? '');
  const [isDraggingCover, setIsDraggingCover] = useState(false);
  const [status, setStatus] = useState<ReadingStatus>(meta.status);
  const [tagsInput, setTagsInput] = useState(meta.tags.join(', '));
  const [collectionsInput, setCollectionsInput] = useState((meta.collections ?? []).join(', '));
  const [notes, setNotes] = useState(meta.notes);
  const [favorite, setFavorite] = useState(Boolean(meta.favorite));
  const [rating, setRating] = useState<number>(meta.rating ?? 0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pullingAniList, setPullingAniList] = useState(false);
  const [pullingCover, setPullingCover] = useState(false);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [coverResults, setCoverResults] = useState<AniListSearchResult[]>([]);
  const [coverSearchError, setCoverSearchError] = useState<string | null>(null);
  const [pullStatus, setPullStatus] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const appendInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parseList = (raw: string) =>
    Array.from(
      new Set(
        raw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

  const toggleSuggestedCollection = (name: string) => {
    const current = parseList(collectionsInput);
    const next = current.includes(name)
      ? current.filter((c) => c !== name)
      : [...current, name];
    setCollectionsInput(next.join(', '));
  };

  const handlePullAniList = async () => {
    if (!meta.tracker) return;
    setPullingAniList(true);
    setPullStatus(null);
    try {
      const info = await fetchAniListMetadata(meta.tracker.externalId);
      if (info.title) setTitle(info.title);
      if (info.author) setAuthor(info.author);
      if (info.description) setDescription(info.description);
      if (info.coverUrl) setCoverUrlInput(info.coverUrl);
      setPullStatus('Pulled title, author, synopsis, and cover from AniList. Save to apply.');
    } catch (err) {
      setPullStatus(err instanceof Error ? err.message : 'Unable to fetch AniList info');
    } finally {
      setPullingAniList(false);
    }
  };

  const handlePullAniListCover = async () => {
    setPullStatus(null);
    setCoverSearchError(null);
    if (meta.tracker) {
      setPullingCover(true);
      try {
        const info = await fetchAniListMetadata(meta.tracker.externalId);
        if (info.coverUrl) {
          setCoverUrlInput(info.coverUrl);
          setPullStatus('Cover pulled from AniList. Save Details to apply.');
        } else {
          setPullStatus('No cover image found on AniList for this entry.');
        }
      } catch (err) {
        setPullStatus(err instanceof Error ? err.message : 'Unable to fetch AniList cover');
      } finally {
        setPullingCover(false);
      }
      return;
    }

    const q = (title.trim() || series.title).trim();
    if (!q) return;
    setShowCoverPicker(true);
    setPullingCover(true);
    try {
      const items = await searchAniList(q, series.mediaType);
      setCoverResults(items.filter((i) => Boolean(i.largeCoverUrl || i.coverUrl)));
      if (items.length === 0) {
        setCoverSearchError(`No AniList matches found for "${q}".`);
      }
    } catch (err) {
      setCoverSearchError(err instanceof Error ? err.message : 'Could not reach AniList.');
    } finally {
      setPullingCover(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanAuthor = author.trim();
    const cleanDesc = description.trim();
    const cleanCover = coverUrlInput.trim();
    onSave({
      status,
      tags: parseList(tagsInput),
      collections: parseList(collectionsInput),
      notes,
      favorite,
      rating: rating > 0 ? rating : undefined,
      titleOverride: cleanTitle || undefined,
      authorOverride: cleanAuthor || undefined,
      descriptionOverride: cleanDesc || undefined,
      coverUrlOverride: cleanCover || undefined,
    });
    onClose();
  };

  const activeCollections = parseList(collectionsInput);
  const suggestedCollections = Array.from(
    new Set(['Comfort Reads', 'To Finish', 'Favorites', ...allCollections])
  ).slice(0, 8);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${series.title}`}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] bg-[#141417] border border-white/[0.12] rounded-lg overflow-hidden shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-white truncate">
              Edit Series Details
            </h2>
            <p className="text-xs text-[#71717A] truncate">
              {series.formatLabel}
              {series.volume ? ` · Vol. ${series.volume}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setFavorite((v) => !v)}
              aria-pressed={favorite}
              aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'}
              title={favorite ? 'Remove from favorites' : 'Mark as favorite'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                favorite
                  ? 'text-[#E11D48] bg-[#E11D48]/15 hover:bg-[#E11D48]/25'
                  : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Heart className={`w-4 h-4 ${favorite ? 'fill-[#E11D48]' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto koma-scroll p-6 space-y-5">
          <div className="flex flex-col sm:flex-row gap-5 items-start">
            <div className="w-24 shrink-0 space-y-2">
              <div
                onDragOver={(e) => {
                  if (Array.from(e.dataTransfer.types).includes('Files')) {
                    e.preventDefault();
                    setIsDraggingCover(true);
                  }
                }}
                onDragLeave={() => setIsDraggingCover(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingCover(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.type.startsWith('image/')) {
                    setCoverUrlInput('');
                    onReplaceCover(series.id, file);
                  }
                }}
                title="Drop a cover image here or click Upload"
                className={`relative aspect-[3/4] rounded-md overflow-hidden bg-[#0C0C0E] border transition-colors ${
                  isDraggingCover ? 'border-2 border-dashed border-[#E11D48]' : 'border-white/[0.08]'
                }`}
              >
                <img
                  src={coverUrlInput.trim() || series.coverUrl}
                  alt={series.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setCoverUrlInput('');
                    onReplaceCover(series.id, file);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-[#D4D4D8] bg-[#222227] hover:bg-[#2E2E35] rounded transition-colors cursor-pointer"
              >
                <ImagePlus className="w-3 h-3" aria-hidden="true" />
                <span>Upload</span>
              </button>
              <button
                type="button"
                disabled={pullingCover}
                onClick={() => void handlePullAniListCover()}
                className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-[#FDA4AF] bg-[#E11D48]/15 hover:bg-[#E11D48]/25 border border-[#E11D48]/30 rounded transition-colors cursor-pointer disabled:opacity-60"
              >
                {pullingCover ? (
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="w-3 h-3" aria-hidden="true" />
                )}
                <span>AniList</span>
              </button>
            </div>

            <div className="flex-1 w-full space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#A1A1AA]">Title</span>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Series title"
                    className="w-full px-3 py-2 text-sm rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#A1A1AA]">Author</span>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="Author or studio"
                    className="w-full px-3 py-2 text-sm rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#A1A1AA]">
                  Cover image URL (optional — or drop/upload an image on the cover)
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={coverUrlInput}
                    onChange={(e) => setCoverUrlInput(e.target.value)}
                    placeholder="https://… (leave blank to use uploaded/default cover)"
                    className="flex-1 px-3 py-1.5 text-xs rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
                  />
                  {coverUrlInput && (
                    <button
                      type="button"
                      onClick={() => setCoverUrlInput('')}
                      className="px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white bg-[#1C1C21] border border-white/[0.1] rounded-md cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#A1A1AA]">Reading status</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ReadingStatus)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] focus:outline-none focus:border-[#E11D48]"
                  >
                    {READING_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="space-y-1">
                  <span className="text-xs font-medium text-[#A1A1AA] block">Personal rating</span>
                  <div className="flex items-center gap-1 py-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating((prev) => (prev === star ? 0 : star))}
                        aria-label={`Rate ${star} out of 5 stars`}
                        className="p-0.5 cursor-pointer transition-transform hover:scale-110"
                      >
                        <Star
                          className={`w-5 h-5 ${
                            star <= rating
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-[#52525B] hover:text-[#A1A1AA]'
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                    {rating > 0 && (
                      <span className="ml-1.5 text-xs font-mono tabular-nums text-[#D4D4D8]">
                        {rating}/5
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {meta.tracker ? (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={pullingAniList}
                    onClick={handlePullAniList}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#E11D48]/15 border border-[#E11D48]/35 text-[#FDA4AF] hover:bg-[#E11D48]/25 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {pullingAniList ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Pull info from AniList</span>
                  </button>
                  {pullStatus && (
                    <span className="text-[11px] text-[#A1A1AA]">{pullStatus}</span>
                  )}
                </div>
              ) : (
                pullStatus && (
                  <p className="text-[11px] text-[#A1A1AA]">{pullStatus}</p>
                )
              )}
            </div>
          </div>

          {showCoverPicker && (
            <div className="rounded-lg border border-white/[0.1] bg-[#18181B] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#E4E4E7]">
                  Pick a cover from AniList
                </p>
                <button
                  type="button"
                  onClick={() => setShowCoverPicker(false)}
                  className="text-[11px] text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
              {pullingCover && (
                <div className="flex items-center gap-2 text-xs text-[#A1A1AA] py-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Searching AniList…</span>
                </div>
              )}
              {coverSearchError && (
                <p className="text-xs text-rose-300">{coverSearchError}</p>
              )}
              {!pullingCover && coverResults.length > 0 && (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                  {coverResults.slice(0, 6).map((item) => {
                    const chosen = item.largeCoverUrl || item.coverUrl || '';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setCoverUrlInput(chosen);
                          setShowCoverPicker(false);
                          setPullStatus(`Selected cover from "${item.title}". Save Details to apply.`);
                        }}
                        className="group text-left space-y-1 cursor-pointer focus:outline-none"
                        title={`Use cover from ${item.title}`}
                      >
                        <div className="aspect-[3/4] rounded overflow-hidden bg-[#0C0C0E] border border-white/[0.08] group-hover:border-[#E11D48] transition-colors">
                          <img
                            src={item.coverUrl || chosen}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <p className="text-[10px] text-[#A1A1AA] group-hover:text-white truncate">
                          {item.title}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A1A1AA]">Description / Synopsis</span>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write a summary or pull one directly from AniList..."
              className="w-full px-3 py-2 text-sm rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48] resize-y"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#A1A1AA]">
                Tags (comma-separated)
              </span>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Seinen, Mystery, Fantasy"
                className="w-full px-3 py-2 text-sm rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#A1A1AA]">
                Collections / Shelves (comma-separated)
              </span>
              <input
                type="text"
                value={collectionsInput}
                onChange={(e) => setCollectionsInput(e.target.value)}
                placeholder="Comfort Reads, To Finish"
                className="w-full px-3 py-2 text-sm rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 -mt-2">
            <span className="text-[11px] text-[#71717A] mr-1">Quick shelves:</span>
            {suggestedCollections.map((col) => {
              const active = activeCollections.includes(col);
              return (
                <button
                  key={col}
                  type="button"
                  onClick={() => toggleSuggestedCollection(col)}
                  className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#E11D48]/15 border-[#E11D48]/40 text-[#FDA4AF]'
                      : 'bg-white/[0.04] border-white/[0.08] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {col}
                </button>
              );
            })}
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#A1A1AA]">Personal notes</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Track arc summaries, reading impressions, or theories..."
              className="w-full px-3 py-2 text-sm rounded-md bg-[#1C1C21] border border-white/[0.1] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E11D48] resize-none"
            />
          </label>

          {/* Series Maintenance Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.08]">
            <div className="flex items-center gap-2">
              <input
                ref={appendInputRef}
                type="file"
                multiple
                accept=".cbz,.zip,.cbr,.rar,.pdf,.epub,.txt,.md,.markdown,image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onAppendChapters(series.id, e.target.files);
                    onClose();
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => appendInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#222227] hover:bg-[#2E2E35] rounded-md transition-colors cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Append chapters</span>
              </button>

              {confirmReset ? (
                <button
                  type="button"
                  onClick={() => {
                    onResetProgress(series.id);
                    setConfirmReset(false);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
                >
                  Confirm reset
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(true);
                    setConfirmDelete(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset progress</span>
                </button>
              )}

              {confirmDelete ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteSeries(series.id);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Confirm delete</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDelete(true);
                    setConfirmReset(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#FDA4AF] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Delete series</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
              >
                Save Details
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
