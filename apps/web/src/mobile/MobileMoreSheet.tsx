import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  FileDown,
  FileText,
  Layers,
  Loader2,
  Settings,
  Shield,
  User,
} from "lucide-react";
import { Sheet } from "@/components/Sheet";
import { useAuth } from "@/auth/AuthContext";

interface MobileMoreSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTimelines: () => void;
  onSettings: () => void;
  onProfile: () => void;
  onExport: () => Promise<void>;
  onExportPdf: () => Promise<void>;
}

function MenuRow({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-medium text-slate-800 transition active:bg-slate-100 disabled:opacity-50"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
        {icon}
      </span>
      {label}
    </button>
  );
}

export function MobileMoreSheet({
  open,
  onOpenChange,
  onTimelines,
  onSettings,
  onProfile,
  onExport,
  onExportPdf,
}: MobileMoreSheetProps) {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [busy, setBusy] = useState<"xlsx" | "pdf" | null>(null);

  const handleExport = async () => {
    setBusy("xlsx");
    try {
      await onExport();
    } catch (err) {
      alert("Ошибка экспорта: " + (err instanceof Error ? err.message : "Неизвестная ошибка"));
    } finally {
      setBusy(null);
    }
  };

  const handleExportPdf = async () => {
    setBusy("pdf");
    try {
      await onExportPdf();
    } catch (err) {
      alert("Ошибка экспорта PDF: " + (err instanceof Error ? err.message : "Неизвестная ошибка"));
    } finally {
      setBusy(null);
    }
  };

  const closeAnd = (fn: () => void) => () => {
    onOpenChange(false);
    fn();
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Ещё">
      <div className="-mx-1 space-y-0.5">
        <MenuRow icon={<Layers size={19} />} label="Временные шкалы" onClick={closeAnd(onTimelines)} />
        <MenuRow icon={<Settings size={19} />} label="Настройки" onClick={closeAnd(onSettings)} />
        <MenuRow icon={<User size={19} />} label="Личный кабинет" onClick={closeAnd(onProfile)} />

        <div className="my-2 border-t border-slate-100" />

        <MenuRow
          icon={busy === "xlsx" ? <Loader2 size={19} className="animate-spin" /> : <FileDown size={19} />}
          label="Экспорт в Excel"
          onClick={handleExport}
          disabled={busy !== null}
        />
        <MenuRow
          icon={busy === "pdf" ? <Loader2 size={19} className="animate-spin" /> : <FileText size={19} />}
          label="Экспорт в PDF"
          onClick={handleExportPdf}
          disabled={busy !== null}
        />

        {isAdmin && (
          <>
            <div className="my-2 border-t border-slate-100" />
            <MenuRow
              icon={<Shield size={19} />}
              label="Администрирование"
              onClick={closeAnd(() => navigate("/admin"))}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}
