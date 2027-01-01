import type { Slot } from "@/data/reports/client-work";
import { EVEN } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import s from "./hours-picture.module.css";

type Props = { slots: Slot[]; color: string; currency: string; label: string };

/** The narrowest part of the picture a name still fits on, and the narrowest hours do. */
const [ROOM_FOR_NAME, ROOM_FOR_HOURS] = [0.12, 0.07];

/** Hours as ground and rate as height, so the area of a block is money. One stretch for each project. */
export function HoursPicture({ slots, color, currency, label }: Props) {
  const all = slots.reduce((sum, slot) => sum + slot.minutes, 0);
  if (!all) return null;
  const blocks = slots.flatMap((slot) => slot.blocks);
  const tallest = Math.max(1, ...blocks.map((block) => block.hourCents ?? 0));
  const showsMoney = blocks.some((block) => block.hourCents !== null);

  const block = ({ id, name, minutes, hourCents }: Slot["blocks"][number], slot: Slot) => {
    const rate = hourCents ? `, ${formatMoney(hourCents, currency)} an hour` : "";
    const said = `${name}: ${formatMinutes(minutes)}${rate}`;
    const height = hourCents === null ? EVEN : hourCents / tallest;
    const share = minutes / all;
    return (
      <i key={id} title={said} style={{ flexGrow: minutes, height: `${height * 100}%`, background: `var(--${color})` }}>
        <span className="visually-hidden">{said}</span>
        {slot.blocks.length > 1 && share >= ROOM_FOR_HOURS && height > 0.3 ? (
          <small aria-hidden="true">
            {share >= ROOM_FOR_NAME && name !== slot.name ? <b>{name}</b> : null}
            {formatMinutes(minutes)}
          </small>
        ) : null}
      </i>
    );
  };

  return (
    <figure className={s.picture} aria-label={label}>
      <figcaption>
        {showsMoney ? "Wider is more hours, taller is more for an hour." : "Wider is more hours."}
      </figcaption>
      <ol>
        {slots
          .filter((slot) => slot.minutes > 0)
          .map((slot) => (
            <li key={slot.id} style={{ flexGrow: slot.minutes }}>
              <p className={slot.minutes / all < ROOM_FOR_NAME ? "visually-hidden" : s.who}>
                <b>{slot.name}</b>
                <span>{formatMinutes(slot.minutes)}</span>
              </p>
              <div className={s.ground}>{slot.blocks.map((one) => block(one, slot))}</div>
            </li>
          ))}
      </ol>
    </figure>
  );
}
