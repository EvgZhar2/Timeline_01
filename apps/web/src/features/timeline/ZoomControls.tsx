import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";

interface ZoomControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onScrollBack: () => void;
  onScrollForward: () => void;
  zoomInDisabled?: boolean;
  zoomOutDisabled?: boolean;
}

const btn =
  "flex items-center justify-center w-10 h-10 rounded-full bg-white border border-slate-200 shadow-sm text-slate-600 hover:bg-slate-50 hover:shadow-md hover:scale-105 cursor-pointer select-none transition-all duration-200 ease-out";
const btnDisabled =
  "flex items-center justify-center w-10 h-10 rounded-full bg-white border border-slate-200 shadow-sm text-slate-300 cursor-not-allowed select-none opacity-50";

export function ZoomControls({ onZoomIn, onZoomOut, onScrollBack, onScrollForward, zoomInDisabled, zoomOutDisabled }: ZoomControlsProps) {
  return (
    <div className="zoom-controls absolute bottom-6 right-6 grid grid-cols-3 gap-[2.94px]">
      <div />
      <button
        type="button"
        className={zoomInDisabled ? btnDisabled : btn}
        onClick={(e) => { e.stopPropagation(); if (!zoomInDisabled) onZoomIn(); }}
        title="Приблизить"
        disabled={zoomInDisabled}
      >
        <ZoomIn size={18} />
      </button>
      <div />
      <button
        type="button"
        className={btn}
        onClick={(e) => { e.stopPropagation(); onScrollBack(); }}
        title="Назад"
      >
        <ChevronLeft size={18} />
      </button>
      <div />
      <button
        type="button"
        className={btn}
        onClick={(e) => { e.stopPropagation(); onScrollForward(); }}
        title="Вперёд"
      >
        <ChevronRight size={18} />
      </button>
      <div />
      <button
        type="button"
        className={zoomOutDisabled ? btnDisabled : btn}
        onClick={(e) => { e.stopPropagation(); if (!zoomOutDisabled) onZoomOut(); }}
        title="Отдалить"
        disabled={zoomOutDisabled}
      >
        <ZoomOut size={18} />
      </button>
      <div />
    </div>
  );
}
