import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { atWork, only, toldWhy } from "@test/at-work";
import { listClients, saveClient, type ClientInput } from "./clients";
import { clients, projects } from "./schema";

const DETAILS = {
  name: "Marsh Bakery",
  email: "pay@marsh.example",
  address: "1 Mill Lane",
  color: "coral",
  rateCents: 12000,
  paymentTermsDays: 14,
} as const;
const NEW: ClientInput = { id: null, ...DETAILS, firstProject: "" };

async function setUp() {
  const at = await atWork();
  const save = (more: Partial<ClientInput> = {}) => at.run((tx) => saveClient(tx, { ...NEW, ...more }));
  const saved = (id: string) => at.run(async (tx) => only(await tx.select().from(clients).where(eq(clients.id, id))));
  const projectsOf = (id: string) => at.run((tx) => tx.select().from(projects).where(eq(projects.clientId, id)));
  return { ...at, save, saved, projectsOf, list: () => at.run(listClients) };
}

describe("the list of clients", () => {
  test("only finished, billable hours are waiting to be billed, and projects never multiply them", async () => {
    const { clientId, run, log, list } = await setUp();
    await log(1);
    await log(1);
    await log(1, { billable: false });
    await log(0, { minutes: null, startedAt: new Date("2026-12-09T09:00:00Z") });
    await run((tx) => tx.insert(projects).values({ clientId, name: "Second" }));
    expect(await list()).toMatchObject([{ unbilledCents: 20000, projectCount: 2, archived: false }]);
  });

  test("an archived client says so", async () => {
    const { run, list } = await setUp();
    await run((tx) => tx.update(clients).set({ archivedAt: new Date() }));
    expect(await list()).toMatchObject([{ archived: true, color: "sun" }]);
  });
});

describe("saving a client", () => {
  test("a new client keeps what was typed and has a General project at once", async () => {
    const { save, saved, projectsOf } = await setUp();
    const id = await save();
    expect(await saved(id)).toMatchObject(DETAILS);
    expect(await projectsOf(id)).toMatchObject([{ name: "General" }]);
    expect(await projectsOf(await save({ name: "Fern", firstProject: "Website" }))).toMatchObject([
      { name: "Website" },
    ]);
  });

  test("changing a client changes it and makes no second project", async () => {
    const { save, saved, projectsOf } = await setUp();
    const id = await save();
    await save({ id, name: "Marsh Bakehouse", rateCents: null });
    expect(await saved(id)).toMatchObject({ name: "Marsh Bakehouse", rateCents: null });
    expect(await projectsOf(id)).toHaveLength(1);
  });

  test("two clients can't have the same name, however it is capitalised", async () => {
    const { save, clientId } = await setUp();
    await save();
    expect(await toldWhy(save({ name: "marsh bakery" }))).toBe("You already have a client called Marsh Bakery.");
    expect(await toldWhy(save({ id: clientId }))).toBe("You already have a client called Marsh Bakery.");
  });

  test("a client's own rounding and need for a note are kept, and left alone when not given", async () => {
    const { save, saved } = await setUp();
    const id = await save({ roundMinutes: 15, noteRequired: true });
    await save({ id });
    expect(await saved(id)).toMatchObject({ roundMinutes: 15, noteRequired: true });
    await save({ id, roundMinutes: null, noteRequired: false });
    expect(await saved(id)).toMatchObject({ roundMinutes: null, noteRequired: false });
  });
});
