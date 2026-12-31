import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import * as t from "@/db/schema";
import { setupGuide } from "./setup-guide";
import { newWorkspace, workspacesOf } from "./workspaces";

let d: Awaited<ReturnType<typeof testDatabase>>;

beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const done = (steps: Awaited<ReturnType<typeof setupGuide>>) =>
  steps?.filter((step) => step.done).map((step) => step.title);

test("a step is done when the facts say so, and the guide goes once an invoice was sent", async () => {
  const ws = await d.workspace();
  const me = ownerOf(ws);
  const guide = () => d.as(ws.owner, (tx) => setupGuide(tx, me));
  expect(done(await guide())).toEqual(["Add a client", "Add a project"]);

  await d.as(ws.owner, async (tx) => {
    await tx
      .update(t.workspaces)
      .set({ defaultRateCents: 0, address: "1 High Street" })
      .where(eq(t.workspaces.id, ws.id));
    await tx
      .insert(t.timeEntries)
      .values({ workspaceId: ws.id, userId: ws.owner, projectId: ws.projectId, workDate: "2026-12-09", minutes: 60 });
  });
  expect(done(await guide())).toHaveLength(4);

  await d.as(ws.owner, async (tx) => {
    const invoice = first(
      await tx
        .insert(t.invoices)
        .values({ workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-12-09", dueDate: "2026-12-31" })
        .returning(),
    );
    await tx.insert(t.invoiceLines).values({
      workspaceId: ws.id,
      invoiceId: invoice.id,
      position: 1,
      description: "Work",
      amountCents: 100,
    });
    await tx
      .update(t.invoices)
      .set({ number: sql`public.take_invoice_number(${ws.id})`, sentAt: new Date() })
      .where(eq(t.invoices.id, invoice.id));
  });
  expect(await guide()).toBeNull();
});

test("someone on the team has nothing to set up", async () => {
  const ws = await d.workspace();
  const helper = await d.join(ws.id, "member");
  expect(await d.as(helper, (tx) => setupGuide(tx, { ...ownerOf(ws), userId: helper, role: "member" }))).toBeNull();
});

test("a second workspace is mine, and starts empty", async () => {
  const ws = await d.workspace("First");
  const second = await d.as(ws.owner, (tx) => newWorkspace(tx, "Second", "UTC"));
  expect(await d.as(ws.owner, (tx) => workspacesOf(tx, ws.owner))).toMatchObject([
    { name: "First", role: "owner" },
    { id: second, name: "Second", role: "owner" },
  ]);
  expect(await d.as(ws.owner, (tx) => tx.$count(t.clients, eq(t.clients.workspaceId, second)))).toBe(0);
  const stranger = await d.person();
  expect(await d.as(stranger, (tx) => workspacesOf(tx, ws.owner))).toEqual([]);
});
