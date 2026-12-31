import styles from "./frame.module.css";

type Props = {
  about: string[];
  /** The part of the address that says which report and which time. */
  query: string;
};

/** What stands under a report: how it was counted, and the files. */
export function ReportFoot({ about, query }: Props) {
  return (
    <div className={styles.foot}>
      <p className={styles.about}>{about.join(" ")}</p>
      <p className={styles.files}>
        <a href={`/reports/export?${query}`} download>
          Download as CSV
        </a>
        <a href={`/reports/export?${query}&format=pdf`} download>
          Download as PDF
        </a>
      </p>
    </div>
  );
}
