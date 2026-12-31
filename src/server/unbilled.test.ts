import { afterAll, beforeAll, expect, test } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { timeEntries } from "@/db/schema";
import { invoiceForMember } from "./document";
import { draftInvoice } from "./invoices";
import { daysOf } from "./days";
import { clientOf } from "./projects";
import { approveWeek, removeMember, weekOf } from "./team";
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

test("hours nobody approved stay unbilled after their person leaves, and a manager can still approve them", async () => {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const helper = await d.join(ws.id, "member");
  const entry = { workspaceId: ws.id, userId: helper, projectId: ws.projectId, workDate: "2026-12-04", minutes: 60 };
  await d.as(helper, (tx) => tx.insert(timeEntries).values({ ...entry, source: "typed" }));
  await run((tx) => removeMember(tx, owner, helper));

  expect(await run((tx) => unbilledByClient(tx, ws.id))).toEqual([]);
  const people = await run((tx) => weekOf(tx, owner, "2026-11-30"));
  expect(people.find((person) => person.userId === helper)).toMatchObject({ role: null, waitingMinutes: 60 });
  await run((tx) => approveWeek(tx, owner, helper, "2026-11-30"));
  expect((await run((tx) => unbilledByClient(tx, ws.id)))[0]?.cents).toBe(10000);
});

test("a team member's days carry no rates", async () => {
  const ws = await d.workspace();
  const userId = await d.join(ws.id, "member");
  const member = { ...ownerOf(ws), userId, role: "member" as const, canManage: false };
  await d.as(userId, (tx) =>
    tx
      .insert(timeEntries)
      .values({ workspaceId: ws.id, userId, projectId: ws.projectId, workDate: "2026-12-04", minutes: 60 }),
  );
  const days = await d.as(userId, (tx) => daysOf(tx, member, "2026-12-04", "2026-12-04", NOW));
  expect(days[0]?.blocks).toMatchObject([{ billable: true, rateCents: 0, minutes: 60 }]);
  const client = await d.as(userId, (tx) => clientOf(tx, member, ws.clientId));
  expect(client).toMatchObject({ rateCents: null, email: "" });
});
