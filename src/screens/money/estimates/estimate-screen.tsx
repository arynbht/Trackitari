import { useMemo, useState } from "react";
import { formatMoney } from "@/domain/money";
import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import bill from "../invoice-sheet.module.css";
import { DraftForm } from "./draft-form";
import { loadEstimatePage, type EstimatePage } from "./estimate-actions";
import { EstimatePaper } from "./estimate-paper";
import { EstimateSteps } from "./estimate-steps";
import { sentence } from "./estimate-words";
import s from "./estimates.module.css";
import { fieldsOf, totalOf } from "./typed-estimate";

/** What the last press of a button came to. It outlives the form, which goes when the estimate gets its number. */
type Outcome = { id: string; saved?: string | true; problem?: string };

export type Shared = { page: EstimatePage; outcome: Outcome | null; onOutcome: (outcome: Outcome | null) => void };

/** `id` is "new" for one that hasn't been saved yet. */
export function EstimateScreen({ id }: { id: string }) {
  const load = useMemo(() => loadEstimatePage(id), [id]);
  const { data, problem } = useLoad(load);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  if (!data) return <Unread here="/money" problem={problem} />;
  if (data.missing) return <NotThere />;
  const { sheet } = data;
  const shared = { page: data, outcome: outcome?.id === sheet?.id ? outcome : null, onOutcome: setOutcome };
  if (!sheet || sheet.state === "draft") return <Draft key={sheet?.id ?? "new"} {...shared} />;
  return <Numbered {...shared} sheet={sheet} problem={problem} />;
}

const AllEstimates = () => (
  <Link href="/money/estimates" className={s.back}>
    All estimates
  </Link>
);

function NotThere() {
  return (
    <main>
      <PageTop here="/money" title="That estimate isn't here." />
      <div className={bill.gone}>
        <Empty action={<AllEstimates />}>It may be a draft that was deleted.</Empty>
      </div>
    </main>
  );
}

function Draft(shared: Shared) {
  const { sheet, clients, currency, usualRate } = shared.page;
  const [fields, setFields] = useState(() => fieldsOf(sheet, usualRate));
  const total = formatMoney(totalOf(fields.lines), currency);
  const client = clients.find((one) => one.id === fields.clientId)?.name;
  return (
    <main>
      <PageTop here="/money" title={sentence({ state: "draft", total, client, validUntil: null })} />
      <section className={s.sheet}>
        <AllEstimates />
        {clients.length ? (
          <DraftForm {...shared} fields={fields} onChange={setFields} total={total} />
        ) : (
          <Empty
            action={
              <Link href="/clients?new=client" className={s.back}>
                Add a client
              </Link>
            }
          >
            An estimate needs a client.
          </Empty>
        )}
      </section>
    </main>
  );
}

type NumberedProps = Shared & { sheet: NonNullable<EstimatePage["sheet"]>; problem: string | null };

function Numbered({ sheet, problem, ...shared }: NumberedProps) {
  const { state, to, validUntil, totalCents, currency } = sheet;
  const total = formatMoney(totalCents, currency);
  return (
    <main>
      <PageTop here="/money" title={sentence({ state, total, client: to.name, validUntil })} />
      <Problem>{problem}</Problem>
      <div className={bill.bill}>
        <EstimatePaper sheet={sheet} />
        <div className={bill.steps}>
          <EstimateSteps {...shared} sheet={sheet} />
          <AllEstimates />
        </div>
      </div>
    </main>
  );
}
