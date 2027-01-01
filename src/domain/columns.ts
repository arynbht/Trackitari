/** Which column of a file holds what. A field the file doesn't have is left out. */
export type ColumnsOf<F extends string> = Partial<Record<F, number>>;

/** Finds each field by the headings it goes by, the one to prefer first. */
export function guessFrom<F extends string>(headings: Record<F, string[]>, header: string[]): ColumnsOf<F> {
  const there = header.map((heading) => heading.trim().toLowerCase());
  const columns: ColumnsOf<F> = {};
  for (const [field, names] of Object.entries(headings) as [F, string[]][]) {
    const name = names.find((heading) => there.includes(heading));
    if (name) columns[field] = there.indexOf(name);
  }
  return columns;
}

export const cellOf = <F extends string>(record: string[], columns: ColumnsOf<F>, field: F): string =>
  record[columns[field] ?? -1]?.trim() ?? "";
