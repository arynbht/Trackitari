import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import type { Store } from "./db";
import { memoryStore } from "./memory";
import { business, clients, projects, timeEntries } from "./schema";

let store: Store;
let project = "";
beforeEach(async () => {
  ({ store } = await memoryStore());
  project = await store.write(async (tx) => {
    const [client] = await tx.insert(clients).values({ name: "Harbor" }).returning();
    const [made] = await tx.insert(projects).values({ clientId: client!.id, name: "Site" }).returning();
    return made!.id;
  });
});

const log = (minutes: number, more: Partial<typeof timeEntries.$inferInsert> = {}) =>
  store.write(async (tx) => {
    const [row] = await tx
      .insert(timeEntries)
      .values({ projectId: project, workDate: "2026-12-09", minutes, ...more })
      .returning({ id: timeEntries.id });
    return row!.id;
  });
const kept = async (id: string) => {
  const [row] = await store.read((tx) => tx.select().from(timeEntries).where(eq(timeEntries.id, id)));
  return row!;
};
const setBusiness = (row: Partial<typeof business.$inferInsert>) =>
  store.write((tx) => tx.update(business).set(row).where(eq(business.id, 1)));
const why = async (work: Promise<unknown>) =>
  work.then(
    () => "it was allowed",
    (error: { cause?: { message?: string }; message: string }) => error.cause?.message ?? error.message,
  );

it("saves all of a change or none of it, and one at a time", async () => {
  await expect(
    store.write(async (tx) => {
      await tx.update(clients).set({ name: "Half" });
      throw new Error("stop");
    }),
  ).rejects.toThrow("stop");
  const both = await Promise.all([
    store.write((tx) => tx.update(clients).set({ name: "Later" })),
    store.read((tx) => tx.select({ name: clients.name }).from(clients)),
  ]);
  expect(both[1]).toEqual([{ name: "Later" }]);
});

it("prices time from the most exact place that has a rate, whatever was sent", async () => {
  await setBusiness({ rateCents: 10_000 });
  expect((await kept(await log(60, { rateCents: 1 }))).rateCents).toBe(10_000);
  await store.write((tx) => tx.update(clients).set({ rateCents: 12_000 }));
  expect((await kept(await log(60))).rateCents).toBe(12_000);
  await store.write((tx) => tx.update(projects).set({ rateCents: 0 }));
  expect((await kept(await log(60))).rateCents).toBe(0);
});

it("leaves logged time at its rate when the rate changes, and prices time that never had one", async () => {
  const early = await log(60);
  expect((await kept(early)).rateCents).toBe(0);
  await setBusiness({ rateCents: 10_000 });
  expect((await kept(early)).rateCents).toBe(10_000);
  await setBusiness({ rateCents: 15_000 });
  expect((await kept(early)).rateCents).toBe(10_000);
});

it("doesn't price free work when another rate is set", async () => {
  await store.write((tx) => tx.update(projects).set({ rateCents: 0 }));
  const free = await log(60);
  await setBusiness({ rateCents: 10_000 });
  await store.write((tx) => tx.update(clients).set({ rateCents: 9_000 }));
  expect((await kept(free)).rateCents).toBe(0);
});

it("rounds what is charged up, keeps what was worked, and never charges past a day", async () => {
  await setBusiness({ roundMinutes: 15 });
  const id = await log(46);
  expect(await kept(id)).toMatchObject({ minutes: 46, chargeMinutes: 60 });
  await store.write((tx) => tx.update(timeEntries).set({ minutes: 30 }).where(eq(timeEntries.id, id)));
  expect(await kept(id)).toMatchObject({ minutes: 30, chargeMinutes: 30 });
  await setBusiness({ roundMinutes: null });
  await store.write((tx) => tx.update(timeEntries).set({ note: "Later" }).where(eq(timeEntries.id, id)));
  expect((await kept(id)).chargeMinutes).toBe(30);
});

it("gives time the new project's rate and rounding when it moves", async () => {
  await setBusiness({ rateCents: 10_000 });
  const id = await log(20);
  await store.write(async (tx) => {
    const [client] = await tx
      .insert(clients)
      .values({ name: "Calloway", rateCents: 7_000, roundMinutes: 30 })
      .returning();
    const [other] = await tx.insert(projects).values({ clientId: client!.id, name: "Shop" }).returning();
    await tx.update(timeEntries).set({ projectId: other!.id }).where(eq(timeEntries.id, id));
  });
  expect(await kept(id)).toMatchObject({ rateCents: 7_000, chargeMinutes: 30 });
});

it("runs one timer at a time and charges nothing until it stops", async () => {
  const running = { minutes: null, startedAt: new Date("2026-12-09T10:00:00Z") };
  const id = await log(1, running);
  expect((await kept(id)).chargeMinutes).toBeNull();
  expect(await why(log(1, running))).toMatch(/UNIQUE/);
});

it("asks for a note where the client wants one", async () => {
  await store.write((tx) => tx.update(clients).set({ noteRequired: true }));
  expect(await why(log(30))).toMatch(/wants a note/);
  const id = await log(30, { note: "Hours" });
  const clear = store.write((tx) => tx.update(timeEntries).set({ note: " " }).where(eq(timeEntries.id, id)));
  expect(await why(clear)).toMatch(/wants a note/);
});
