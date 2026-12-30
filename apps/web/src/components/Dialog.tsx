import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { X } from "lucide-react";
import { TooltipButton } from "@/components/TooltipButton";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

export function Dialog({ open, onOpenChange, title, children, footer, className }: DialogProps) {
  const location = useLocation();
  const isMobile = location.pathname === "/m" || location.pathname.startsWith("/m/");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  if (isMobile) {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center">
        <div
          className="fixed inset-0 bg-black/50"
          onClick={() => onOpenChange(false)}
          aria-hidden
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="mobile-sheet-panel relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl"
        >
          <div className="flex shrink-0 justify-center pb-1 pt-2.5">
            <span className="h-1.5 w-10 rounded-full bg-slate-300" />
          </div>
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 pb-3 pt-1">
            <h2 className="min-w-0 truncate text-lg font-semibold text-slate-900">{title}</h2>
            <button
              type="button"
              aria-label="Закрыть"
              onClick={() => onOpenChange(false)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 active:bg-slate-200"
            >
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
          {footer && (
            <div className="shrink-0 border-t border-slate-200 bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
              {footer}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        className="fixed inset-0 bg-black/40"
        onClick={() => onOpenChange(false)}
        aria-hidden
      />
      <div
        className={`relative z-10 mx-4 w-full max-w-lg rounded-lg bg-white shadow-xl ${className ?? ""}`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <TooltipButton
            label="Закрыть"
            onClick={() => onOpenChange(false)}
            className="rounded p-1 text-slate-500 hover:bg-slate-100"
          >
            <X size={16} />
          </TooltipButton>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
        {footer && (
          <div className="border-t border-slate-200 px-4 py-3">{footer}</div>
        )}
      </div>
    </div>
  );
}
