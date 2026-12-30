import { LayoutList, Menu, Rows3, Search } from "lucide-react";
import { cn } from "@/lib/utils";

interface MobileBottomNavProps {
  viewMode: "timeline" | "grid";
  onViewModeChange: (mode: "timeline" | "grid") => void;
  onSearch: () => void;
  onMore: () => void;
  filterCount: number;
  moreOpen: boolean;
}

export function MobileBottomNav({
  viewMode,
  onViewModeChange,
  onSearch,
  onMore,
  filterCount,
  moreOpen,
}: MobileBottomNavProps) {
  const itemClass = (active: boolean) =>
    cn(
      "relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-medium transition-colors active:bg-slate-100",
      active ? "text-blue-700" : "text-slate-500",
    );

  return (
    <nav
      aria-label="Основная навигация"
      className="mobile-bottom-nav shrink-0 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={() => onViewModeChange("timeline")}
          className={itemClass(viewMode === "timeline")}
          aria-current={viewMode === "timeline" ? "page" : undefined}
        >
          <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", viewMode === "timeline" && "bg-blue-100")}>
            <Rows3 size={21} />
          </span>
          Таймлайн
        </button>

        <button
          type="button"
          onClick={() => onViewModeChange("grid")}
          className={itemClass(viewMode === "grid")}
          aria-current={viewMode === "grid" ? "page" : undefined}
        >
          <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", viewMode === "grid" && "bg-blue-100")}>
            <LayoutList size={21} />
          </span>
          Список
        </button>

        <button type="button" onClick={onSearch} className={itemClass(false)}>
          <span className="relative flex h-7 w-12 items-center justify-center rounded-full">
            <Search size={21} />
            {filterCount > 0 && (
              <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold leading-none text-white">
                {filterCount > 9 ? "9+" : filterCount}
              </span>
            )}
          </span>
          Поиск
        </button>

        <button
          type="button"
          onClick={onMore}
          className={itemClass(moreOpen)}
          aria-expanded={moreOpen}
        >
          <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", moreOpen && "bg-blue-100")}>
            <Menu size={21} />
          </span>
          Ещё
        </button>
      </div>
    </nav>
  );
}
