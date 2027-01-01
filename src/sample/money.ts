import { eq } from "drizzle-orm";
import type { Tx } from "@/data/db";
import * as t from "@/data/schema";
import { addDays, instantAt } from "@/domain/time";

/** Made-up bank details: the numbers belong to no bank. */
const BANK = {
  country: "US",
  accountName: "Pike Software",
  bankName: "First Example Bank",
  bankCode: "000000000",
  accountNumber: "00001234",
  accountType: "Business checking",
};
const PAY_TO: [string, string][] = [
  ["Account name", BANK.accountName],
  ["Bank", BANK.bankName],
  ["Routing number", "000 000 000"],
  ["Account number", "0000 1234"],
  ["Account type", BANK.accountType],
];

type Keys = "harbor" | "marsh" | "northline";
type Line = [day: string, project: string, what: string, hours: number, rateCents: number];
type Sent = { to: Keys; name: string; number: number; on: string; paidOn?: string; lines: Line[] };

/** Billed before the two weeks the sample shows, so it changes nothing that is open now. */
const SENT: Sent[] = [
  {
    to: "harbor",
    name: "Harbor Dental",
    number: 1039,
    on: "2026-11-20",
    paidOn: "2026-12-03",
    lines: [
      ["2026-11-10", "Online booking", "First look at the front desk", 6, 12000],
      ["2026-11-12", "Online booking", "Drew the booking pages", 8.5, 12000],
      ["2026-11-17", "Online booking", "Agreed how long each visit takes", 4, 12000],
    ],
  },
  {
    to: "marsh",
    name: "Marsh Bakery",
    number: 1040,
    on: "2026-10-31",
    lines: [
      ["2026-10-20", "Order form", "Cakes with a pickup time", 6, 9400],
      ["2026-10-27", "Order form", "Orders print in the kitchen", 4, 9400],
    ],
  },
  {
    to: "northline",
    name: "Northline Freight",
    number: 1041,
    on: "2026-11-28",
    lines: [
      ["2026-11-18", "Dispatch board", "Board shows every truck", 9, 9500],
      ["2026-11-24", "Dispatch board", "Loads by day and by driver", 7.5, 9500],
    ],
  },
];

export async function fillMoney(tx: Tx, client: (key: Keys) => string): Promise<void> {
  await tx.update(t.bank).set(BANK);
  const hosting = { clientId: client("harbor"), every: "month", nextOn: "2027-01-01" } as const;
  const [repeats] = await tx.insert(t.repeatingBills).values(hosting).returning({ id: t.repeatingBills.id });
  const line = { billId: repeats?.id ?? "", position: 0, description: "Hosting and updates", amountCents: 8_500 };
  await tx.insert(t.repeatingLines).values(line);
  const [business] = await tx.select().from(t.business);
  for (const { to, name, number, on, paidOn, lines } of SENT) {
    const values = { clientId: client(to), currency: "USD", termsDays: 30, createdAt: instantAt(on, 600, "UTC") };
    const [made] = await tx.insert(t.invoices).values(values).returning({ id: t.invoices.id });
    const invoiceId = made?.id ?? "";
    const rows = lines.map(([workDate, heading, description, hours, rateCents], position) => ({
      ...{ invoiceId, position, workDate, heading, description, rateCents },
      minutes: hours * 60,
      amountCents: hours * rateCents,
    }));
    await tx.insert(t.invoiceLines).values(rows);
    const issued = {
      number,
      issueDate: on,
      dueDate: addDays(on, 30),
      fromName: business?.name,
      fromAddress: business?.address,
      toName: name,
      payTo: PAY_TO,
      issuedAt: instantAt(on, 610, "UTC"),
      emailedAt: instantAt(on, 615, "UTC"),
    };
    await tx.update(t.invoices).set(issued).where(eq(t.invoices.id, invoiceId));
    const amountCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
    if (paidOn) await tx.insert(t.payments).values({ invoiceId, amountCents, receivedOn: paidOn });
  }
}
