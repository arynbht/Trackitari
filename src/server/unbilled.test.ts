import { afterAll, beforeAll, expect, test } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { timeEntries } from "@/db/schema";
import { invoiceForMember } from "./document";
import { draftInvoice } from "./invoices";
import { approveWeek } from "./team";
import { unbilledByClient } from "./unbilled";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const NOW = new Date("2026-12-09T18:47:00Z");

test("a team member's hours wait for approval, and a manager's don't", async () => {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const log = async (role: "manager" | "member", minutes: number) => {
    const userId = await d.join(ws.id, role);
    const entry = { workspaceId: ws.id, userId, projectId: ws.projectId, workDate: "2026-12-04", minutes };
    await d.as(userId, (tx) => tx.insert(timeEntries).values({ ...entry, source: "typed", note: role }));
    return userId;
  };
  const unbilled = async () => (await run((tx) => unbilledByClient(tx, ws.id)))[0]?.cents ?? 0;
  const billedNotes = () =>
    run(async (tx) => {
      const id = await draftInvoice(tx, owner, ws.clientId, NOW);
      return (await invoiceForMember(tx, owner, id))?.document.lines.map((line) => line.description);
    });

  await log("manager", 60);
  const helper = await log("member", 120);
  expect(await unbilled()).toBe(10000);
  expect(await billedNotes()).toEqual(["manager"]);

  await run((tx) => approveWeek(tx, owner, helper, "2026-11-30"));
  expect(await unbilled()).toBe(20000);
  expect((await billedNotes())?.toSorted()).toEqual(["manager", "member"]);
});
