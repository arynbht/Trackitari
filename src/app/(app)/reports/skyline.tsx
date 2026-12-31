import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import type { Slot } from "@/server/reports/people";
import styles from "./skyline.module.css";

type Props = { slots: Slot[]; currency: string; label: string };

/** With no money to show, every block stands this tall, out of 1. */
const EVEN = 0.7;
/** The narrowest part of the picture its name still fits on, and the narrowest block. */
const [ROOM_FOR_NAME, ROOM_FOR_HOURS] = [0.12, 0.07];

const perHour = (cents: number, currency: string) => formatMoney(Math.round(cents / 100) * 100, currency);

/** Hours as ground and rate as height, so the area of a block is money. Drawn for people and projects. */
export function Skyline({ slots, currency, label }: Props) {
  const all = slots.reduce((sum, slot) => sum + widthOf(slot), 0);
  const blocks = slots.flatMap((slot) => slot.blocks);
  const tallest = Math.max(1, ...blocks.map((block) => block.hourCents ?? 0));
  const showsMoney = blocks.some((block) => block.hourCents !== null);
  if (!all) return null;
  return (
    <figure className={styles.picture} aria-label={label}>
      <figcaption>
        {showsMoney ? "Wider is more hours, taller is more for an hour." : "Wider is more hours."}
      </figcaption>
      <ol>
        {slots.map((slot) => (
          <li key={slot.id} style={{ flexGrow: widthOf(slot) }}>
            <p className={widthOf(slot) / all < ROOM_FOR_NAME ? "visually-hidden" : styles.who}>
              <b>{slot.name}</b>
              <span>{slot.detail}</span>
            </p>
            <div className={styles.ground}>
              {slot.blocks.map((block) => {
                const rate = block.hourCents ? `, ${perHour(block.hourCents, currency)} an hour` : "";
                const said = `${block.name}: ${formatMinutes(block.minutes)}${rate}`;
                const height = block.hourCents === null ? EVEN : block.hourCents / tallest;
                return (
                  <i
                    key={block.id}
                    title={said}
                    style={{ flexGrow: block.minutes, height: `${height * 100}%`, background: `var(--${block.color})` }}
                  >
                    <span className="visually-hidden">{said}</span>
                    {block.minutes / all >= ROOM_FOR_HOURS && height > 0.3 ? (
                      <small aria-hidden="true">
                        {block.minutes / all >= ROOM_FOR_NAME && block.name !== slot.name ? <b>{block.name}</b> : null}
                        {formatMinutes(block.minutes)}
                      </small>
                    ) : null}
                  </i>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
    </figure>
  );
}

const widthOf = (slot: Slot) => slot.blocks.reduce((sum, block) => sum + block.minutes, 0);
