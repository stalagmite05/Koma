import { useMemo } from 'react';
import { ArrowRight, BookOpen, Clock, Flame, Heart, Target, Trash2 } from 'lucide-react';
import { DEFAULT_READING_GOALS, ReadingGoals, ReadingStats, Series } from '../types/reader';
import { ProgressMap, SeriesMetaMap, getTodayKey } from '../utils/storage';

interface StatsViewProps {
  stats: ReadingStats;
  seriesList: Series[];
  progressMap: ProgressMap;
  seriesMetaMap: SeriesMetaMap;
  onOpenChapter: (seriesId: string, chapterId: string, pageIndex?: number, pageRatio?: number) => void;
  onUpdateGoals: (goals: ReadingGoals) => void;
  onResetStats: () => void;
}

function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function computeStreak(dailySeconds: Record<string, number>): number {
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 365; i++) {
    const key = getTodayKey(cursor);
    const active = (dailySeconds[key] ?? 0) >= 10;
    if (active) {
      streak += 1;
    } else if (i > 0) {
      break;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function StatsView({
  stats,
  seriesList,
  progressMap,
  seriesMetaMap,
  onOpenChapter,
  onUpdateGoals,
  onResetStats,
}: StatsViewProps) {
  const streakDays = useMemo(() => computeStreak(stats.dailySeconds), [stats.dailySeconds]);
  const goals = stats.goals ?? DEFAULT_READING_GOALS;
  const todayMinutes = Math.round(((stats.dailySeconds[getTodayKey()] ?? 0) / 60) * 10) / 10;

  const last14Days = useMemo(() => {
    const days: { key: string; label: string; seconds: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = getTodayKey(d);
      days.push({
        key,
        label: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
        seconds: stats.dailySeconds[key] ?? 0,
      });
    }
    return days;
  }, [stats.dailySeconds]);

  const maxDailySec = Math.max(60, ...last14Days.map((d) => d.seconds));
  const favoriteCount = seriesList.filter((s) => seriesMetaMap[s.id]?.favorite).length;
  const completedChapters = Object.values(progressMap).reduce(
    (sum, p) => sum + (p.completedChapterIds?.length ?? 0),
    0
  );

  return (
    <main className="flex-1 overflow-y-auto koma-scroll">
      <div className="max-w-[1000px] mx-auto px-6 py-10 space-y-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
          <div className="space-y-1">
            <h1 className="font-display text-3xl font-bold tracking-tight text-white">
              Reading Stats
            </h1>
            <p className="text-sm text-[#A1A1AA]">
              Tracked privately in your browser and included in JSON backups.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetStats}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white bg-[#141417] border border-white/[0.08] rounded-md transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear history</span>
          </button>
        </div>

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-lg bg-[#141417] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
              <span>Daily streak</span>
              <Flame className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
            </div>
            <p className="font-display text-3xl font-bold text-white tabular-nums">
              {streakDays} {streakDays === 1 ? 'day' : 'days'}
            </p>
          </div>

          <div className="p-5 rounded-lg bg-[#141417] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
              <span>Time read</span>
              <Clock className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
            </div>
            <p className="font-display text-3xl font-bold text-white tabular-nums">
              {formatDuration(stats.totalSecondsRead)}
            </p>
          </div>

          <div className="p-5 rounded-lg bg-[#141417] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
              <span>Pages / Words</span>
              <BookOpen className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
            </div>
            <p className="font-display text-2xl font-bold text-white tabular-nums">
              {stats.totalPagesRead.toLocaleString()}p
            </p>
            <p className="text-[11px] font-mono text-[#71717A] tabular-nums">
              {stats.totalWordsRead.toLocaleString()} words · {completedChapters} ch done
            </p>
          </div>

          <div className="p-5 rounded-lg bg-[#141417] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
              <span>Favorites</span>
              <Heart className="w-4 h-4 text-[#E11D48] fill-[#E11D48]" aria-hidden="true" />
            </div>
            <p className="font-display text-3xl font-bold text-white tabular-nums">
              {favoriteCount}
            </p>
            <p className="text-[11px] font-mono text-[#71717A] tabular-nums">
              of {seriesList.length} on shelf
            </p>
          </div>
        </div>

        {/* Daily & Yearly Reading Goals */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-lg bg-[#141417] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
                <h2 className="font-display text-sm font-semibold text-white">Daily Goal</h2>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                <span>Target</span>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={goals.dailyMinutes}
                  onChange={(e) =>
                    onUpdateGoals({
                      ...goals,
                      dailyMinutes: Math.max(5, Math.min(240, Number(e.target.value) || 20)),
                    })
                  }
                  className="w-14 px-1.5 py-0.5 text-xs font-mono tabular-nums rounded bg-[#0C0C0E] border border-white/[0.12] text-white text-right"
                />
                <span>min</span>
              </label>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono tabular-nums">
                <span className="text-[#F4F4F5]">{todayMinutes} min today</span>
                <span className="text-[#71717A]">
                  {Math.min(100, Math.round((todayMinutes / Math.max(1, goals.dailyMinutes)) * 100))}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#E11D48] transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((todayMinutes / Math.max(1, goals.dailyMinutes)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="p-5 rounded-lg bg-[#141417] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
                <h2 className="font-display text-sm font-semibold text-white">Yearly Goal</h2>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                <span>Target</span>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={goals.yearlyChapters}
                  onChange={(e) =>
                    onUpdateGoals({
                      ...goals,
                      yearlyChapters: Math.max(1, Math.min(2000, Number(e.target.value) || 52)),
                    })
                  }
                  className="w-16 px-1.5 py-0.5 text-xs font-mono tabular-nums rounded bg-[#0C0C0E] border border-white/[0.12] text-white text-right"
                />
                <span>ch</span>
              </label>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono tabular-nums">
                <span className="text-[#F4F4F5]">{completedChapters} chapters completed</span>
                <span className="text-[#71717A]">
                  {Math.min(100, Math.round((completedChapters / Math.max(1, goals.yearlyChapters)) * 100))}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#E11D48] transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((completedChapters / Math.max(1, goals.yearlyChapters)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* 14-Day Reading Activity Chart */}
        <section className="p-6 rounded-lg bg-[#141417] border border-white/[0.08] space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-white">
              Last 14 Days
            </h2>
            <span className="text-xs font-mono text-[#71717A]">
              Today: {formatDuration(stats.dailySeconds[getTodayKey()] ?? 0)}
            </span>
          </div>

          <div className="h-36 flex items-end gap-2">
            {last14Days.map((day) => {
              const pct = day.seconds > 0 ? Math.max(8, Math.round((day.seconds / maxDailySec) * 100)) : 4;
              return (
                <div
                  key={day.key}
                  className="flex-1 flex flex-col items-center justify-end gap-2 h-full"
                  title={`${day.key}: ${formatDuration(day.seconds)}`}
                >
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-sm transition-all ${
                        day.seconds > 0 ? 'bg-[#E11D48]' : 'bg-white/[0.07]'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-[#71717A]">{day.label}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Recent Reading Log */}
        <section className="space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Recent Reading History
          </h2>

          {stats.recentSessions.length === 0 ? (
            <div className="p-8 rounded-lg border border-white/[0.07] bg-[#141417]/60 text-center text-sm text-[#A1A1AA]">
              Open any comic, manga, or light novel to start recording reading sessions automatically.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
              {stats.recentSessions.slice(0, 20).map((sess) => {
                const exists = seriesList.some(
                  (s) => s.id === sess.seriesId && s.chapters.some((c) => c.id === sess.chapterId)
                );
                const prog = progressMap[sess.seriesId];
                return (
                  <button
                    key={sess.id}
                    type="button"
                    disabled={!exists}
                    onClick={() => {
                      if (!exists) return;
                      onOpenChapter(
                        sess.seriesId,
                        sess.chapterId,
                        prog?.chapterId === sess.chapterId ? prog.pageIndex : 0,
                        prog?.chapterId === sess.chapterId ? prog.pageRatio : 0
                      );
                    }}
                    className="w-full py-3.5 px-2 flex items-center justify-between gap-4 text-left hover:bg-white/[0.03] disabled:opacity-50 transition-colors cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F4F4F5] group-hover:text-white truncate">
                        {sess.seriesTitle}
                      </p>
                      <p className="text-xs text-[#71717A] truncate">
                        {sess.chapterName} · {sess.dateKey}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className="text-xs font-mono tabular-nums text-[#A1A1AA]">
                        {formatDuration(sess.durationSec)}
                        {sess.mediaType === 'novel' && sess.wordsRead > 0
                          ? ` · ${sess.wordsRead}w`
                          : sess.pagesRead > 0
                            ? ` · ${sess.pagesRead}p`
                            : ''}
                      </span>
                      {exists && (
                        <ArrowRight
                          className="w-4 h-4 text-[#52525B] group-hover:text-white transition-colors"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
