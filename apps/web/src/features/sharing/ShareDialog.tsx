import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/api/client";
import { Dialog } from "@/components/Dialog";
import { Check, Loader2, UserPlus, X } from "lucide-react";
import { TooltipButton } from "@/components/TooltipButton";

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  areaId: number;
  areaName: string;
}

interface PermissionFlags {
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}

export function ShareDialog({ open, onOpenChange, areaId, areaName }: ShareDialogProps) {
  const qc = useQueryClient();
  const [login, setLogin] = useState("");
  const [perms, setPerms] = useState<PermissionFlags>({
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  });
  const [shareError, setShareError] = useState("");
  const [shareSuccess, setShareSuccess] = useState(false);

  const incoming = useQuery({
    queryKey: ["sharing", "incoming"],
    queryFn: () => api.sharing.incomingRequests(),
    enabled: open,
  });

  const shareMut = useMutation({
    mutationFn: (body: { userLogin: string } & Partial<PermissionFlags>) =>
      api.sharing.shareDirect(areaId, body),
    onSuccess: () => {
      setShareSuccess(true);
      setShareError("");
      setLogin("");
      setPerms({ canRead: true, canCreate: false, canUpdate: false, canDelete: false });
      setTimeout(() => setShareSuccess(false), 3000);
      qc.invalidateQueries({ queryKey: ["sharing"] });
    },
    onError: (err: Error) => {
      setShareError(err.message);
    },
  });

  const approveMut = useMutation({
    mutationFn: (requestId: number) => api.sharing.approveRequest(requestId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sharing", "incoming"] });
    },
  });

  const rejectMut = useMutation({
    mutationFn: (requestId: number) => api.sharing.rejectRequest(requestId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sharing", "incoming"] });
    },
  });

  const togglePerm = (key: keyof PermissionFlags) => {
    setPerms((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleShare = () => {
    if (!login.trim()) {
      setShareError("Введите логин пользователя");
      return;
    }
    shareMut.mutate({ userLogin: login.trim(), ...perms });
  };

  const pendingRequests = incoming.data?.filter((r) => r.status === "pending") ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={`Доступ к области «${areaName}»`}>
      <div className="space-y-6">
        <div>
          <h3 className="mb-2 text-sm font-medium text-slate-700">Предоставить доступ</h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={login}
              onChange={(e) => { setLogin(e.target.value); setShareError(""); }}
              placeholder="Логин пользователя"
              className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={handleShare}
              disabled={shareMut.isPending}
              className="flex items-center gap-1 rounded-md bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {shareMut.isPending ? <Loader2 className="animate-spin" size={16} /> : <UserPlus size={16} />}
              Поделиться
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-3">
            {(["canRead", "canCreate", "canUpdate", "canDelete"] as const).map((key) => (
              <label key={key} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={perms[key]}
                  onChange={() => togglePerm(key)}
                  className="rounded"
                  disabled={key === "canRead"}
                />
                {key === "canRead" ? "Чтение" : key === "canCreate" ? "Создание" : key === "canUpdate" ? "Изменение" : "Удаление"}
              </label>
            ))}
          </div>

          {shareError && <p className="mt-2 text-sm text-red-600">{shareError}</p>}
          {shareSuccess && <p className="mt-2 text-sm text-green-600">Доступ предоставлен</p>}
        </div>

        {pendingRequests.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-medium text-slate-700">Входящие запросы</h3>
            <ul className="space-y-2">
              {pendingRequests.map((req) => (
                <li key={req.id} className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
                  <div>
                    <span className="font-medium">{req.requesterLogin}</span>
                    <span className="ml-2 text-slate-500">хочет доступ к «{req.areaName}»</span>
                  </div>
                  <div className="flex gap-1">
                    <TooltipButton
                      label="Одобрить"
                      onClick={() => approveMut.mutate(req.id)}
                      disabled={approveMut.isPending}
                      className="rounded p-1 text-green-600 hover:bg-green-50 disabled:opacity-50"
                    >
                      <Check size={18} />
                    </TooltipButton>
                    <TooltipButton
                      label="Отклонить"
                      onClick={() => rejectMut.mutate(req.id)}
                      disabled={rejectMut.isPending}
                      className="rounded p-1 text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      <X size={18} />
                    </TooltipButton>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {incoming.data && pendingRequests.length === 0 && (
          <p className="text-sm text-slate-500">Нет входящих запросов.</p>
        )}
      </div>
    </Dialog>
  );
}
