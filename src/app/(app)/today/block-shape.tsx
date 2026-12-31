import type { CSSProperties } from "react";
import { blockAmount, type Placed } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { formatClock, formatMinutes } from "@/domain/time";
import styles from "./day-view.module.css";

type Props = { block: Placed; currency: string; commits: number[]; style: CSSProperties; onOpen: () => void };

/** One stretch of the day. Logged time is a button that opens it. */
export function BlockShape({ block, currency, commits, style, onOpen }: Props) {
  const inside = (
    <>
      <Words block={block} currency={currency} />
      {commits.map((m, i) => (
        <i key={`${m}-${i}`} style={{ left: `${((m - block.from) / (block.to - block.from)) * 100}%` }} />
      ))}
    </>
  );
  const className = `${styles.block} ${styles[block.kind] ?? ""}`;
  if (block.kind === "missing" || block.kind === "planned") {
    return (
      <div className={className} style={style} data-block={block.id}>
        {inside}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={className}
      style={{ ...style, background: `var(--${block.color})` }}
      data-block={block.id}
      title="Change this time"
      onClick={onOpen}
    >
      {inside}
    </button>
  );
}

function Words({ block, currency }: { block: Placed; currency: string }) {
  if (block.kind === "planned") {
    const at = formatClock(block.from);
    return block.clientName ? (
      <>
        <b>{block.clientName.split(" ")[0]}</b>
        <small>
          {block.note.split(" with ")[0]} at {at}
        </small>
      </>
    ) : (
      <>
        <b>{block.note}</b>
        <small>{at}</small>
      </>
    );
  }
  const length = formatMinutes(block.minutes);
  if (block.kind === "missing") {
    return (
      <>
        <span className={styles.amount}>{block.rateCents ? formatMoney(blockAmount(block), currency) : length}</span>
        {block.rateCents ? <small>{length}</small> : null}
      </>
    );
  }
  const atRate = block.rateCents ? `${length} at ${formatMoney(block.rateCents, currency)}` : block.projectName;
  const detail = block.billable ? atRate : "Not billable";
  return (
    <>
      <b>{block.clientName}</b>
      <span className={styles.amount}>{block.rateCents ? formatMoney(blockAmount(block), currency) : length}</span>
      <small>{detail}</small>
    </>
  );
}
