import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { clientLinks } from "@/db/schema";
import { messageFrom } from "./action";
import { linkAgain, saveEstimate, sendEstimate } from "./estimates";
import { hashToken } from "./tokens";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  vi.stubEnv("APP_URL", "https://time.example");
  d = await testDatabase();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await d.close();
});

const NOW = new Date("2026-12-09T15:00:00Z");

test("a sent estimate gives a new link, and the one before keeps working", async () => {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const lines = [{ description: "Domain name", amountCents: 2500 }];
  const draft = { id: null, clientId: ws.clientId, title: "Booking page", validUntil: null, lines };
  const id = await run((tx) => saveEstimate(tx, member, draft));
  const again = () => run((tx) => linkAgain(tx, member, id, NOW));
  await expect(again().catch(messageFrom)).resolves.toBe("Send this estimate first. Then it has a link.");

  await run((tx) => sendEstimate(tx, member, id, NOW));
  const urls = [await again(), await again()];
  expect(new Set(urls).size).toBe(2);
  const links = await run((tx) => tx.select().from(clientLinks).where(eq(clientLinks.clientId, ws.clientId)));
  const hashes = urls.map((url) => hashToken(url.replace("https://time.example/c/", "")));
  expect(new Set(links.map((link) => link.tokenHash))).toEqual(new Set(hashes));
  expect(links.every((link) => link.revokedAt === null)).toBe(true);
});

test("a member can't get one, whatever the app believes about them", async () => {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const lines = [{ description: "Domain name", amountCents: 2500 }];
  const id = await d.as(ws.owner, async (tx) => {
    const draft = { id: null, clientId: ws.clientId, title: "Booking page", validUntil: null, lines };
    const made = await saveEstimate(tx, owner, draft);
    await sendEstimate(tx, owner, made, NOW);
    return made;
  });
  const userId = await d.join(ws.id, "member");
  for (const canManage of [false, true]) {
    const work = d.as(userId, (tx) => linkAgain(tx, { ...owner, userId, role: "member", canManage }, id, NOW));
    await expect(work).rejects.toThrow();
  }
  expect(await d.db.select().from(clientLinks).where(eq(clientLinks.clientId, ws.clientId))).toEqual([]);
});
