import { beforeAll, describe, expect, it } from "vitest";
import { parseCsv } from "@/domain/csv";
import { guessColumns, readRows } from "@/domain/import-rows";
import type { ZipFile } from "@/domain/zip";
import { fillSample, SAMPLE_NOW } from "@/sample/fill";
import type { Store } from "../db";
import { keepFile } from "../files";
import { meOf } from "../me";
import { memoryStore } from "../memory";
import {
  clients,
  credits,
  estimates,
  expenses,
  files,
  invoiceLines,
  invoices,
  payments,
  projects,
  timeEntries,
} from "../schema";
import { takeOut } from "./take-out";

const pdf = (text: string) => new TextEncoder().encode(`%PDF-${text}`);
let store: Store;
let out: ZipFile[];
const take = () => store.read(async (tx) => takeOut(tx, await meOf(tx), SAMPLE_NOW));

/** The rows of one of the files, by its headings. */
function rowsIn(name: string): Record<string, string>[] {
  const text = out.find(([path]) => path === `${name}.csv`)?.[1];
  const [header = [], ...rows] = parseCsv(String(text));
  return rows.map((row) => Object.fromEntries(header.map((heading, i) => [heading, row[i] ?? ""])));
}

beforeAll(async () => {
  ({ store } = await memoryStore());
  await store.write(async (tx) => {
    await fillSample(tx);
    const [client] = await tx.select().from(clients);
    const [spent] = await tx.select().from(expenses);
    await tx.delete(files);
    await keepFile(tx, { clientId: client!.id }, { name: "Plan.pdf", bytes: pdf("first") }, SAMPLE_NOW);
    await keepFile(tx, { clientId: client!.id }, { name: "Plan.pdf", bytes: pdf("second") }, SAMPLE_NOW);
    await keepFile(tx, { expenseId: spent!.id }, { name: "IMG_1.pdf", bytes: pdf("receipt") }, SAMPLE_NOW);
  });
  out = await take();
});

describe("taking everything out", () => {
  it("has a file for each kind of thing, with every one in it", async () => {
    const counts = await store.read(async (tx) => ({
      Clients: await tx.$count(clients),
      Projects: await tx.$count(projects),
      Time: await tx.$count(timeEntries),
      Invoices: await tx.$count(invoices),
      "Invoice lines": await tx.$count(invoiceLines),
      Payments: await tx.$count(payments),
      Credits: await tx.$count(credits),
      Expenses: await tx.$count(expenses),
      Estimates: await tx.$count(estimates),
      Files: 3,
    }));
    for (const [name, count] of Object.entries(counts)) expect(rowsIn(name), name).toHaveLength(count);
    const names = out.map(([path]) => path).filter((path) => path.endsWith(".csv"));
    expect(names).toEqual([
      ...["Your details.csv", "Clients.csv", "Contacts.csv", "Notes.csv", "Projects.csv", "Tasks.csv", "Time.csv"],
      ...["Estimates.csv", "Estimate lines.csv", "Invoices.csv", "Invoice lines.csv", "Payments.csv", "Credits.csv"],
      ...["Repeating bills.csv", "Expenses.csv", "Files.csv"],
    ]);
  });

  it("has sums that add up", () => {
    for (const invoice of rowsIn("Invoices").filter((row) => row.State !== "Canceled")) {
      const its = rowsIn("Invoice lines").filter(
        (row) => row.Invoice === invoice.Invoice && row.Client === invoice.Client,
      );
      const lines = its.reduce((sum, row) => sum + Number(row.Amount), 0);
      expect(lines.toFixed(2)).toBe(invoice.Subtotal);
      const left = Number(invoice.Total) - Number(invoice.Paid) - Number(invoice.Credited);
      if (invoice.State !== "Draft") expect(left.toFixed(2)).toBe(invoice["Still owed"]);
    }
  });

  it("has money taken off as a number, so a spreadsheet can add it up", async () => {
    const { store: mine } = await memoryStore();
    await mine.write(async (tx) => {
      const [client] = await tx.insert(clients).values({ name: "-Harbor" }).returning();
      const made = { clientId: client!.id, currency: "USD", termsDays: 30 };
      const [draft] = await tx.insert(invoices).values(made).returning();
      const line = { invoiceId: draft!.id, position: 1, description: "-1+1", amountCents: -50_000 };
      await tx.insert(invoiceLines).values(line);
    });
    const files = await mine.read(async (tx) => takeOut(tx, await meOf(tx), SAMPLE_NOW));
    const lines = files.find(([path]) => path === "Invoice lines.csv")?.[1];
    expect(parseCsv(String(lines))[1]).toEqual(["Draft", "'-Harbor", "", "", "'-1+1", "", "", "-500.00", "USD"]);
  });

  it("has the files themselves, each under its own name", () => {
    const kept = out.filter(([path]) => path.includes("/"));
    const text = (content: Uint8Array | string) => new TextDecoder().decode(content as Uint8Array);
    expect(rowsIn("Files").map((row) => row.File)).toEqual(kept.map(([path]) => path));
    const plans = kept.filter(([path]) => path.startsWith("Files/"));
    expect(plans.map(([path]) => path.replace(/^Files\/[^/]+\//, ""))).toEqual(["Plan.pdf", "Plan 2.pdf"]);
    expect(plans.map(([, content]) => text(content)).sort()).toEqual(["%PDF-first", "%PDF-second"]);
    const [receipt] = kept.filter(([path]) => path.startsWith("Receipts/"));
    expect(receipt?.[0]).toMatch(/^Receipts\/\d{4}-\d\d-\d\d .+\.pdf$/);
    expect(text(receipt?.[1] ?? "")).toBe("%PDF-receipt");
  });

  it("has time the page for old hours can read again, at the same rates", () => {
    const cells = parseCsv(String(out.find(([path]) => path === "Time.csv")?.[1]));
    const finished = [cells[0]!, ...cells.slice(1).filter((row) => row[cells[0]!.indexOf("Hours")])];
    const rows = readRows(finished, guessColumns(cells[0]!), { dayFirst: false });
    expect(rows.filter((row) => "problems" in row)).toEqual([]);
    const logged = rowsIn("Time").filter((row) => row.Hours);
    expect(rows.map((row) => ("rateCents" in row && row.rateCents ? (row.rateCents / 100).toFixed(2) : ""))).toEqual(
      logged.map((row) => (row["Rate (USD)"] === "0.00" ? "" : row["Rate (USD)"])),
    );
  });

  it("works for someone who has nothing yet", async () => {
    const { store: empty } = await memoryStore();
    const nothing = await empty.read(async (tx) => takeOut(tx, await meOf(tx), SAMPLE_NOW));
    expect(nothing).toHaveLength(16);
  });
});
