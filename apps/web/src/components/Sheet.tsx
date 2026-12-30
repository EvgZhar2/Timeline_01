import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";
import { TooltipButton } from "@/components/TooltipButton";

interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side?: "left" | "right";
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

export function Sheet({
  open,
  onOpenChange,
  side = "left",
  title,
  children,
  footer,
  className,
}: SheetProps) {
  const location = useLocation();
  const isMobile = location.pathname === "/m" || location.pathname.startsWith("/m/");
  const [dragY, setDragY] = useState(0);
  const dragStartRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setDragY(0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;

  if (isMobile) {
    const onTouchStart = (e: React.TouchEvent) => {
      dragStartRef.current = e.touches[0].clientY;
    };
    const onTouchMove = (e: React.TouchEvent) => {
      if (dragStartRef.current === null) return;
      const dy = e.touches[0].clientY - dragStartRef.current;
      if (dy > 0) setDragY(dy);
    };
    const onTouchEnd = () => {
      if (dragY > 90) {
        onOpenChange(false);
      }
      dragStartRef.current = null;
      setDragY(0);
    };

    return (
      <>
        <div
          className="mobile-sheet-backdrop fixed inset-0 z-40 bg-black/50"
          onClick={() => onOpenChange(false)}
          aria-hidden
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="mobile-sheet-panel fixed bottom-0 left-0 right-0 z-50 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl"
          style={dragY > 0 ? { transform: `translateY(${dragY}px)`, transition: "none" } : undefined}
        >
          <div
            className="mobile-sheet-handle flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-2.5"
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
          >
            <span className="h-1.5 w-10 rounded-full bg-slate-300" />
          </div>

          <div className="mobile-sheet-header flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 pb-3 pt-1">
            <h2 className="mobile-sheet-title min-w-0 truncate text-lg font-semibold text-slate-900">{title}</h2>
            <button
              type="button"
              aria-label="Закрыть"
              onClick={() => onOpenChange(false)}
              className="mobile-sheet-close flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 active:bg-slate-200"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mobile-sheet-body flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
          {footer && (
            <div className="mobile-sheet-footer shrink-0 border-t border-slate-200 bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
              {footer}
            </div>
          )}
        </aside>
      </>
    );
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40"
        onClick={() => onOpenChange(false)}
        aria-hidden
      />
      <aside
        className={cn(
          "fixed top-0 z-50 flex h-full w-[456px] max-w-[90vw] flex-col bg-white shadow-xl",
          side === "left" ? "left-0" : "right-0",
          className,
        )}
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
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
        {footer && (
          <div className="border-t border-slate-200 px-4 py-3">{footer}</div>
        )}
      </aside>
    </>
  );
}
