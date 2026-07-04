import { formatCenturyYear, formatDisplay, toDate } from "@timeline/shared";

export interface ViewRange {
  startMs: number;
  endMs: number;
}

export function computeInitialRange(
  eventDates: { start: string; end: string }[],
): ViewRange {
  const now = Date.now();
  const hundredYears = 100 * 365.25 * 24 * 60 * 60 * 1000;

  if (eventDates.length === 0) {
    return { startMs: now - hundredYears, endMs: now + hundredYears };
  }
  if (eventDates.length === 1) {
    const d = toDate(eventDates[0].start).getTime();
    return { startMs: d - hundredYears, endMs: d + hundredYears };
  }
  let min = Infinity;
  let max = -Infinity;
  for (const e of eventDates) {
    min = Math.min(min, toDate(e.start).getTime());
    max = Math.max(max, toDate(e.end).getTime());
  }
  const pad = (max - min) * 0.05 || hundredYears / 10;
  return { startMs: min - pad, endMs: max + pad };
}

export function xForTime(ms: number, range: ViewRange, width: number): number {
  const span = range.endMs - range.startMs || 1;
  return ((ms - range.startMs) / span) * width;
}

export function timeForX(x: number, range: ViewRange, width: number): number {
  const span = range.endMs - range.startMs || 1;
  return range.startMs + (x / width) * span;
}

export function formatTick(ms: number, stepMs: number): string {
  const yearMs = 365.25 * 24 * 60 * 60 * 1000;
  const monthMs = 30 * 24 * 60 * 60 * 1000;

  if (stepMs >= yearMs * 0.9) {
    const d = new Date(ms);
    return formatCenturyYear(d.getUTCFullYear()) ?? `${d.getUTCFullYear()}`;
  }

  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;

  if (stepMs >= monthMs * 0.9) {
    return `${String(month).padStart(2, "0")}.${year}`;
  }

  const day = d.getUTCDate();
  const yStr = year < 0 ? "-" + String(-year).padStart(4, "0") : String(year).padStart(4, "0");
  const iso = `${yStr}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  try {
    return formatDisplay(iso);
  } catch {
    return iso;
  }
}

export function computeStepMs(range: ViewRange): number {
  const spanMs = range.endMs - range.startMs;
  const dayMs = 24 * 60 * 60 * 1000;
  const yearMs = 365.25 * dayMs;
  const monthMs = 30 * dayMs;
  const spanYears = spanMs / yearMs;

  if (spanYears > 10000) return 1000 * yearMs;
  if (spanYears > 5000) return 500 * yearMs;
  if (spanYears > 2000) return 200 * yearMs;
  if (spanYears > 1000) return 100 * yearMs;
  if (spanYears > 500) return 50 * yearMs;
  if (spanYears > 200) return 20 * yearMs;
  if (spanYears > 100) return 10 * yearMs;
  if (spanYears > 50) return 5 * yearMs;
  if (spanYears > 20) return 2 * yearMs;
  if (spanYears > 10) return 1 * yearMs;
  if (spanYears > 5) return 6 * monthMs;
  if (spanYears > 2) return 3 * monthMs;
  return 1 * monthMs;
}

export function computeMinSpanMs(minScaleMonths: number): number {
  const dayMs = 24 * 60 * 60 * 1000;
  const yearMs = 365.25 * dayMs;

  if (minScaleMonths <= 1) return 1 * yearMs;
  if (minScaleMonths <= 3) return 2 * yearMs;
  if (minScaleMonths <= 6) return 5 * yearMs;
  return 10 * yearMs;
}

export function generateTicks(range: ViewRange, width: number): { x: number; label: string }[] {
  const stepMs = computeStepMs(range);
  const dayMs = 24 * 60 * 60 * 1000;
  const yearMs = 365.25 * dayMs;
  const monthMs = 30 * dayMs;

  const ticks: { x: number; label: string }[] = [];

  if (stepMs >= monthMs * 0.9 && stepMs < yearMs * 0.9) {
    const d = new Date(range.startMs);
    d.setUTCDate(1);
    d.setUTCHours(0, 0, 0, 0);
    const stepMonths = Math.round(stepMs / monthMs);
    const current = new Date(d);
    while (current.getTime() <= range.endMs) {
      const ms = current.getTime();
      if (ms >= range.startMs) {
        ticks.push({ x: xForTime(ms, range, width), label: formatTick(ms, stepMs) });
      }
      current.setUTCMonth(current.getUTCMonth() + stepMonths);
    }
  } else {
    let t = Math.ceil(range.startMs / stepMs) * stepMs;
    while (t <= range.endMs) {
      ticks.push({ x: xForTime(t, range, width), label: formatTick(t, stepMs) });
      t += stepMs;
    }
  }

  return ticks;
}
