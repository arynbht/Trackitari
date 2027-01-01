import { LATENESS, latenessOf } from "@/domain/age";
import { sumOf, type Row, type Sheet } from "@/domain/sheet";
import { daysBetween } from "@/domain/time";
import type { Tx } from "../db";
import { listInvoices, type InvoiceRow } from "../invoices";
import type { Me } from "../me";
import { leftOut } from "./invoices-around";

type Dated = InvoiceRow & { issueDate: string; dueDate: string };

const isDated = (invoice: InvoiceRow): invoice is Dated => invoice.issueDate !== null && invoice.dueDate !== null;

const byClient = (invoices: Dated[]) =>
  [...Map.groupBy(invoices, (invoice) => invoice.client.id)].flatMap(([id, mine]) => {
    const [first] = mine;
    return first ? [{ key: id, name: first.client.name, color: first.client.color, href: `/clients/${id}`, mine }] : [];
  });

const sum = (figures: number[]) => figures.reduce((all, figure) => all + figure, 0);

/** What is still to pay and how late it is, and how long each client usually takes. */
export async function owedReport(tx: Tx, me: Me, today: string) {
  const all = (await listInvoices(tx, today)).filter(isDated);
  const mine = all.filter((invoice) => invoice.currency === me.currency);
  const unpaid = all.filter(({ state }) => state === "due" || state === "late");
  return {
    unpaid,
    owed: owedSheet(
      mine.filter((invoice) => unpaid.includes(invoice)),
      me.currency,
      today,
      unpaid.some((invoice) => !mine.includes(invoice)),
    ),
    speed: speedSheet(mine, me.currency, today),
    toGiveBack: toGiveBackSheet(
      mine.filter(({ state, balanceCents }) => state !== "canceled" && balanceCents < 0),
      me.currency,
      today,
    ),
  };
}

function owedSheet(unpaid: Dated[], currency: string, today: string, others: boolean): Sheet {
  const rows = byClient(unpaid)
    .map(({ name, mine, ...row }): Row => {
      const ages = LATENESS.map(
        (_, late) => sum(mine.filter((i) => latenessOf(i.dueDate, today) === late).map((i) => i.balanceCents)) || null,
      );
      return { ...row, cells: [name, ...ages, sum(mine.map((i) => i.balanceCents))] };
    })
    .sort((a, b) => Number(b.cells.at(-1)) - Number(a.cells.at(-1)));
  return {
    title: "Owed, by how late it is",
    about: [
      "What is left to pay on your numbered invoices, tax included and credits taken off, by the day each was due.",
      ...(others ? [leftOut(currency)] : []),
    ],
    file: `Owed ${today}`,
    days: [today, today],
    currency,
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      ...[...LATENESS, "Owed"].map((name) => ({ name, kind: "money" as const })),
    ],
    sections: [{ group: [], rows }],
    total: rows.length > 1 ? ["Everyone", ...[1, 2, 3, 4, 5, 6].map((column) => sumOf(rows, column))] : undefined,
  };
}

/** A credit on an invoice that was paid leaves money that is the client's. */
function toGiveBackSheet(over: Dated[], currency: string, today: string): Sheet {
  const rows = over.map(({ id, client, printedNumber, balanceCents }): Row => ({
    key: id,
    color: client.color,
    href: `/money/${id}`,
    cells: [client.name, printedNumber, -balanceCents],
  }));
  return {
    title: "Money to give back",
    about: ["Clients who paid more than they owe after a credit. It isn't taken off what is owed above."],
    file: `To give back ${today}`,
    days: [today, today],
    currency,
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      { name: "Invoice", kind: "text" },
      { name: "To give back", kind: "money" },
    ],
    sections: [{ group: [], rows }],
    total: rows.length > 1 ? ["Everyone", null, sumOf(rows, 2)] : undefined,
  };
}

function speedSheet(invoices: Dated[], currency: string, today: string): Sheet {
  const paid = invoices.filter((invoice): invoice is Dated & { paidOn: string } => invoice.paidOn !== null);
  const took = (invoice: Dated) => daysBetween(invoice.issueDate, invoice.paidOn ?? today);
  const rows = byClient(paid)
    .map(({ name, mine, ...row }): Row => {
      const days = mine.map(took);
      const late = mine.filter((invoice) => (invoice.paidOn ?? "") > invoice.dueDate).length;
      return { ...row, cells: [name, mine.length, Math.round(sum(days) / days.length), Math.max(...days), late] };
    })
    .sort((a, b) => Number(b.cells[2]) - Number(a.cells[2]) || String(a.cells[0]).localeCompare(String(b.cells[0])));
  return {
    title: "How long clients take to pay",
    about: ["Days from the date on an invoice to the day the last of its money arrived."],
    file: `Days to pay ${today}`,
    days: [today, today],
    currency,
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      ...["Invoices paid", "Days to pay, on average", "Longest", "Paid late"].map((name) => ({
        name,
        kind: "count" as const,
      })),
    ],
    sections: [{ group: [], rows }],
  };
}
