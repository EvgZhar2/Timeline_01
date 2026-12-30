export interface LabelItem {
  id: number;
  x: number;
  text: string;
  row: number;
}

export const LABEL_ROW_HEIGHT = 18;
const CHAR_WIDTH = 7;

export function labelWidth(text: string): number {
  return text.length * CHAR_WIDTH + 8;
}

export function layoutLabels(
  items: { id: number; x: number; text: string }[],
  options?: { centered?: boolean },
): LabelItem[] {
  const centered = options?.centered ?? false;
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const rows: { endX: number }[] = [];
  const result: LabelItem[] = [];

  for (const item of sorted) {
    const width = labelWidth(item.text);
    const left = centered ? item.x - width / 2 : item.x;
    const right = centered ? item.x + width / 2 : item.x + width;
    let row = 0;
    for (; row < rows.length; row++) {
      if (left >= rows[row].endX + 4) break;
    }
    if (row === rows.length) rows.push({ endX: 0 });
    rows[row].endX = right;
    result.push({ ...item, row });
  }
  return result;
}

export function labelY(row: number, baseY: number): number {
  return baseY - 24 - row * LABEL_ROW_HEIGHT;
}
