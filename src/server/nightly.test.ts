import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { testDatabase } from "@test/database";
import { recurringInvoices } from "@/db/schema";
import type * as client from "@/db/client";
import { nightly } from "./nightly";

let d: Awaited<ReturnType<typeof testDatabase>>;
vi.mock("@/db/client", async (original) => ({
  ...(await original<typeof client>()),
  asService: (work: Parameters<typeof d.asServer>[0]) => d.asServer(work),
}));
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

test("one workspace that can't be worked on doesn't stop the others", async () => {
  const noise = vi.spyOn(console, "error").mockImplementation(() => {});
  const broken = await d.workspace("Broken");
  const fine = await d.workspace("Fine");
  await d.as(fine.owner, (tx) =>
    tx.insert(recurringInvoices).values({
      workspaceId: fine.id,
      clientId: fine.clientId,
      description: "Hosting",
      amountCents: 5000,
      dayOfMonth: 1,
      nextOn: "2026-12-01",
    }),
  );
  // Only possible for a row saved before time zones were checked.
  await d.db.execute(sql`alter table public.workspaces disable trigger known_timezone`);
  await d.db.execute(sql`update public.workspaces set timezone = 'Not/AZone' where id = ${broken.id}`);
  await d.db.execute(sql`alter table public.workspaces enable trigger known_timezone`);

  expect(await nightly(new Date("2026-12-09T06:10:00Z"))).toBe(1);
  const [bill] = await d.as(fine.owner, (tx) =>
    tx.select().from(recurringInvoices).where(eq(recurringInvoices.workspaceId, fine.id)),
  );
  expect(bill?.nextOn).toBe("2027-01-01");
  noise.mockRestore();
});

test("weeks that were missed are all billed on one night", async () => {
  const ws = await d.workspace("Weekly");
  await d.as(ws.owner, (tx) =>
    tx.insert(recurringInvoices).values({
      workspaceId: ws.id,
      clientId: ws.clientId,
      description: "Support",
      amountCents: 5000,
      every: "week",
      dayOfMonth: null,
      nextOn: "2026-08-03",
    }),
  );
  const noise = vi.spyOn(console, "error").mockImplementation(() => {});
  await nightly(new Date("2026-12-09T06:10:00Z"));
  noise.mockRestore();
  const [bill] = await d.as(ws.owner, (tx) =>
    tx.select().from(recurringInvoices).where(eq(recurringInvoices.workspaceId, ws.id)),
  );
  expect(bill?.nextOn).toBe("2026-12-14");
});
