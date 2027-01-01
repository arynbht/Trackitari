import type { EstimateRow } from "@/data/estimates";
import { formatRange } from "@/domain/money";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Link } from "@/ui/link";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { go } from "@/ui/route";
import { Unread } from "@/ui/unread";
import { MoneyLinks } from "../money-links";
import { loadEstimates } from "./estimate-actions";
import { headline, standing } from "./estimate-words";
import s from "./estimates.module.css";

export function EstimatesScreen() {
  const { data: estimates, problem } = useLoad(loadEstimates);
  if (!estimates) return <Unread here="/money" problem={problem} />;
  const add = (
    <Button look="main" onClick={() => go("/money/estimates/new")}>
      New estimate
    </Button>
  );
  return (
    <main>
      <PageTop here="/money" title={headline(estimates)} action={<MoneyLinks here="/money/estimates" />}>
        <WaitingPicture waiting={estimates.filter((estimate) => estimate.state === "waiting")} />
      </PageTop>
      <Problem>{problem}</Problem>
      <section className={s.list}>
        {estimates.length ? (
          <>
            <div className={s.listHead}>
              <h2>Estimates</h2>
              {add}
            </div>
            <ul>
              {estimates.map((estimate) => (
                <li key={estimate.id} className={s.item}>
                  <Row estimate={estimate} />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Empty action={add}>Tell a client what a job will cost, and keep track of whether they say yes.</Empty>
        )}
      </section>
    </main>
  );
}

/** Every estimate that waits for an answer, as wide as its share of the money. */
function WaitingPicture({ waiting }: { waiting: EstimateRow[] }) {
  if (!waiting.length) return null;
  return (
    <ol className={s.picture} aria-label="Waiting for a yes">
      {waiting.map(({ id, client, title, totalCents, totalToCents, currency }) => (
        <li key={id} style={{ flexGrow: (totalCents + totalToCents) / 2 }}>
          <Link href={`/money/estimates/${id}`} style={{ background: `var(--${client.color})` }}>
            <span>{client.name}</span> <b>{formatRange({ from: totalCents, to: totalToCents }, currency)}</b>
            <span className="visually-hidden">, {title}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function Row({ estimate }: { estimate: EstimateRow }) {
  const { id, number, client, title, totalCents, totalToCents, currency } = estimate;
  return (
    <Link href={`/money/estimates/${id}`} className={s.row}>
      <i style={{ background: `var(--${client.color})` }} />
      <span className={s.client}>{client.name}</span>
      <span className={s.title}>{number ? `${number}, ${title}` : title}</span>
      <span className={s.standing}>{standing(estimate)}</span>
      <b>{formatRange({ from: totalCents, to: totalToCents }, currency)}</b>
    </Link>
  );
}
