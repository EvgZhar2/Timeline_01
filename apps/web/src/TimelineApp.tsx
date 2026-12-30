import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { api } from "@/api/client";
import { TopBar } from "./components/TopBar";
import { MobileTopBar } from "./mobile/MobileTopBar";
import { MobileBottomNav } from "./mobile/MobileBottomNav";
import { MobileFilterBar } from "./mobile/MobileFilterBar";
import { MobileEventList } from "./mobile/MobileEventList";
import { MobileMoreSheet } from "./mobile/MobileMoreSheet";
import { EventSheet } from "./features/events/EventSheet";
import { EventGrid, EventDetailPanel, AttachmentsPanel } from "./features/eventGrid";
import { SettingsSheet } from "./features/settings/SettingsSheet";
import { ProfileSheet } from "./features/profile/ProfileSheet";
import { TimelinesSheet } from "./features/timelines/TimelinesSheet";
import { TimelineCanvas } from "./features/timeline/TimelineCanvas";
import { TagSearch } from "./features/tags/TagSearch";
import { FilterBar } from "./features/tags/FilterBar";
import { SyncErrorDialog } from "./features/sync/SyncErrorDialog";
import { sync, getPendingCount, initFromServer } from "@/services/syncService";
import { useAuth } from "./auth/AuthContext";
import { toDate } from "@timeline/shared";
import type { TimelineDto } from "@timeline/shared";
import type { ViewRange } from "./features/timeline/timeScale";

export function TimelineApp() {
  const qc = useQueryClient();
  const routeLocation = useLocation();
  const isMobile = routeLocation.pathname === "/m" || routeLocation.pathname.startsWith("/m/");
  const { currentDataAreaId, setSettings } = useAuth();
  const [timelinesOpen, setTimelinesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [eventSheet, setEventSheet] = useState<
    | { mode: "create"; initialDate?: string; initialTimelineId?: number }
    | { mode: "edit"; id: number }
    | null
  >(null);
  const [tagFilterIds, setTagFilterIds] = useState<number[]>([]);
  const [tagFilterMode, setTagFilterMode] = useState<"and" | "or">("or");
  const [textSearchQuery, setTextSearchQuery] = useState("");
  const [textSearchMode, setTextSearchMode] = useState<"name" | "nameAndNotes">("name");
  const [viewRange, setViewRange] = useState<ViewRange | null>(null);
  const [showTagsOnTimeline, setShowTagsOnTimeline] = useState(false);
  const [highlightDependencies, setHighlightDependencies] = useState(true);
  const [viewMode, setViewMode] = useState<"timeline" | "grid">("timeline");
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [gridWidth, setGridWidth] = useState(30);
  const [docColWidth, setDocColWidth] = useState(288);

  const initializedRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  // Second divider refs
  const isDragging2Ref = useRef(false);
  const startX2Ref = useRef(0);
  const startWidth2Ref = useRef(0);

  // Android hardware Back closes the topmost mobile overlay instead of leaving /m
  const mobileOverlayOpen = isMobile && (
    moreOpen || timelinesOpen || settingsOpen || profileOpen || searchOpen || eventSheet !== null
  );
  const overlayOpenRef = useRef(false);
  overlayOpenRef.current = mobileOverlayOpen;
  const prevOverlayRef = useRef(false);

  useEffect(() => {
    if (!isMobile) return;
    void navigator.storage?.persist?.().catch(() => {});
  }, [isMobile]);

  useEffect(() => {
    if (!isMobile) return;
    const onPop = () => {
      if (!overlayOpenRef.current) return;
      setMoreOpen(false);
      setTimelinesOpen(false);
      setSettingsOpen(false);
      setProfileOpen(false);
      setSearchOpen(false);
      setEventSheet(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [isMobile]);

  useEffect(() => {
    if (!isMobile) return;
    if (mobileOverlayOpen && !prevOverlayRef.current) {
      window.history.pushState({ ...window.history.state, mobileOverlay: true }, "");
    } else if (!mobileOverlayOpen && prevOverlayRef.current && window.history.state?.mobileOverlay) {
      window.history.back();
    }
    prevOverlayRef.current = mobileOverlayOpen;
  }, [mobileOverlayOpen, isMobile]);

  const handleDividerPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    isDraggingRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, []);

  const handleDividerPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDraggingRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    setGridWidth(Math.min(Math.max(pct, 15), 60));
  }, []);

  const handleDividerPointerUp = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, []);

  const handleDocDividerPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    isDragging2Ref.current = true;
    startX2Ref.current = e.clientX;
    startWidth2Ref.current = docColWidth;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, [docColWidth]);

  const handleDocDividerPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging2Ref.current) return;
    const dx = e.clientX - startX2Ref.current;
    const newWidth = startWidth2Ref.current - dx;
    setDocColWidth(Math.min(Math.max(newWidth, 200), 500));
  }, []);

  const handleDocDividerPointerUp = useCallback(() => {
    if (!isDragging2Ref.current) return;
    isDragging2Ref.current = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, []);

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: api.settings.get,
    staleTime: 60000,
  });

  const { data: timelines = [] } = useQuery({
    queryKey: ["timelines"],
    queryFn: api.timelines.list,
  });
  const visibleTimelineIds = timelines.filter((t) => t.visible).map((t) => t.id);

  // Load auth settings on mount
  useEffect(() => {
    api.auth.getSettings()
      .then((s) => setSettings(s))
      .catch(() => {});
  }, [setSettings]);

  // Load saved settings once on first load
  useEffect(() => {
    if (!settings || initializedRef.current) return;
    initializedRef.current = true;

    const rawFilters = settings.settings["ui.tagFilters"];
    if (typeof rawFilters === "string") {
      try {
        const parsed = JSON.parse(rawFilters);
        if (Array.isArray(parsed.tagFilterIds)) setTagFilterIds(parsed.tagFilterIds);
        if (parsed.tagFilterMode === "and" || parsed.tagFilterMode === "or")
          setTagFilterMode(parsed.tagFilterMode);
      } catch { /* ignore */ }
    }

    const rawRange = settings.settings["ui.viewRange"];
    if (typeof rawRange === "string") {
      try {
        const parsed = JSON.parse(rawRange);
        if (typeof parsed.startMs === "number" && typeof parsed.endMs === "number")
          setViewRange(parsed as ViewRange);
      } catch { /* ignore */ }
    }

    const rawLastEvent = settings.settings["ui.lastEditedEventId"];
    if (typeof rawLastEvent === "string") {
      try {
        const id = JSON.parse(rawLastEvent);
        if (typeof id === "number" && id > 0) {
          setEventSheet({ mode: "edit", id });
        }
      } catch { /* ignore */ }
    }

    const rawTextSearch = settings.settings["ui.textSearch"];
    if (typeof rawTextSearch === "string") {
      try {
        const parsed = JSON.parse(rawTextSearch);
        if (typeof parsed.query === "string") setTextSearchQuery(parsed.query);
        if (parsed.mode === "name" || parsed.mode === "nameAndNotes") setTextSearchMode(parsed.mode);
      } catch {}
    }

    const rawShowTags = settings.settings["ui.showTagsOnTimeline"];
    if (rawShowTags === "true") setShowTagsOnTimeline(true);
    const rawHighlightDeps = settings.settings["ui.highlightDependencies"];
    if (rawHighlightDeps === "false") setHighlightDependencies(false);

    const rawViewMode = settings.settings["ui.viewMode"];
    if (rawViewMode === "grid") setViewMode("grid");

    const rawGridWidth = settings.settings["ui.gridWidth"];
    if (typeof rawGridWidth === "string") {
      const w = Number(rawGridWidth);
      if (w >= 15 && w <= 60) setGridWidth(w);
    }
  }, [settings]);

  // Offline/PWA: init from server on first load
  const prevAreaRef = useRef<number | null>(null);
  useEffect(() => {
    if (!currentDataAreaId) return;
    if (prevAreaRef.current === currentDataAreaId) return;
    prevAreaRef.current = currentDataAreaId;

    // Check if PWA or online-first load
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches;
    if (isStandalone || navigator.onLine) {
      initFromServer(currentDataAreaId);
    }
  }, [currentDataAreaId]);

  // Auto-sync on app close
  useEffect(() => {
    const handleBeforeUnload = async () => {
      const cnt = await getPendingCount();
      if (cnt > 0 && navigator.onLine && currentDataAreaId) {
        // Fire-and-forget: attempt sync on close
        sync(currentDataAreaId);
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [currentDataAreaId]);

  // Sync on online event
  useEffect(() => {
    const handleOnline = () => {
      if (currentDataAreaId) sync(currentDataAreaId);
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [currentDataAreaId]);

  // Save tag filters on change (after initial load)
  useEffect(() => {
    if (!initializedRef.current) return;
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      api.settings.put({
        "ui.tagFilters": JSON.stringify({ tagFilterIds, tagFilterMode }),
      }).then(() => qc.invalidateQueries({ queryKey: ["settings"] }));
    }, 300);
    return () => clearTimeout(saveTimerRef.current);
  }, [tagFilterIds, tagFilterMode, qc]);

  // Save text search on change (debounced)
  useEffect(() => {
    if (!initializedRef.current) return;
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      api.settings.put({
        "ui.textSearch": JSON.stringify({ query: textSearchQuery, mode: textSearchMode }),
      }).then(() => qc.invalidateQueries({ queryKey: ["settings"] }));
    }, 300);
    return () => clearTimeout(saveTimerRef.current);
  }, [textSearchQuery, textSearchMode, qc]);

  // Save last edited event ID
  useEffect(() => {
    if (!initializedRef.current) return;
    const val = eventSheet?.mode === "edit" ? JSON.stringify(eventSheet.id) : null;
    api.settings.put({ "ui.lastEditedEventId": val });
  }, [eventSheet]);

  // Save view mode
  useEffect(() => {
    if (!initializedRef.current) return;
    api.settings.put({ "ui.viewMode": viewMode });
  }, [viewMode]);

  // Save grid width
  useEffect(() => {
    if (!initializedRef.current) return;
    api.settings.put({ "ui.gridWidth": String(gridWidth) });
  }, [gridWidth]);

  // Save view range on change (debounced)
  const handleRangeChange = useCallback((range: ViewRange) => {
    setViewRange(range);
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      api.settings.put({
        "ui.viewRange": JSON.stringify(range),
      }).then(() => qc.invalidateQueries({ queryKey: ["settings"] }));
    }, 500);
  }, [qc]);

  // Save showTagsOnTimeline (debounced)
  useEffect(() => {
    if (!initializedRef.current) return;
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      api.settings.put({
        "ui.showTagsOnTimeline": showTagsOnTimeline ? "true" : "false",
      }).then(() => qc.invalidateQueries({ queryKey: ["settings"] }));
    }, 300);
    return () => clearTimeout(saveTimerRef.current);
  }, [showTagsOnTimeline, qc]);

  // Save highlightDependencies
  useEffect(() => {
    if (!initializedRef.current) return;
    api.settings.put({
      "ui.highlightDependencies": highlightDependencies ? "true" : "false",
    });
  }, [highlightDependencies]);

  const handleExportPdf = useCallback(async () => {
    // Тег/текст фильтр применяется на сервере — запрашиваем уже отфильтрованный набор.
    let events = await api.events.list(undefined, { tagFilterIds, tagFilterMode, textSearchQuery, textSearchMode });
    const tls = qc.getQueryData<TimelineDto[]>(["timelines"]) ?? [];
    const visibleIds = tls.filter((t) => t.visible).map((t) => t.id);
    // Same filtering as dependency "на экране" mode
    events = events.filter((ev) => ev.timelines.some((t) => visibleIds.includes(t.id)));
    if (viewRange) {
      events = events.filter((ev) => {
        const startMs = toDate(ev.startDate).getTime();
        const endMs = toDate(ev.endDate).getTime();
        return startMs <= viewRange.endMs && endMs >= viewRange.startMs;
      });
    }

    // Timeline inline SVG (with pre-fetched icon images as data URLs)
    let timelineSvg: string | undefined;
    const container = document.querySelector<HTMLElement>('[data-pdf-export="timeline-canvas"]');
    const svgEl = container?.querySelector("svg");
    if (svgEl) {
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      // Lock the exported SVG to the exact canvas viewport so content that is
      // panned/zoomed outside the visible area is clipped in the PDF as well.
      const svgW = clone.getAttribute("width") || String(svgEl.getBoundingClientRect().width);
      const svgH = clone.getAttribute("height") || String(svgEl.getBoundingClientRect().height);
      if (!clone.getAttribute("viewBox")) {
        clone.setAttribute("viewBox", `0 0 ${svgW} ${svgH}`);
      }
      clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
      clone.querySelectorAll("foreignObject").forEach((fo) => fo.remove());
      for (const imgEl of Array.from(clone.querySelectorAll("image"))) {
        const href = imgEl.getAttribute("href") || imgEl.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        if (href && !href.startsWith("data:")) {
          try {
            if (new URL(href).origin !== location.origin) continue;
          } catch { continue; }
          try {
            const r = await fetch(href, { credentials: "same-origin" });
            if (r.ok) {
              const blob = await r.blob();
              const dataUrl = await new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.readAsDataURL(blob);
              });
              imgEl.setAttribute("href", dataUrl);
            }
          } catch { /* skip */ }
        }
      }
      timelineSvg = new XMLSerializer().serializeToString(clone);
    }

    const titleMeta: {
      timelines?: string[];
      filters?: string;
      dateRange?: string;
    } = {};
    const visibleNames = tls.filter((t) => t.visible).map((t) => t.name);
    if (visibleNames.length > 0) titleMeta.timelines = visibleNames;
    if (viewRange) {
      const fmt = (ms: number) => { const d = new Date(ms); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`; };
      titleMeta.dateRange = `${fmt(viewRange.startMs)} – ${fmt(viewRange.endMs)}`;
    }
    const filterParts: string[] = [];
    if (tagFilterIds.length > 0) {
      const tagNames = events.flatMap((ev) => ev.tags).filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i).filter((t) => tagFilterIds.includes(t.id)).map((t) => t.name);
      filterParts.push(`Теги (${tagFilterMode === "and" ? "И" : "ИЛИ"}): ${tagNames.join(", ")}`);
    }
    if (textSearchQuery.trim()) {
      filterParts.push(`Поиск: "${textSearchQuery}"`);
    }
    if (filterParts.length > 0) titleMeta.filters = filterParts.join("; ");
    else if (tagFilterIds.length === 0 && !textSearchQuery.trim() && viewRange) {
      titleMeta.filters = "Без фильтров";
    }

    await api.pdfExport.exportPdf(events, tls, visibleIds, timelineSvg, titleMeta);
  }, [qc, viewRange, tagFilterIds, tagFilterMode, textSearchQuery, textSearchMode]);

  const handleExportXlsx = useCallback(() => api.importExport.exportXlsx({
    tagFilterIds: tagFilterIds.length > 0 ? tagFilterIds : undefined,
    tagFilterMode: tagFilterIds.length > 0 ? tagFilterMode : undefined,
    textSearchQuery: textSearchQuery || undefined,
    textSearchMode: textSearchQuery ? textSearchMode : undefined,
  }), [tagFilterIds, tagFilterMode, textSearchQuery, textSearchMode]);

  // Clear all saved UI settings
  const handleClearSettings = useCallback(() => {
    setViewRange(null);
    setTagFilterIds([]);
    setTagFilterMode("or");
    setTextSearchQuery("");
    setTextSearchMode("name");
    setShowTagsOnTimeline(false);
    setHighlightDependencies(true);
    setViewMode("timeline");
    setGridWidth(30);
    api.settings.put({
      "ui.viewRange": null,
      "ui.tagFilters": null,
      "ui.textSearch": null,
      "ui.showTagsOnTimeline": null,
      "ui.highlightDependencies": null,
      "ui.viewMode": null,
      "ui.gridWidth": null,
    }).then(() => qc.invalidateQueries({ queryKey: ["settings"] }));
  }, [qc]);

  const handleRemoveTag = (tagId: number) => {
    setTagFilterIds((prev) => prev.filter((id) => id !== tagId));
  };

  const filterCount = tagFilterIds.length + (textSearchQuery ? 1 : 0);

  if (isMobile) {
    return (
      <div className="mobile-app relative flex h-[100dvh] flex-col overflow-hidden bg-slate-50">
        <MobileTopBar onProfile={() => setProfileOpen(true)} />

        <MobileFilterBar
          tagFilterIds={tagFilterIds}
          tagFilterMode={tagFilterMode}
          textSearchQuery={textSearchQuery}
          onRemoveTag={handleRemoveTag}
          onRemoveTextSearch={() => setTextSearchQuery("")}
          onReset={() => {
            setTagFilterIds([]);
            setTagFilterMode("or");
            setTextSearchQuery("");
            setTextSearchMode("name");
          }}
          onSearch={() => setSearchOpen(true)}
        />

        <main className="relative min-h-0 flex-1 overflow-hidden">
          {viewMode === "timeline" ? (
            <div className="h-full w-full">
              <TimelineCanvas
                tagFilterIds={tagFilterIds}
                tagFilterMode={tagFilterMode}
                textSearchQuery={textSearchQuery}
                textSearchMode={textSearchMode}
                onEventClick={(id) => setEventSheet({ mode: "edit", id })}
                onEmptyClick={(date, timelineId) =>
                  setEventSheet({ mode: "create", initialDate: date, initialTimelineId: timelineId })
                }
                initialRange={viewRange}
                onRangeChange={handleRangeChange}
                highlightDependencies={highlightDependencies}
                compact
              />
            </div>
          ) : (
            <MobileEventList
              tagFilterIds={tagFilterIds}
              tagFilterMode={tagFilterMode}
              textSearchQuery={textSearchQuery}
              textSearchMode={textSearchMode}
              viewRange={viewRange}
              visibleTimelineIds={visibleTimelineIds}
              onEventClick={(id) => setEventSheet({ mode: "edit", id })}
            />
          )}

          <button
            type="button"
            aria-label="Добавить событие"
            onClick={() => setEventSheet({ mode: "create" })}
            className="mobile-fab absolute bottom-4 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-lg shadow-blue-600/30 transition active:scale-95"
          >
            <Plus size={28} strokeWidth={2.4} />
          </button>
        </main>

        <MobileBottomNav
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            setViewMode(mode);
            if (mode !== "grid") setSelectedEventId(null);
          }}
          onSearch={() => setSearchOpen(true)}
          onMore={() => setMoreOpen(true)}
          filterCount={filterCount}
          moreOpen={moreOpen}
        />

        <MobileMoreSheet
          open={moreOpen}
          onOpenChange={setMoreOpen}
          onTimelines={() => setTimelinesOpen(true)}
          onSettings={() => setSettingsOpen(true)}
          onProfile={() => setProfileOpen(true)}
          onExport={handleExportXlsx}
          onExportPdf={handleExportPdf}
        />

        <TimelinesSheet open={timelinesOpen} onOpenChange={setTimelinesOpen} />
        <SettingsSheet
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          savedViewRange={viewRange}
          savedTagFilterIds={tagFilterIds}
          savedTagFilterMode={tagFilterMode}
          textSearchQuery={textSearchQuery}
          textSearchMode={textSearchMode}
          showTagsOnTimeline={showTagsOnTimeline}
          onShowTagsOnTimelineChange={setShowTagsOnTimeline}
          highlightDependencies={highlightDependencies}
          onHighlightDependenciesChange={setHighlightDependencies}
          onClearSettings={handleClearSettings}
        />
        <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
        <TagSearch
          open={searchOpen}
          onOpenChange={setSearchOpen}
          selectedTagIds={tagFilterIds}
          mode={tagFilterMode}
          textSearchQuery={textSearchQuery}
          textSearchMode={textSearchMode}
          onApply={(ids, m, tq, tm) => {
            setTagFilterIds(ids);
            setTagFilterMode(m);
            setTextSearchQuery(tq);
            setTextSearchMode(tm);
          }}
          onReset={() => {
            setTagFilterIds([]);
            setTagFilterMode("or");
            setTextSearchQuery("");
            setTextSearchMode("name");
          }}
        />
        {eventSheet && (
          <EventSheet
            mode={eventSheet.mode}
            eventId={eventSheet.mode === "edit" ? eventSheet.id : undefined}
            initialDate={eventSheet.mode === "create" ? eventSheet.initialDate : undefined}
            initialTimelineId={eventSheet.mode === "create" ? eventSheet.initialTimelineId : undefined}
            onClose={() => setEventSheet(null)}
            onSaveSuccess={(id) => setEventSheet({ mode: "edit", id })}
            onNavigateToEvent={(id) => setEventSheet({ mode: "edit", id })}
            filterState={{ tagFilterIds, tagFilterMode, textSearchQuery, textSearchMode, viewRange, visibleTimelineIds }}
          />
        )}
        <SyncErrorDialog />
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col">
      <TopBar
        onTimelines={() => setTimelinesOpen(true)}
        onAddEvent={() => setEventSheet({ mode: "create" })}
        onSettings={() => setSettingsOpen(true)}
        onSearch={() => setSearchOpen(true)}
        onProfile={() => setProfileOpen(true)}
        onExportPdf={handleExportPdf}
        onExport={handleExportXlsx}
        filterCount={filterCount}
        viewMode={viewMode}
        onViewModeChange={(mode) => { setViewMode(mode); if (mode !== "grid") setSelectedEventId(null); }}
      />
      <FilterBar
        tagFilterIds={tagFilterIds}
        tagFilterMode={tagFilterMode}
        textSearchQuery={textSearchQuery}
        onRemoveTag={handleRemoveTag}
        onRemoveTextSearch={() => setTextSearchQuery("")}
        onReset={() => {
          setTagFilterIds([]);
          setTagFilterMode("or");
          setTextSearchQuery("");
          setTextSearchMode("name");
        }}
        onSearch={() => setSearchOpen(true)}
      />
      {viewMode === "timeline" ? (
        <main className="flex-1 overflow-hidden border border-slate-200 bg-white pb-[10px]">
          <TimelineCanvas
            tagFilterIds={tagFilterIds}
            tagFilterMode={tagFilterMode}
            textSearchQuery={textSearchQuery}
            textSearchMode={textSearchMode}
            onEventClick={(id) => setEventSheet({ mode: "edit", id })}
            onEmptyClick={(date, timelineId) =>
              setEventSheet({ mode: "create", initialDate: date, initialTimelineId: timelineId })
            }
            initialRange={viewRange}
            onRangeChange={handleRangeChange}
            highlightDependencies={highlightDependencies}
          />
        </main>
      ) : (
        <div ref={containerRef} className="flex flex-1 overflow-hidden border border-slate-200 bg-white">
          <div style={{ width: `${gridWidth}%` }} className="shrink-0 overflow-hidden border-r border-slate-200">
            <EventGrid
              tagFilterIds={tagFilterIds}
              tagFilterMode={tagFilterMode}
              textSearchQuery={textSearchQuery}
              textSearchMode={textSearchMode}
              selectedEventId={selectedEventId}
              onSelect={setSelectedEventId}
              onCreateEvent={() => setEventSheet({ mode: "create" })}
            />
          </div>
          <div
            className="w-1.5 shrink-0 cursor-col-resize bg-slate-200 transition-colors hover:bg-blue-400 active:bg-blue-500 touch-none"
            onPointerDown={handleDividerPointerDown}
            onPointerMove={handleDividerPointerMove}
            onPointerUp={handleDividerPointerUp}
          />
          <div className="flex min-w-0 flex-1 overflow-hidden">
            {selectedEventId ? (
              <EventDetailPanel
                key={selectedEventId}
                eventId={selectedEventId}
                onNavigateToEvent={(id) => setSelectedEventId(id)}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-sm text-slate-400">
                Выберите событие из таблицы
              </div>
            )}
          </div>
          <div
            className="w-1.5 shrink-0 cursor-col-resize bg-slate-200 transition-colors hover:bg-blue-400 active:bg-blue-500 touch-none"
            onPointerDown={handleDocDividerPointerDown}
            onPointerMove={handleDocDividerPointerMove}
            onPointerUp={handleDocDividerPointerUp}
          />
          <div style={{ width: docColWidth }} className="shrink-0 overflow-hidden border-l border-slate-200">
            {selectedEventId ? (
              <AttachmentsPanel key={selectedEventId} eventId={selectedEventId} />
            ) : null}
          </div>
        </div>
      )}

      <TimelinesSheet open={timelinesOpen} onOpenChange={setTimelinesOpen} />
      <SettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        savedViewRange={viewRange}
        savedTagFilterIds={tagFilterIds}
        savedTagFilterMode={tagFilterMode}
        textSearchQuery={textSearchQuery}
        textSearchMode={textSearchMode}
        showTagsOnTimeline={showTagsOnTimeline}
        onShowTagsOnTimelineChange={setShowTagsOnTimeline}
        highlightDependencies={highlightDependencies}
        onHighlightDependenciesChange={setHighlightDependencies}
        onClearSettings={handleClearSettings}
      />
      <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
      <TagSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        selectedTagIds={tagFilterIds}
        mode={tagFilterMode}
        textSearchQuery={textSearchQuery}
        textSearchMode={textSearchMode}
        onApply={(ids, m, tq, tm) => {
          setTagFilterIds(ids);
          setTagFilterMode(m);
          setTextSearchQuery(tq);
          setTextSearchMode(tm);
        }}
        onReset={() => {
          setTagFilterIds([]);
          setTagFilterMode("or");
          setTextSearchQuery("");
          setTextSearchMode("name");
        }}
      />
      {eventSheet && (
        <EventSheet
          mode={eventSheet.mode}
          eventId={eventSheet.mode === "edit" ? eventSheet.id : undefined}
          initialDate={eventSheet.mode === "create" ? eventSheet.initialDate : undefined}
          initialTimelineId={eventSheet.mode === "create" ? eventSheet.initialTimelineId : undefined}
          onClose={() => setEventSheet(null)}
          onSaveSuccess={(id) => setEventSheet({ mode: "edit", id })}
          onNavigateToEvent={(id) => setEventSheet({ mode: "edit", id })}
          filterState={{ tagFilterIds, tagFilterMode, textSearchQuery, textSearchMode, viewRange, visibleTimelineIds }}
        />
      )}
      <SyncErrorDialog />
    </div>
  );
}
