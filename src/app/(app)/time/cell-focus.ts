const STEPS: Record<string, [row: number, column: number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

const cellsOf = (from: HTMLElement) => [
  ...(from.closest("table")?.querySelectorAll<HTMLElement>("[data-row][data-column]") ?? []),
];

/** The cell an arrow key goes to, skipping days that take no time yet. Null for any other key. */
export function cellAt(from: HTMLElement, key: string): HTMLElement | null {
  const step = STEPS[key];
  if (!step) return null;
  const cells = cellsOf(from);
  const rows = Math.max(...cells.map((cell) => Number(cell.dataset.row)));
  let [row, column] = [Number(from.dataset.row) + step[0], Number(from.dataset.column) + step[1]];
  for (; row >= 0 && row <= rows && column >= 0 && column < 7; row += step[0], column += step[1]) {
    const found = cells.find((cell) => cell.dataset.row === String(row) && cell.dataset.column === String(column));
    if (found) return found;
  }
  return null;
}

/** The next or the previous cell, reading along the rows. */
export function nextCell(from: HTMLElement, by: 1 | -1): HTMLElement | null {
  const cells = cellsOf(from);
  return cells[cells.indexOf(from) + by] ?? null;
}
