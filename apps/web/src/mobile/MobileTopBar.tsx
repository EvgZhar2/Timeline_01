import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { useAuth } from "@/auth/AuthContext";
import { api } from "@/api/client";
import { SyncButton } from "@/features/sync/SyncButton";

interface MobileTopBarProps {
  onProfile: () => void;
}

export function MobileTopBar({ onProfile }: MobileTopBarProps) {
  const { user, settings, currentDataAreaId, setCurrentDataAreaId } = useAuth();
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const handleAreaChange = async (areaId: number) => {
    try {
      await api.auth.putSettings({ currentDataAreaId: areaId });
      setCurrentDataAreaId(areaId);
    } catch {
      /* ignore */
    }
  };

  const initials = user
    ? ((user.firstName?.[0] ?? "") + (user.lastName?.[0] ?? "")).toUpperCase() || user.login[0].toUpperCase()
    : "?";
  const currentArea = settings?.availableAreas.find((a) => a.id === currentDataAreaId);
  const areas = settings?.availableAreas ?? [];

  return (
    <header className="mobile-topbar shrink-0 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="flex min-h-14 items-center gap-2 px-4 pb-2 pt-[calc(env(safe-area-inset-top)+8px)]">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-blue-600">Timeline</div>
          {areas.length > 1 ? (
            <select
              aria-label="Область данных"
              value={currentDataAreaId ?? ""}
              onChange={(e) => handleAreaChange(Number(e.target.value))}
              className="mobile-area-select -ml-1 max-w-full truncate rounded-lg bg-transparent py-0.5 text-[15px] font-semibold text-slate-900 outline-none focus:bg-slate-100"
            >
              {areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="truncate text-[15px] font-semibold leading-tight text-slate-900">
              {currentArea?.name ?? "История в таймлайне"}
            </div>
          )}
        </div>

        <SyncButton />

        <button
          type="button"
          onClick={onProfile}
          aria-label="Личный кабинет"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white shadow-sm active:scale-95"
        >
          {initials}
        </button>
      </div>

      {!online && (
        <div className="flex items-center justify-center gap-1.5 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
          <WifiOff size={14} />
          Нет сети — изменения сохранятся на устройстве
        </div>
      )}
    </header>
  );
}
