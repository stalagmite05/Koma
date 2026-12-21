import { Check, CheckCircle2, Clock, SkipForward, X } from 'lucide-react';
import { Chapter, Series } from '../types/reader';
import { estimateNovelPages } from '../utils/anilist';

interface ProgressSidebarProps {
  series: Series;
  currentChapter: Chapter;
  completedChapterIds: string[];
  currentUnitIndex: number; // 0-based page or paragraph index
  totalUnits: number;
  unitLabel: 'page' | 'paragraph';
  chapterProgressPct: number; // 0..100
  estMinutesLeft: number;
  isCurrentCompleted: boolean;
  onScrubChapter: (fraction: number) => void;
  onSelectChapter: (chapterId: string) => void;
  onToggleCurrentComplete: () => void;
  onClose: () => void;
}

export function ProgressSidebar({
  series,
  currentChapter,
  completedChapterIds,
  currentUnitIndex,
  totalUnits,
  unitLabel,
  chapterProgressPct,
  estMinutesLeft,
  isCurrentCompleted,
  onScrubChapter,
  onSelectChapter,
  onToggleCurrentComplete,
  onClose,
}: ProgressSidebarProps) {
  const totalChapters = series.chapters.length;
  const completedCount = series.chapters.filter((ch) =>
    completedChapterIds.includes(ch.id)
  ).length;
  const seriesPct =
    totalChapters > 0 ? Math.round((completedCount / totalChapters) * 100) : 0;
  const clampedChapterPct = Math.max(0, Math.min(100, Math.round(chapterProgressPct)));

  const nextUnreadChapter =
    series.chapters.find(
      (ch) => !completedChapterIds.includes(ch.id) && ch.id !== currentChapter.id
    ) ?? null;

  const remainingChapters = Math.max(0, totalChapters - completedCount);

  return (
    <aside
      aria-label="Reading progress sidebar"
      className="hidden md:flex w-[264px] shrink-0 border-r border-white/[0.08] bg-[#101013] flex-col min-h-0"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
          Progress
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Hide progress sidebar"
          aria-label="Hide progress sidebar"
          className="p-1 rounded text-[#71717A] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto koma-scroll p-4 space-y-5">
        {/* Series Overall Progress */}
        <section className="space-y-2.5">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white truncate">{series.title}</h2>
            <p className="text-[11px] text-[#71717A] truncate">{series.author}</p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-2xl font-bold tabular-nums text-white leading-none">
                {seriesPct}%
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#A1A1AA]">
                {completedCount} / {totalChapters} ch
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#E11D48] transition-[width] duration-200"
                style={{ width: `${seriesPct}%` }}
              />
            </div>
            <p className="text-[11px] text-[#71717A]">
              {remainingChapters === 0
                ? 'All chapters completed'
                : `${remainingChapters} ${remainingChapters === 1 ? 'chapter' : 'chapters'} remaining`}
            </p>
          </div>

          {nextUnreadChapter && (
            <button
              type="button"
              onClick={() => onSelectChapter(nextUnreadChapter.id)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] text-[#F4F4F5] transition-colors cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
              <span className="truncate">Next unread</span>
            </button>
          )}
        </section>

        {/* Current Chapter Progress & Scrubber */}
        <section className="space-y-3 border-t border-white/[0.08] pt-4">
          <div className="space-y-0.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
              Current Chapter
            </p>
            <p className="text-xs font-medium text-[#F4F4F5] line-clamp-2 leading-snug">
              {currentChapter.name}
            </p>
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#A1A1AA]">
            <span>
              {unitLabel === 'paragraph'
                ? `¶${currentUnitIndex + 1} / ${Math.max(1, totalUnits)}`
                : `Page ${currentUnitIndex + 1} / ${Math.max(1, totalUnits)}`}
            </span>
            <span className="text-white font-semibold">{clampedChapterPct}%</span>
          </div>

          {/* Interactive scrubber */}
          <div className="space-y-1.5">
            <input
              type="range"
              aria-label="Jump to position in current chapter"
              min={0}
              max={100}
              step={1}
              value={clampedChapterPct}
              onChange={(e) => onScrubChapter(Number(e.target.value) / 100)}
              className="w-full accent-[#E11D48] cursor-pointer"
            />
            <div className="flex items-center justify-between gap-1">
              {[0, 25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => onScrubChapter(pct / 100)}
                  className={`px-1 py-0.5 text-[10px] font-mono tabular-nums rounded transition-colors cursor-pointer ${
                    Math.abs(clampedChapterPct - pct) <= 4
                      ? 'text-[#FDA4AF] bg-[#E11D48]/15'
                      : 'text-[#71717A] hover:text-white'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          {estMinutesLeft > 0 && (
            <div className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
              <Clock className="w-3 h-3 text-[#71717A]" aria-hidden="true" />
              <span className="font-mono tabular-nums">~{estMinutesLeft}m left in chapter</span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleCurrentComplete}
            className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
              isCurrentCompleted
                ? 'bg-[#E11D48]/15 border-[#E11D48]/40 text-[#FDA4AF] hover:bg-[#E11D48]/25'
                : 'bg-[#18181B] border-white/[0.1] text-[#D4D4D8] hover:text-white hover:border-white/[0.25]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isCurrentCompleted ? 'Chapter completed' : 'Mark chapter complete'}</span>
          </button>
        </section>

        {/* Chapter Checklist */}
        <section className="space-y-2 border-t border-white/[0.08] pt-4">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
              Chapters
            </p>
            <span className="text-[10px] font-mono tabular-nums text-[#71717A]">
              {totalChapters}
            </span>
          </div>

          <div className="space-y-1">
            {series.chapters.map((ch, idx) => {
              const isCurrent = ch.id === currentChapter.id;
              const isDone = completedChapterIds.includes(ch.id);
              const isNovelCh = ch.contentType === 'novel';
              const metaLabel = isNovelCh
                ? ch.wordCount
                  ? `~${estimateNovelPages(ch.wordCount)} pp`
                  : `${ch.blocks?.length ?? 0} blocks`
                : ch.pages.length > 0
                  ? `${ch.pages.length} pp`
                  : ch.estimatedPages
                    ? `${ch.estimatedPages} pp`
                    : 'On disk';

              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onSelectChapter(ch.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-md transition-colors cursor-pointer space-y-1.5 ${
                    isCurrent
                      ? 'bg-[#E11D48]/15 border border-[#E11D48]/35'
                      : 'border border-transparent hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className={`mt-0.5 w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                        isDone
                          ? 'bg-[#E11D48] text-white'
                          : isCurrent
                            ? 'border-2 border-[#E11D48] bg-transparent'
                            : 'border border-white/[0.2] bg-transparent'
                      }`}
                    >
                      {isDone && <Check className="w-2.5 h-2.5" aria-hidden="true" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs leading-snug truncate ${
                          isCurrent
                            ? 'text-white font-semibold'
                            : isDone
                              ? 'text-[#A1A1AA]'
                              : 'text-[#D4D4D8]'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}. {ch.name}
                      </p>
                      <p className="text-[10px] font-mono tabular-nums text-[#71717A]">
                        {isDone ? 'Done' : isCurrent ? `${clampedChapterPct}%` : metaLabel}
                      </p>
                    </div>
                  </div>
                  {isCurrent && (
                    <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#E11D48] transition-[width] duration-150"
                        style={{ width: `${clampedChapterPct}%` }}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </aside>
  );
}
