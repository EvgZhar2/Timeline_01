import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Link2, RefreshCw } from "lucide-react";
import { formatDisplay, toDate } from "@timeline/shared";
import { api } from "@/api/client";
import type { EventFilters } from "@timeline/shared";
import { computeInitialRange, type ViewRange } from "@/features/timeline/timeScale";

interface MobileEventListProps {
  tagFilterIds: number[];
  tagFilterMode: "and" | "or";
  textSearchQuery: string;
  textSearchMode: "name" | "nameAndNotes";
  viewRange: ViewRange | null;
  visibleTimelineIds: number[];
  onEventClick: (eventId: number) => void;
}

function plainExcerpt(notes: string | null): string {
  if (!notes) return "";
  return notes
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~\-[\]()!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function MobileEventList({
  tagFilterIds,
  tagFilterMode,
  textSearchQuery,
  textSearchMode,
  viewRange,
  visibleTimelineIds,
  onEventClick,
}: MobileEventListProps) {
  const filters: EventFilters = { tagFilterIds, tagFilterMode, textSearchQuery, textSearchMode };
  const { data: events = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["events", filters],
    queryFn: () => api.events.list(undefined, filters),
  });

  // Mirror exactly what the timeline displays: only events on visible
  // timelines and intersecting the current visible time range.
  const effectiveRange = viewRange ?? computeInitialRange(
    events.map((e) => ({ start: e.startDate, end: e.endDate })),
  );
  const visibleEvents = events.filter((ev) => {
    if (!ev.timelines.some((t) => visibleTimelineIds.includes(t.id))) return false;
    const startMs = toDate(ev.startDate).getTime();
    const endMs = toDate(ev.endDate).getTime();
    return startMs <= effectiveRange.endMs && endMs >= effectiveRange.startMs;
  });
  const sorted = [...visibleEvents].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const hasFilters = tagFilterIds.length > 0 || Boolean(textSearchQuery.trim()) || viewRange !== null;

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-slate-400">
        Загрузка…
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-sm text-red-500">
        Ошибка загрузки событий
        <button type="button" onClick={() => refetch()} className="flex items-center gap-1.5 rounded-full border border-red-200 bg-white px-4 py-2 text-xs font-medium text-red-600">
          <RefreshCw size={14} />
          Повторить
        </button>
      </div>
    );
  }

  return (
    <div className="mobile-event-list h-full overflow-y-auto overscroll-contain bg-slate-50 px-3 pb-24 pt-3">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="text-xs font-medium text-slate-500">
          {sorted.length} {sorted.length === 1 ? "событие" : sorted.length < 5 && sorted.length > 0 ? "события" : "событий"}
        </span>
        {hasFilters && <span className="text-[11px] text-blue-600">Фильтр активен</span>}
      </div>

      {sorted.length === 0 ? (
        <div className="mt-16 flex flex-col items-center gap-2 text-center text-sm text-slate-400">
          <CalendarDays size={32} className="text-slate-300" />
          {hasFilters ? "Нет событий, соответствующих фильтрам" : "Пока нет событий"}
        </div>
      ) : (
        <div className="mobile-event-cards">
          {sorted.map((ev) => {
            const excerpt = plainExcerpt(ev.notes);
            const deps = ev.dependencies?.length ?? 0;
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => onEventClick(ev.id)}
                className="block w-full rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-sm transition active:scale-[0.99] active:bg-slate-50"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-[15px] font-semibold leading-snug text-slate-900">{ev.name}</h3>
                  {deps > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                      <Link2 size={11} />
                      {deps}
                    </span>
                  )}
                </div>

                <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                  <CalendarDays size={13} />
                  {formatDisplay(ev.startDate)}
                  {ev.endDate !== ev.startDate && ` — ${formatDisplay(ev.endDate)}`}
                </div>

                {excerpt && (
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-500">
                    {excerpt.length > 180 ? `${excerpt.slice(0, 180)}…` : excerpt}
                  </p>
                )}

                {(ev.timelines.length > 0 || ev.tags.length > 0) && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {ev.timelines.map((t) => (
                      <span key={t.id} className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                        {t.name}
                      </span>
                    ))}
                    {ev.tags.map((tag) => {
                      const hex = tag.color.toString(16).padStart(6, "0");
                      return (
                        <span key={tag.id} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-600">
                          {tag.previewUrl ? (
                            <img src={tag.previewUrl} alt="" className="h-3 w-3 rounded-sm object-cover" />
                          ) : (
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: `#${hex}` }} />
                          )}
                          {tag.name}
                        </span>
                      );
                    })}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
