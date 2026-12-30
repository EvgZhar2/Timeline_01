import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { api } from "@/api/client";

interface MobileFilterBarProps {
  tagFilterIds: number[];
  tagFilterMode: "and" | "or";
  textSearchQuery: string;
  onRemoveTag: (tagId: number) => void;
  onRemoveTextSearch: () => void;
  onReset: () => void;
  onSearch: () => void;
}

export function MobileFilterBar({
  tagFilterIds,
  tagFilterMode,
  textSearchQuery,
  onRemoveTag,
  onRemoveTextSearch,
  onReset,
  onSearch,
}: MobileFilterBarProps) {
  const { data: allTags = [] } = useQuery({
    queryKey: ["tags"],
    queryFn: () => api.tags.list(),
    staleTime: 30000,
  });

  if (tagFilterIds.length === 0 && !textSearchQuery) return null;

  return (
    <div className="mobile-filter-bar flex shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
      <button
        type="button"
        onClick={onSearch}
        aria-label="Изменить фильтр"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm"
      >
        <Search size={15} />
      </button>

      <div className="mobile-filter-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
        {textSearchQuery && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800">
            <Search size={11} />
            <span className="max-w-[140px] truncate">{textSearchQuery}</span>
            <button type="button" onClick={onRemoveTextSearch} aria-label="Убрать поиск" className="ml-0.5 rounded-full p-0.5 active:bg-blue-100">
              <X size={12} />
            </button>
          </span>
        )}

        {allTags
          .filter((t) => tagFilterIds.includes(t.id))
          .map((t) => {
            const hex = t.color.toString(16).padStart(6, "0");
            return (
              <span
                key={t.id}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {t.previewUrl ? (
                  <img src={t.previewUrl} alt="" className="h-3.5 w-3.5 rounded-sm object-cover" />
                ) : (
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: `#${hex}` }} />
                )}
                {t.name}
                <button type="button" onClick={() => onRemoveTag(t.id)} aria-label={`Убрать тег ${t.name}`} className="rounded-full p-0.5 active:bg-slate-100">
                  <X size={12} />
                </button>
              </span>
            );
          })}

        {tagFilterIds.length > 1 && (
          <span className="shrink-0 text-[10px] font-medium text-slate-400">
            {tagFilterMode === "and" ? "И" : "ИЛИ"}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={onReset}
        aria-label="Сбросить фильтры"
        className="flex h-8 shrink-0 items-center rounded-full px-2 text-xs font-medium text-red-600 active:bg-red-50"
      >
        Сброс
      </button>
    </div>
  );
}
