import type { Tx } from "@/data/db";
import * as t from "@/data/schema";
import type { Category } from "@/domain/expense";
import { instantAt } from "@/domain/time";
import receipt from "./receipt.png?inline";

type Client = "harbor" | "northline" | "calloway";
type Project = "booking" | "dispatch" | "brand";
/** `miles` instead of `cents` for a drive, which the data file prices. */
type Spent = {
  day: string;
  what: string;
  category: Category;
  cents?: number;
  miles?: number;
  client?: Client;
  project?: Project;
  paidBack?: boolean;
  percentOnTop?: number;
};

const SPENT: Spent[] = [
  { day: "2026-01-12", what: "Accountant, last year's taxes", category: "fees", cents: 42_000 },
  { day: "2026-03-03", what: "Laptop stand and keyboard", category: "equipment", cents: 16_850 },
  { day: "2026-05-18", what: "Design software, one year", category: "software", cents: 26_388 },
  { day: "2026-08-24", what: "Insurance, half a year", category: "insurance", cents: 31_200 },
  { day: "2026-10-06", what: "Web hosting, October to December", category: "software", cents: 8_700 },
  { day: "2026-11-09", what: "Lunch with the front desk", category: "meals", cents: 4_260, client: "harbor" },
  {
    day: "2026-11-30",
    what: "Photos for the home page",
    category: "other",
    cents: 18_000,
    ...{ client: "calloway", project: "brand", paidBack: true, percentOnTop: 10 },
  },
  { day: "2026-12-02", what: "Paper, labels and pens", category: "supplies", cents: 3_800 },
  {
    day: "2026-12-04",
    what: "Tablet for testing the driver app",
    category: "equipment",
    cents: 21_900,
    ...{ client: "northline", project: "dispatch", paidBack: true },
  },
  {
    day: "2026-12-07",
    what: "To their depot and back",
    category: "driving",
    miles: 24,
    ...{ client: "northline", project: "dispatch", paidBack: true },
  },
];

/** What a year of work cost, some of it still to be paid back, and one receipt. */
export async function fillExpenses(
  tx: Tx,
  client: (key: Client) => string,
  project: (key: Project) => string,
): Promise<void> {
  await tx.update(t.business).set({ distanceRate: 700 });
  const rows = await tx
    .insert(t.expenses)
    .values(
      SPENT.map(({ day, what, category, cents = 0, miles, percentOnTop = 0, ...who }) => ({
        spentOn: day,
        description: what,
        category,
        amountCents: cents,
        distanceTenths: miles ? miles * 10 : null,
        clientId: who.client ? client(who.client) : null,
        projectId: who.project ? project(who.project) : null,
        billable: who.paidBack ?? false,
        markupBasisPoints: percentOnTop * 100,
        createdAt: instantAt(day, 1020, "America/New_York"),
      })),
    )
    .returning({ id: t.expenses.id, category: t.expenses.category });
  const picture = atob(receipt.slice(receipt.indexOf(",") + 1));
  await tx.insert(t.files).values({
    expenseId: rows.find(({ category }) => category === "supplies")?.id,
    name: "Receipt for paper.png",
    content: Uint8Array.from(picture, (letter) => letter.charCodeAt(0)),
    createdAt: instantAt("2026-12-02", 1020, "America/New_York"),
  });
}
