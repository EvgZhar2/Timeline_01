import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, Trash2, X } from "lucide-react";
import { useAuth } from "@/auth/AuthContext";
import { offlineDb } from "@/db/offlineDb";
import { onSyncStatusChange, sync, removeFromQueue, getPendingCount, type SyncStatus } from "@/services/syncService";
import { TooltipButton } from "@/components/TooltipButton";

export function SyncErrorDialog() {
  const { currentDataAreaId } = useAuth();
  const [status, setStatus] = useState<SyncStatus>({ type: "idle" });
  const [open, setOpen] = useState(false);
  const [failedEntries, setFailedEntries] = useState<{ id: number; entityType: string; operation: string; errorMessage: string | null }[]>([]);

  useEffect(() => {
    const unsub = onSyncStatusChange((s) => {
      setStatus(s);
      if (s.type === "error") {
        setOpen(true);
        loadFailed();
      }
    });
    return unsub;
  }, []);

  const loadFailed = async () => {
    const items = await offlineDb.syncQueue
      .where("status")
      .equals("failed")
      .toArray();
    setFailedEntries(items.map((i: { id: number; entityType: string; operation: string; errorMessage: string | null }) => ({ id: i.id, entityType: i.entityType, operation: i.operation, errorMessage: i.errorMessage })));
  };

  const handleRemove = async (id: number) => {
    await removeFromQueue(id);
    await loadFailed();
    const cnt = await getPendingCount();
    if (cnt === 0) setOpen(false);
  };

  const handleRetry = () => {
    if (currentDataAreaId) sync(currentDataAreaId);
    setOpen(false);
  };

  if (!open) return null;

  if (status.type !== "error" && failedEntries.length === 0) return null;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setOpen(false)} />
      <div className="fixed left-1/2 top-24 z-50 w-[480px] max-w-[90vw] -translate-x-1/2 rounded-lg border border-red-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-red-100 px-4 py-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-red-700">
            <AlertTriangle size={18} />
            Ошибка синхронизации
          </h2>
          <TooltipButton label="Закрыть" onClick={() => setOpen(false)} className="rounded p-1 text-slate-500 hover:bg-slate-100">
            <X size={16} />
          </TooltipButton>
        </div>

        <div className="space-y-3 p-4">
          <p className="text-sm text-slate-600">
            {status.type === "error" ? status.message : "Некоторые изменения не удалось синхронизировать."}
          </p>

          {failedEntries.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500">Проблемные изменения:</p>
              {failedEntries.map((entry) => (
                <div key={entry.id} className="flex items-start gap-2 rounded border border-red-100 bg-red-50 p-2 text-xs">
                  <div className="flex-1">
                    <span className="font-medium text-red-700">{entry.entityType}</span> ({entry.operation})
                    {entry.errorMessage && <p className="mt-0.5 text-red-500">{entry.errorMessage}</p>}
                  </div>
                  <TooltipButton label="Удалить изменение" onClick={() => handleRemove(entry.id)} className="shrink-0 rounded border border-red-200 p-1 text-red-500 hover:bg-red-100">
                    <Trash2 size={14} />
                  </TooltipButton>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-red-100 px-4 py-3">
          <TooltipButton label="Повторить синхронизацию" onClick={handleRetry} className="flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700">
            <RefreshCw size={14} />
            Повторить
          </TooltipButton>
          <TooltipButton label="Закрыть" onClick={() => setOpen(false)} className="rounded border px-3 py-1.5 text-sm">
            Закрыть
          </TooltipButton>
        </div>
      </div>
    </>
  );
}
