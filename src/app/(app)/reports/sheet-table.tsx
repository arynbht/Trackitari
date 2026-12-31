import type { Route } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { sayCell, type Cell, type Row, type Sheet } from "@/domain/sheet";
import styles from "./sheet-table.module.css";

const FIGURES = ["hours", "money", "share"];

/** A report's figures: a table on a laptop, and on a phone rows that read from top to bottom. */
export function SheetTable({ sheet }: { sheet: Sheet }) {
  const { columns, sections, total } = sheet;
  return (
    <table className={`${styles.sheet} ${columns.length > 9 ? styles.wide : ""}`}>
      <caption className="visually-hidden">{sheet.title}</caption>
      <thead>
        <tr>
          {columns.map(({ name, kind }) => (
            <th key={name} scope="col" className={FIGURES.includes(kind) ? styles.figure : undefined}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      {sections.map(({ group, detail, rows, total: sum }, i) => (
        <tbody key={i}>
          {group.some(Boolean) ? (
            <tr className={styles.group}>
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
            <tr className={styles.total}>
              <Cells sheet={sheet} cells={sum} />
            </tr>
          ) : null}
        </tbody>
      ))}
      {total ? (
        <tfoot>
          <tr className={styles.total}>
            <Cells sheet={sheet} cells={total} />
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}

function Cells({ sheet, cells, row }: { sheet: Sheet; cells: Cell[]; row?: Row }) {
  return sheet.columns.map(({ name, kind }, i) => {
    const said = sayCell(cells[i], kind, sheet.currency);
    if (!i) {
      return (
        <th key={name} scope="row">
          <span className={styles.first}>
            {row?.color ? <i style={{ background: `var(--${row.color})` }} /> : null}
            {row?.href ? <Link href={row.href as Route}>{said}</Link> : said}
          </span>
        </th>
      );
    }
    const isFigure = FIGURES.includes(kind);
    return (
      <td key={name} className={isFigure ? styles.figure : styles.words}>
        {said ? (
          <Fragment>
            {isFigure ? <span className={styles.label}>{name}</span> : null}
            <span>{said}</span>
          </Fragment>
        ) : null}
      </td>
    );
  });
}
