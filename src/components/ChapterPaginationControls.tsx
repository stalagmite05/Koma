import { ChevronLeft, ChevronRight } from 'lucide-react';

export const CHAPTER_PAGE_SIZES = [15, 25, 50, 100] as const;
export type ChapterPageSize = (typeof CHAPTER_PAGE_SIZES)[number];

const STORAGE_KEY = 'koma_chapters_per_page_v1';

export function loadChapterPageSize(): ChapterPageSize {
  try {
    const raw = Number(localStorage.getItem(STORAGE_KEY));
    if (CHAPTER_PAGE_SIZES.includes(raw as ChapterPageSize)) {
      return raw as ChapterPageSize;
    }
  } catch {
    // Ignore storage read failures
  }
  return 25;
}

export function saveChapterPageSize(size: ChapterPageSize): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(size));
  } catch {
    // Ignore storage write failures
  }
}

export type ShelfViewMode = 'grid' | 'list';

const SHELF_PAGE_SIZE_KEY = 'koma_shelf_per_page_v1';
const SHELF_VIEW_MODE_KEY = 'koma_shelf_view_mode_v1';

export function loadShelfPageSize(): ChapterPageSize {
  try {
    const raw = Number(localStorage.getItem(SHELF_PAGE_SIZE_KEY));
    if (CHAPTER_PAGE_SIZES.includes(raw as ChapterPageSize)) {
      return raw as ChapterPageSize;
    }
  } catch {
    // Ignore storage read failures
  }
  return 25;
}

export function saveShelfPageSize(size: ChapterPageSize): void {
  try {
    localStorage.setItem(SHELF_PAGE_SIZE_KEY, String(size));
  } catch {
    // Ignore storage write failures
  }
}

export function loadShelfViewMode(): ShelfViewMode {
  try {
    const raw = localStorage.getItem(SHELF_VIEW_MODE_KEY);
    if (raw === 'list' || raw === 'grid') return raw;
  } catch {
    // Ignore storage read failures
  }
  return 'grid';
}

export function saveShelfViewMode(mode: ShelfViewMode): void {
  try {
    localStorage.setItem(SHELF_VIEW_MODE_KEY, mode);
  } catch {
    // Ignore storage write failures
  }
}

export function ChapterPageSizePicker({
  pageSize,
  onChange,
  ariaLabel = 'Chapters per page',
}: {
  pageSize: ChapterPageSize;
  onChange: (next: ChapterPageSize) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      className="inline-flex items-center gap-1 bg-[#0C0C0E] border border-white/[0.09] rounded-md p-0.5"
      role="group"
      aria-label={ariaLabel}
    >
      <span className="text-[11px] text-[#71717A] px-2 select-none">Per page</span>
      {CHAPTER_PAGE_SIZES.map((size) => {
        const active = pageSize === size;
        return (
          <button
            key={size}
            type="button"
            onClick={() => onChange(size)}
            aria-pressed={active}
            className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded transition-colors cursor-pointer ${
              active
                ? 'bg-[#E11D48] text-white font-semibold'
                : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {size}
          </button>
        );
      })}
    </div>
  );
}

function buildPageSlots(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const slots: (number | 'ellipsis')[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) slots.push('ellipsis');
  for (let p = start; p <= end; p++) slots.push(p);
  if (end < total - 1) slots.push('ellipsis');
  slots.push(total);
  return slots;
}

export function ChapterPaginationFooter({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = 'chapter',
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: ChapterPageSize;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
}) {
  if (totalItems === 0) return null;

  const startIdx = (page - 1) * pageSize + 1;
  const endIdx = Math.min(totalItems, page * pageSize);
  const slots = buildPageSlots(page, totalPages);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
      <span className="font-mono tabular-nums text-[#71717A]">
        Showing {startIdx}–{endIdx} of {totalItems}
      </span>

      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            aria-label={`Previous ${itemLabel} page`}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-white/[0.09] bg-[#0C0C0E] text-[#D4D4D8] hover:bg-[#1C1C21] hover:text-white disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Prev</span>
          </button>

          <div className="flex items-center gap-1">
            {slots.map((slot, idx) =>
              slot === 'ellipsis' ? (
                <span key={`e-${idx}`} className="px-1.5 text-[#52525B] select-none">
                  …
                </span>
              ) : (
                <button
                  key={slot}
                  type="button"
                  onClick={() => onPageChange(slot)}
                  aria-current={slot === page ? 'page' : undefined}
                  className={`min-w-[28px] px-2 py-1 rounded-md font-mono tabular-nums border transition-colors cursor-pointer ${
                    slot === page
                      ? 'bg-[#E11D48] border-[#E11D48] text-white font-semibold'
                      : 'bg-[#0C0C0E] border-white/[0.09] text-[#A1A1AA] hover:text-white hover:bg-[#1C1C21]'
                  }`}
                >
                  {slot}
                </button>
              )
            )}
          </div>

          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            aria-label={`Next ${itemLabel} page`}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-white/[0.09] bg-[#0C0C0E] text-[#D4D4D8] hover:bg-[#1C1C21] hover:text-white disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
