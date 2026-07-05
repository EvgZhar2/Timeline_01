import { Loader2, RefreshCw, AlertCircle, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "@/auth/AuthContext";
import { TooltipButton } from "@/components/TooltipButton";
import { onSyncStatusChange, sync, getPendingCount, type SyncStatus } from "@/services/syncService";

export function SyncButton() {
  const { currentDataAreaId } = useAuth();
  const [status, setStatus] = useState<SyncStatus>({ type: "idle" });
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const unsub = onSyncStatusChange(setStatus);
    return unsub;
  }, []);

  useEffect(() => {
    getPendingCount().then(setPending);
    const id = setInterval(() => getPendingCount().then(setPending), 5000);
    return () => clearInterval(id);
  }, []);

  const isSyncing = status.type === "syncing";
  const isError = status.type === "error";
  const isOffline = status.type === "offline";
  const isIdle = status.type === "idle" && pending === 0;

  const handleSync = () => {
    if (currentDataAreaId) sync(currentDataAreaId);
  };

  if (isIdle) return null;

  if (isSyncing) {
    return (
      <div className="group/tooltip relative flex items-center">
        <button type="button" className="rounded-md border border-slate-300 bg-white p-2 text-blue-600 cursor-wait">
          <Loader2 size={20} className="animate-spin" />
        </button>
        <span className="pointer-events-none absolute -top-7 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded bg-slate-800 px-2 py-0.5 text-[10px] text-white opacity-0 shadow transition-opacity group-hover/tooltip:opacity-100 max-lg:hidden">
          {status.progress || "Синхронизация..."}
          <span className="absolute left-1/2 top-full -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
        </span>
      </div>
    );
  }

  if (isOffline) {
    return (
      <div className="group/tooltip relative flex items-center">
        <button type="button" className="rounded-md border border-slate-300 bg-white p-2 text-slate-400 cursor-not-allowed opacity-50" disabled>
          <WifiOff size={20} />
        </button>
        <span className="pointer-events-none absolute -top-7 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded bg-slate-800 px-2 py-0.5 text-[10px] text-white opacity-0 shadow transition-opacity group-hover/tooltip:opacity-100 max-lg:hidden">
          Нет сети
          <span className="absolute left-1/2 top-full -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
        </span>
      </div>
    );
  }

  return (
    <TooltipButton
      label={isError ? "Ошибка синхронизации. Нажмите для повторной попытки." : pending > 0 ? `Синхронизировать (${pending})` : "Синхронизировать"}
      onClick={handleSync}
      className={`relative rounded-md border bg-white p-2 ${isError ? "border-red-300 text-red-600 hover:bg-red-50" : "border-slate-300 text-slate-600 hover:bg-slate-100"}`}
    >
      {isError ? <AlertCircle size={20} /> : <RefreshCw size={20} />}
      {pending > 0 && !isError && (
        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white leading-none">
          {pending > 9 ? "9+" : pending}
        </span>
      )}
    </TooltipButton>
  );
}
