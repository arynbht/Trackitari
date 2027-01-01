import { useCallback } from "react";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { clientAsked, clientReport, clientsToReport, type ClientChoice } from "@/data/reports/client-work";
import { hasRows } from "@/domain/sheet";
import { spanQuery } from "@/domain/span";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { SelectField } from "@/ui/field";
import { Link } from "@/ui/link";
import { Empty } from "@/ui/notice";
import { go } from "@/ui/route";
import { Unread } from "@/ui/unread";
import c from "./client-choice.module.css";
import { HoursPicture } from "./hours-picture";
import { ReportFoot } from "./report-foot";
import { ReportFrame } from "./report-frame";
import s from "./reports.module.css";
import { SheetTable } from "./sheet-table";
import { When } from "./when";

const HERE = "/reports/client";
const ABOUT =
  "Save it as a PDF to print it or send it along. It has these figures, your name and address, and nothing else. Hours are the ones you charge for, so they match your invoices.";
const PRICES = "A fixed price counts on the day it is invoiced, and an expense they pay back on the day you spent it.";

async function load(tx: Tx, me: Me, now: Date, params: URLSearchParams) {
  const clients = await clientsToReport(tx);
  const asked = clientAsked(Object.fromEntries(params), clients, localDate(now, me.timezone));
  return asked && { ...asked, clients, currency: me.currency, report: await clientReport(tx, me, asked) };
}

/** What one client was worked for, to print or send along. */
export function ClientWorkScreen({ params }: { params: URLSearchParams }) {
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, params), [params]));
  if (data === null) {
    return (
      <ReportFrame here={HERE} title="There is no client to report on yet." problem={problem}>
        <Empty
          action={
            <Link className={s.next} href="/clients?new=client">
              Add a client
            </Link>
          }
        >
          Add a client and log some time for them first.
        </Empty>
      </ReportFrame>
    );
  }
  if (!data) return <Unread here="/reports" problem={problem} />;
  const { clients, client, money, span, currency, report } = data;
  const keep = { client: client.id, ...(money ? { money: "yes" } : {}) };
  return (
    <ReportFrame
      here={HERE}
      title={report.title}
      problem={problem}
      picture={
        <HoursPicture
          slots={report.slots}
          color={client.color}
          currency={currency}
          label={`Hours for ${client.name}, by project`}
        />
      }
    >
      <Choice clients={clients} client={client.id} money={money} when={spanQuery(span)} />
      <When path={HERE} span={span} keep={keep} />
      {hasRows(report.sheet) ? (
        <>
          <SheetTable sheet={report.sheet} />
          <ReportFoot
            key={report.sheet.file}
            sheet={report.sheet}
            about={[ABOUT, ...(money ? [PRICES, ...report.sheet.about] : [])]}
          />
        </>
      ) : (
        <Empty>Choose other days, or another client.</Empty>
      )}
    </ReportFrame>
  );
}

type ChoiceProps = { clients: ClientChoice[]; client: string; money: boolean; when: string };

/** Which client the report is for, and whether it says what the work costs. */
function Choice({ clients, client, money, when }: ChoiceProps) {
  const show = (next: { client: string; money: boolean }) =>
    go(`${HERE}?client=${next.client}${next.money ? "&money=yes" : ""}&${when}`);
  return (
    <div className={c.choice}>
      <SelectField
        label="Client"
        value={client}
        onChange={(event) => show({ client: event.target.value, money })}
        className={c.client}
      >
        {clients.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <label className={c.money}>
        <input type="checkbox" checked={money} onChange={(event) => show({ client, money: event.target.checked })} />
        Show what the work costs
      </label>
    </div>
  );
}
