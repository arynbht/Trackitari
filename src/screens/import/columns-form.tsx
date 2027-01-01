import type { ColumnsOf } from "@/domain/columns";
import { SelectField } from "@/ui/field";
import s from "./import.module.css";

type Props<F extends string> = {
  /** Each field and what to call it, in the order to ask. */
  fields: Record<F, string>;
  header: string[];
  columns: ColumnsOf<F>;
  onChange: (columns: ColumnsOf<F>) => void;
  /** What still has to be chosen. */
  missing: string | null;
};

/** Which column of the file is what. Guessed from the headings, and open when a guess isn't enough. */
export function ColumnsForm<F extends string>({ fields, header, columns, onChange, missing }: Props<F>) {
  return (
    <details className={s.columns} open={missing !== null || undefined}>
      <summary>Which column is what</summary>
      {missing ? <p role="status">{missing}</p> : null}
      <div className={s.names}>
        {(Object.entries(fields) as [F, string][]).map(([field, label]) => (
          <SelectField
            key={field}
            label={label}
            value={columns[field] ?? ""}
            onChange={({ target: { value } }) => {
              const others = Object.entries(columns).filter(([name]) => name !== field);
              const chosen = value === "" ? [] : [[field, Number(value)]];
              onChange(Object.fromEntries([...others, ...chosen]) as ColumnsOf<F>);
            }}
          >
            <option value="">Not in this file</option>
            {header.map((heading, index) => (
              <option key={index} value={index}>
                {heading.trim() || `Column ${index + 1}`}
              </option>
            ))}
          </SelectField>
        ))}
      </div>
    </details>
  );
}
