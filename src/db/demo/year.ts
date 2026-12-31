import { eq } from "drizzle-orm";
import { hourlyAmount } from "@/domain/money";
import { addDays, instantAt } from "@/domain/time";
import type { Db } from "../client";
import * as t from "../schema";
import { DEMO_USER_ID, DEMO_WORKSPACE_ID, TEAMMATE_ID, TZ } from "./cast";

/** The sample year before November: work that is finished, billed and paid. */

type Old = {
  client: string;
  code: string;
  name: string;
  rate: number;
  from: string;
  to: string;
  /** The chance that any one weekday had some of this work. */
  often: number;
  lengths: number[];
  work: string[];
  budget?: number;
  monthly?: true;
  /** Still going, so it isn't archived. */
  open?: true;
};

const OLD: Old[] = [
  {
    client: "harbor",
    code: "HAR-1",
    name: "New website",
    rate: 110,
    from: "2026-01-12",
    to: "2026-06-26",
    often: 0.72,
    lengths: [60, 75, 90, 105, 120, 150],
    budget: 200 * 60,
    work: [
      "Home page, two versions",
      "Treatments pages",
      "Contact form goes to the front desk",
      "Fixed the menu on phones",
      "Team photos and bios",
      "Sent old links to the new pages",
    ],
  },
  {
    client: "harbor",
    code: "HAR-C",
    name: "Care plan",
    rate: 90,
    from: "2026-02-02",
    to: "2026-10-23",
    often: 0.18,
    lengths: [45, 60, 75],
    budget: 4 * 60,
    monthly: true,
    open: true,
    work: ["Monthly updates and backups", "Changed the holiday hours", "Showed Priya how to edit prices"],
  },
  {
    client: "fernwood",
    code: "FER-1",
    name: "Parent portal",
    rate: 105,
    from: "2026-03-02",
    to: "2026-10-02",
    often: 0.55,
    lengths: [60, 75, 90, 120],
    budget: 190 * 60,
    work: ["Parents sign up with a code", "Teachers can message a class", "Calendar of school days", "Lunch menus"],
  },
  {
    client: "marsh",
    code: "MAR-1",
    name: "Menu and prices",
    rate: 94,
    from: "2026-05-04",
    to: "2026-08-21",
    often: 0.3,
    lengths: [45, 60, 90],
    budget: 30 * 60,
    work: ["Prices change from one page", "Photos of every loaf", "Holiday menu"],
  },
  {
    client: "northline",
    code: "NOR-1",
    name: "Driver app",
    rate: 95,
    from: "2026-06-29",
    to: "2026-10-23",
    often: 0.7,
    lengths: [60, 90, 105, 120, 150],
    budget: 160 * 60,
    work: [
      "Drivers sign in with a phone number",
      "Photos of each delivery",
      "Works in tunnels and dead spots",
      "Signature on the glass",
    ],
  },
  {
    client: "calloway",
    code: "CAL-1",
    name: "Drawings archive",
    rate: 110,
    from: "2026-08-03",
    to: "2026-10-16",
    often: 0.35,
    lengths: [60, 90, 120],
    budget: 40 * 60,
    work: ["Sorted drawings by year", "Search by street name", "Opens large drawings quickly"],
  },
];

/** The last invoice of the year part. The three after it are in `sample.ts`. */
const LAST_NUMBER = 37;
const DAYS_TO_PAY: Record<string, number> = { harbor: 9, northline: 21, calloway: 12, marsh: 34, fernwood: 27 };

const isWeekday = (date: string) => ![0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
/** A week off in July. */
const isOff = (date: string) => date >= "2026-07-06" && date <= "2026-07-10";

type Context = { clientId: (key: string) => string; as: (moment: Date) => Promise<unknown> };

export async function fillYear(db: Db, { clientId, as }: Context): Promise<void> {
  const projects = await db
    .insert(t.projects)
    .values(
      OLD.map((old) => ({
        workspaceId: DEMO_WORKSPACE_ID,
        clientId: clientId(old.client),
        code: old.code,
        name: old.name,
        rateCents: old.rate * 100,
        startsOn: old.from,
        budgetMinutes: old.budget ?? null,
        budgetEvery: old.monthly ? ("month" as const) : ("once" as const),
        archivedAt: old.open ? null : instantAt(old.to, 1020, TZ),
      })),
    )
    .returning();
  const idOf = new Map(projects.map((project) => [project.code, project.id]));
  await db.insert(t.projectRates).values(
    OLD.map((old) => ({
      workspaceId: DEMO_WORKSPACE_ID,
      projectId: idOf.get(old.code) ?? "",
      userId: TEAMMATE_ID,
      rateCents: (old.rate - 25) * 100,
    })),
  );
  const logged = await db.insert(t.timeEntries).values(yearOfWork(idOf)).returning();
  await billMonths(db, logged, { clientId, as });
}

/** Made up, but the same every time, so a figure on a page can be checked. */
function yearOfWork(idOf: Map<string, string>) {
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T>(from: T[]): T => from[Math.floor(chance() * from.length)]!;
  const rows = [];
  for (let day = "2026-01-05"; day <= "2026-10-23"; day = addDays(day, 1)) {
    if (!isWeekday(day) || isOff(day)) continue;
    const free = new Map([
      [DEMO_USER_ID, 9 * 60],
      [TEAMMATE_ID, 9 * 60 + 30],
    ]);
    for (const old of OLD) {
      if (day < old.from || day > old.to || chance() > old.often) continue;
      const userId = chance() < 0.68 ? DEMO_USER_ID : TEAMMATE_ID;
      const minutes = pick(old.lengths);
      const start = free.get(userId) ?? 0;
      free.set(userId, start + minutes + pick([0, 15, 30, 60]));
      const source = pick(["github", "github", "claude_code", "timer", "typed"] as const);
      rows.push({
        workspaceId: DEMO_WORKSPACE_ID,
        userId,
        projectId: idOf.get(old.code) ?? "",
        workDate: day,
        startedAt: instantAt(day, start, TZ),
        endedAt: instantAt(day, start + minutes, TZ),
        minutes,
        note: pick(old.work),
        source,
        sourceLabel: LABELS[source],
        approvedAt: instantAt(day, 1080, TZ),
        approvedBy: DEMO_USER_ID,
      });
    }
  }
  return rows;
}

const LABELS = {
  github: "From your commits",
  claude_code: "From Claude Code",
  timer: "Your timer",
  typed: "Typed",
};

type Entry = typeof t.timeEntries.$inferSelect;

/** One invoice per client per month, sent on the last day and paid after as long as that client takes. */
async function billMonths(db: Db, logged: Entry[], { clientId, as }: Context): Promise<void> {
  const codeOf = new Map((await db.select().from(t.projects)).map((project) => [project.id, project]));
  const bills = new Map<string, Entry[]>();
  for (const entry of logged) {
    const owner = Object.keys(DAYS_TO_PAY).find((key) => clientId(key) === codeOf.get(entry.projectId)?.clientId);
    const key = `${entry.workDate.slice(0, 7)} ${owner}`;
    bills.set(key, [...(bills.get(key) ?? []), entry]);
  }
  const inOrder = [...bills].sort(([a], [b]) => a.localeCompare(b));
  for (const [index, [key, entries]] of inOrder.entries()) {
    const [month = "", client = ""] = key.split(" ");
    const issued = addDays(`${addDays(`${month}-28`, 5).slice(0, 7)}-01`, -1);
    const invoiceId = crypto.randomUUID();
    const sent = instantAt(issued, 1020, TZ);
    await as(sent);
    const lines = entries.map((entry, i) => ({
      id: crypto.randomUUID(),
      workspaceId: DEMO_WORKSPACE_ID,
      invoiceId,
      position: i + 1,
      heading: codeOf.get(entry.projectId)?.name ?? "",
      workDate: entry.workDate,
      description: entry.note,
      minutes: entry.chargeMinutes,
      rateCents: entry.rateCents,
      amountCents: hourlyAmount(entry.chargeMinutes ?? 0, entry.rateCents),
    }));
    await db.insert(t.invoices).values({
      id: invoiceId,
      workspaceId: DEMO_WORKSPACE_ID,
      clientId: clientId(client),
      number: `INV-${String(LAST_NUMBER - inOrder.length + index + 1).padStart(4, "0")}`,
      issueDate: issued,
      dueDate: addDays(issued, 30),
      periodStart: `${month}-01`,
      periodEnd: issued,
      createdBy: DEMO_USER_ID,
    });
    await db.insert(t.invoiceLines).values(lines);
    await db.insert(t.billedTime).values(
      entries.map((entry, i) => ({
        workspaceId: DEMO_WORKSPACE_ID,
        invoiceId,
        timeEntryId: entry.id,
        lineId: lines[i]?.id,
      })),
    );
    await db.update(t.invoices).set({ sentAt: sent }).where(eq(t.invoices.id, invoiceId));
    const paidOn = addDays(issued, DAYS_TO_PAY[client] ?? 0);
    await as(instantAt(paidOn, 610, TZ));
    await db.insert(t.payments).values({
      workspaceId: DEMO_WORKSPACE_ID,
      invoiceId,
      amountCents: lines.reduce((sum, line) => sum + line.amountCents, 0),
      method: client === "calloway" ? "check" : "bank",
      receivedOn: paidOn,
      recordedBy: DEMO_USER_ID,
    });
  }
}
