import { isFigure, sayCell, type Cell, type Row, type Sheet } from "@/domain/sheet";
import { Link } from "@/ui/link";
import s from "./sheet-table.module.css";

/** A report's figures: a table on a laptop, and on a phone rows that read from top to bottom. */
export function SheetTable({ sheet }: { sheet: Sheet }) {
  const { columns, sections, total } = sheet;
  return (
    <table className={s.sheet}>
      <caption className="visually-hidden">{sheet.title}</caption>
      <thead>
        <tr>
          {columns.map(({ name, kind }) => (
            <th key={name} scope="col" className={isFigure(kind) ? s.figure : undefined}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      {sections.map(({ group, detail, rows, total: sum }, i) => (
        <tbody key={i}>
          {group.some(Boolean) ? (
            <tr className={s.group}>
              <th scope="rowgroup" colSpan={columns.length}>
                {group.filter(Boolean).join(", ")}
                {detail ? <small>{detail}</small> : null}
              </th>
            </tr>
          ) : null}
          {rows.map((row) => (
            <tr key={row.key}>
              <Cells sheet={sheet} cells={row.cells} row={row} />
            </tr>
          ))}
          {sum && rows.length > 1 ? (
            <tr className={s.total}>
              <Cells sheet={sheet} cells={sum} />
            </tr>
          ) : null}
        </tbody>
      ))}
      {total ? (
        <tfoot>
          <tr className={s.total}>
            <Cells sheet={sheet} cells={total} />
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}

function Cells({ sheet, cells, row }: { sheet: Sheet; cells: Cell[]; row?: Row }) {
  return sheet.columns.map(({ name, kind }, i) => {
    const said = sayCell(cells[i], kind, sheet);
    if (!i) {
      return (
        <th key={name} scope="row">
          <span className={s.first}>
            {row?.color ? <i style={{ background: `var(--${row.color})` }} /> : null}
            {row?.href ? <Link href={row.href}>{said}</Link> : said}
          </span>
        </th>
      );
    }
    const figure = isFigure(kind);
    return (
      <td key={name} className={figure ? s.figure : s.words}>
        {said ? (
          <>
            {figure ? <span className={s.label}>{name}</span> : null}
            <span>{said}</span>
          </>
        ) : null}
      </td>
    );
  });
}
