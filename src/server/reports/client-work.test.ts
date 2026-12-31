import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { testDatabase } from "@test/database";
import { clients, notes } from "@/db/schema";
import { Refusal } from "../action";
import { clientAsked, clientReport, clientsToReport } from "./client-work";
import { books, DECEMBER, TODAY } from "./reports-fixture";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

type Books = Awaited<ReturnType<typeof books>>;
const read = (b: Books, money = false) =>
  b.run((tx) => {
    const client = { id: b.ws.clientId, name: "Test workspace client", color: "sun" };
    return clientReport(tx, b.owner, { client, money, span: DECEMBER });
  });

describe("the report for a client", () => {
  test("has the approved work by project and task, with its notes and the hours charged", async () => {
    const b = await books(d);
    const taskId = await b.task({ name: "Calendar" });
    await b.run((tx) => tx.update(clients).set({ roundMinutes: 30 }).where(eq(clients.id, b.ws.clientId)));
    await b.hour({ taskId, note: "Built the calendar", minutes: 50 });
    await b.hour({ note: "" });

    const { sheet } = await read(b);
    expect(sheet.sections.map((section) => [section.group, section.rows.map((row) => row.cells)])).toEqual([
      [["Project", "Calendar"], [["2026-12-09", "Built the calendar", 60]]],
      [["Project", "Everything else"], [["2026-12-09", "Work", 60]]],
    ]);
    expect(sheet.total).toEqual(["Total", null, 120]);
  });

  test("never holds another client, a person's name, a pay, a note about the client or money that wasn't asked for", async () => {
    const b = await books(d);
    const { projectId } = await b.harbor();
    await b.run((tx) =>
      tx
        .insert(notes)
        .values({ workspaceId: b.ws.id, clientId: b.ws.clientId, body: "Slow to pay", writtenBy: b.ws.owner }),
    );
    await b.hour({ projectId, note: "Secret work" });
    await b.approve(await b.hour({ note: "Fine to read" }, b.sam));
    await b.terms(b.sam, { contractor: true, payCents: 5432 });

    const report = JSON.stringify(await read(b));
    expect(report).toContain("Fine to read");
    for (const secret of ["Harbor", "Booking", "Secret work", "Sam", "Slow to pay", "5432", "10000", "money"]) {
      expect(report, secret).not.toContain(secret);
    }
  });

  test("leaves out hours nobody has approved, and says how many to whoever runs it", async () => {
    const b = await books(d);
    await b.hour();
    await b.hour({ minutes: 45, note: "Not checked" }, b.sam);

    const { sheet, attention } = await read(b);
    expect(JSON.stringify(sheet)).not.toContain("Not checked");
    expect(attention).toBe("0:45 more isn't approved yet, so it is left out.");
  });

  test("with money, hours are at their rate, free work is $0, and a fixed price and a credit are lines of their own", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 90000 });
    await b.hour();
    await b.hour({ billable: false });
    await b.hour({ projectId: price });
    const bill = await b.invoice({ cents: 90000, price });
    await b.invoice({ cents: 15000, credits: bill, date: "2026-12-11" });

    const { sheet, title } = await read(b, true);
    const amounts = sheet.sections.map((section) => [section.group[0], section.rows.map((row) => row.cells[3])]);
    expect(amounts).toEqual([
      ["Project", expect.arrayContaining([10000, 0])],
      ["Website", [null]],
      ["Fixed prices", [90000]],
      ["Credits", [-15000]],
    ]);
    expect(sheet.total).toEqual(["Total", null, 180, 85000]);
    expect(title).toBe("3:00 for Test workspace client this month, worth $850.");
  });

  test("a member can't make one", async () => {
    const b = await books(d);
    const client = { id: b.ws.clientId, name: "", color: "sun" };
    const asked = b.asSam((tx) => clientReport(tx, b.member, { client, money: false, span: DECEMBER }));
    await expect(asked).rejects.toThrow(Refusal);
  });
});

describe("what the address asks for", () => {
  test("whoever was worked for last comes first, and money stays out unless it is asked for", async () => {
    const b = await books(d);
    const harbor = await b.harbor();
    await b.hour({ projectId: harbor.projectId });
    const choices = await b.run((tx) => clientsToReport(tx, b.owner));

    expect(clientAsked({}, choices, TODAY)).toMatchObject({ client: { id: harbor.clientId }, money: false });
    expect(clientAsked({ client: b.ws.clientId, money: "yes" }, choices, TODAY)).toMatchObject({
      client: { id: b.ws.clientId },
      money: true,
    });
    expect(clientAsked({ client: "someone else's", money: "1" }, choices, TODAY)).toMatchObject({
      client: { id: harbor.clientId },
      money: false,
    });
  });
});
