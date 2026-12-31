import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import type * as client from "@/db/client";
import type { Db } from "@/db/client";
import { newClientLink } from "./client-links";
import { clientOverview } from "./client-page";
import { draftInvoice, saveLine, sendInvoice, updateDraft } from "./invoices";
import { creditInvoice } from "./invoices-credits";

let d: Awaited<ReturnType<typeof testDatabase>>;
vi.mock("@/db/client", async (original) => ({
  ...(await original<typeof client>()),
  asClientLink: (hash: string, work: (tx: Db) => Promise<unknown>) => d.asLink(hash, work),
}));
beforeAll(async () => {
  vi.stubEnv("APP_URL", "https://time.example");
  d = await testDatabase();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await d.close();
});

const NOW = new Date("2026-12-09T15:00:00Z");

test("a client's page lists what they were sent, and says which invoice a credit is for", async () => {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const url = await d.as(ws.owner, async (tx) => {
    const id = await draftInvoice(tx, owner, ws.clientId, NOW, { emptyIsFine: true });
    await saveLine(tx, owner, id, { description: "Setup", amountCents: 20_000 });
    await updateDraft(tx, owner, id, { termsDays: 365, discountCents: 0, taxBasisPoints: 0, note: "" });
    await sendInvoice(tx, owner, id, NOW);
    await creditInvoice(tx, owner, id, { netCents: 5000, reason: "Too much" }, NOW);
    // A draft stays the workspace's own.
    await draftInvoice(tx, owner, ws.clientId, NOW, { emptyIsFine: true });
    return newClientLink(tx, owner, ws.clientId, NOW);
  });
  const page = await clientOverview(url.split("/").at(-1)!);
  expect(page?.invoices).toMatchObject([
    { number: "INV-0001", creditFor: null, creditedCents: 5000, balanceCents: 15_000, status: "sent" },
    { number: "INV-0002", creditFor: "INV-0001", totalCents: 5000, balanceCents: 0, status: "credit" },
  ]);
  expect(await clientOverview("not a link")).toBeNull();
});
