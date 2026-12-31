"use client";

import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import type { Cell, ProjectWeek, Week } from "@/domain/week";
import type { Result } from "@/server/action";
import { WeekCell } from "./week-cell";
import { cellName, ProjectName } from "./week-words";
import styles from "./week-grid.module.css";

type Props = {
  week: Week;
  today: string;
  currency: string;
  showMoney: boolean;
  onOpen: (row: ProjectWeek, cell: Cell) => void;
  onType: (row: ProjectWeek, cell: Cell, minutes: number) => Promise<Result<unknown>> | null;
  onProblem: (words: string | null) => void;
};

/** The week on a wide screen: a row for each project and a cell for each day. */
export function WeekTable({ week, today, currency, showMoney, onOpen, onType, onProblem }: Props) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">Project</th>
          {week.days.map(({ date }) => (
            <th key={date} scope="col" aria-current={date === today ? "date" : undefined}>
              {formatDate(date, "weekday")} {Number(date.slice(8))}
            </th>
          ))}
          <th scope="col">Total</th>
          {showMoney ? <th scope="col">Amount</th> : null}
        </tr>
      </thead>
      <tbody>
        {week.rows.map((row, at) => (
          <tr key={row.projectId}>
            <th scope="row">
              <ProjectName row={row} />
            </th>
            {row.cells.map((cell, column) => (
              <td key={cell.date} className={cell.date === today ? styles.today : undefined}>
                {cell.minutes || cell.date <= today ? (
                  <WeekCell
                    cell={cell}
                    name={cellName(row, cell.date)}
                    row={at}
                    column={column}
                    onOpen={() => onOpen(row, cell)}
                    onType={(minutes) => onType(row, cell, minutes)}
                    onProblem={onProblem}
                  />
                ) : null}
              </td>
            ))}
            <td className={styles.total}>{formatMinutes(row.minutes)}</td>
            {showMoney ? <td className={styles.total}>{formatMoney(row.cents, currency)}</td> : null}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">All projects</th>
          {week.days.map(({ date, minutes }) => (
            <td key={date} className={date === today ? styles.today : undefined}>
              {minutes ? formatMinutes(minutes) : ""}
            </td>
          ))}
          <td>{formatMinutes(week.minutes)}</td>
          {showMoney ? <td>{formatMoney(week.cents, currency)}</td> : null}
        </tr>
      </tfoot>
    </table>
  );
}
