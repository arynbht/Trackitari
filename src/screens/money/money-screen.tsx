import type { ReactNode } from "react";
import { formatMoney } from "@/domain/money";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Link } from "@/ui/link";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { Part, PartRow, PartRows } from "@/ui/part";
import { go } from "@/ui/route";
import { Unread } from "@/ui/unread";
import { useAction } from "@/ui/use-action";
import { DuePicture } from "./due-picture";
import { CreditRows, InvoiceRows } from "./invoice-rows";
import { draftHours, draftPrice, loadMoney, owedIn } from "./money-actions";
import { MoneyLinks } from "./money-links";
import { draftLabel, headline, LOG_TIME, noInvoices, NOTHING_TO_BILL, priceToBill, workToBill } from "./money-words";
import s from "./money.module.css";
import { WorthALook } from "./worth-a-look";

type Money = Awaited<ReturnType<typeof loadMoney>>;

export function MoneyScreen() {
  const { data, problem } = useLoad(loadMoney);
  if (!data) return <Unread here="/money" problem={problem} />;
  const { title, attention } = headline(owedIn(data.unpaid));
  const canDraft = data.hours.length + data.prices.length > 0;
  return (
    <main>
      <PageTop here="/money" title={title} attention={attention} action={<MoneyLinks here="/money" />}>
        {data.unpaid.length ? <DuePicture unpaid={data.unpaid} today={data.today} /> : null}
      </PageTop>
      <Problem>{problem}</Problem>
      <WorthALook />
      <Part title="Ready to bill">
        <ReadyToBill money={data} />
      </Part>
      <Part title="Invoices">
        {data.invoices.length ? (
          <InvoiceRows invoices={data.invoices} today={data.today} />
        ) : (
          <Empty
            action={
              canDraft ? null : (
                <Link href="/today" className={s.next}>
                  {LOG_TIME}
                </Link>
              )
            }
          >
            {noInvoices(canDraft)}
          </Empty>
        )}
      </Part>
      {data.credits.length ? (
        <Part title="Credits" why="What was taken off invoices that were sent.">
          <CreditRows credits={data.credits} />
        </Part>
      ) : null}
    </main>
  );
}

type ToBill = {
  key: string;
  clientId: string;
  clientName: string;
  cents: number;
  says: string;
  draft: () => ReturnType<typeof draftHours>;
};

/** Hours and expenses by client, then fixed prices: each is something that can go on an invoice today. */
function toBill({ hours, prices }: Money): ToBill[] {
  return [
    ...hours.map((row) => ({
      ...row,
      key: row.clientId,
      says: workToBill(row),
      draft: () => draftHours(row.clientId),
    })),
    ...prices.map((row) => ({
      ...row,
      key: row.projectId,
      says: priceToBill(row.projectName),
      draft: () => draftPrice(row.projectId),
    })),
  ];
}

function ReadyToBill({ money }: { money: Money }) {
  const { run, busy, error } = useAction();
  const rows = toBill(money);
  if (!rows.length) return <Empty>{NOTHING_TO_BILL}</Empty>;
  const most = Math.max(1, ...rows.map((row) => row.cents));
  const drafted = new Set(
    money.invoices.filter((invoice) => invoice.state === "draft").map((invoice) => invoice.client.id),
  );
  return (
    <>
      <Problem>{error}</Problem>
      <PartRows>
        {rows.map((row) => (
          <PartRow
            key={row.key}
            name={row.clientName}
            says={
              <ClientBar color={money.colors.get(row.clientId)} share={row.cents / most}>
                {row.says}
                <b>{formatMoney(row.cents, money.currency)}</b>
              </ClientBar>
            }
          >
            <Button disabled={busy} onClick={() => run(row.draft, (id) => go(`/money/${id}`))}>
              {draftLabel(drafted.has(row.clientId))}
            </Button>
          </PartRow>
        ))}
      </PartRows>
    </>
  );
}

function ClientBar({ color, share, children }: { color: string | undefined; share: number; children: ReactNode }) {
  return (
    <>
      <i className={s.bar} style={{ width: `${share * 100}%`, background: `var(--${color})` }} />
      <span className={s.figure}>{children}</span>
    </>
  );
}
