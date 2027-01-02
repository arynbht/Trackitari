import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { first, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { invoices, profiles, workspaces } from "@/db/schema";
import { messageFrom } from "./action";
import type { Member } from "./member";
import { loadSettings, saveProfile, saveWorkspace } from "./settings";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const BUSINESS = {
  name: "Pike Software",
  address: "118 Wharf Street\nPortland, ME",
  currency: "EUR",
  timezone: "Europe/Lisbon",
  defaultRateCents: 9550,
  paymentTermsDays: 14,
  invoicePrefix: "PIKE-",
  invoiceFooter: "Thank you.",
  roundMinutes: 6,
  mileRateTenths: 725,
  claudeNotes: true,
};

const PERSON = { name: "Jordan Pike", timezone: "America/Chicago", githubLogin: "jordan-pike" };

async function setUp() {
  const ws = await d.workspace();
  const member: Member = {
    userId: ws.owner,
    name: "Person",
    email: "",
    role: "owner",
    canManage: true,
    workspaceId: ws.id,
    workspaceName: "",
    currency: "USD",
    timezone: "UTC",
  };
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const business = () => run((tx) => tx.select().from(workspaces).where(eq(workspaces.id, ws.id))).then(first);
  const person = () => run((tx) => tx.select().from(profiles).where(eq(profiles.id, ws.owner))).then(first);
  return { ws, member, run, business, person };
}

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it saved.");
}

describe("the business settings", () => {
  test("an owner changes everything that goes on an invoice", async () => {
    const { member, run, business } = await setUp();
    await run((tx) => saveWorkspace(tx, member, BUSINESS));
    expect(await business()).toMatchObject(BUSINESS);
  });

  test("saving one part leaves the other as it was", async () => {
    const { member, run, business } = await setUp();
    await run((tx) => saveWorkspace(tx, member, BUSINESS));
    await run((tx) => saveWorkspace(tx, member, { invoiceFooter: "Paid by bank." }));
    expect(await business()).toMatchObject({ ...BUSINESS, invoiceFooter: "Paid by bank." });
  });

  test("a manager or a member is refused, whatever the app believes about them", async () => {
    const { ws, member, business } = await setUp();
    const before = await business();
    for (const role of ["manager", "member"] as const) {
      const userId = await d.join(ws.id, role);
      const honest: Member = { ...member, userId, role, canManage: role === "manager" };
      const forged: Member = { ...member, userId };
      for (const who of [honest, forged]) {
        const save = d.as(userId, (tx) => saveWorkspace(tx, who, BUSINESS));
        expect(await refused(save)).toBe("Only an owner can change the business and invoice settings.");
      }
    }
    expect(await business()).toEqual(before);
  });

  test("a time zone or currency that does not exist is refused", async () => {
    const { member, run } = await setUp();
    const zone = run((tx) => saveWorkspace(tx, member, { timezone: "Mars/Olympus" }));
    expect(await refused(zone)).toBe("Choose a time zone from the list.");
    const currency = run((tx) => saveWorkspace(tx, member, { currency: "ZZQ" }));
    expect(await refused(currency)).toBe("Choose a currency from the list.");
  });
});

describe("a person's own settings", () => {
  test("a person changes their name, time zone and GitHub username", async () => {
    const { member, run, person } = await setUp();
    await run((tx) => saveProfile(tx, member, PERSON));
    expect(await person()).toMatchObject(PERSON);
  });

  test("the GitHub username can be left empty, and the time zone can be UTC", async () => {
    const { member, run, person } = await setUp();
    await run((tx) => saveProfile(tx, member, { ...PERSON, timezone: "UTC", githubLogin: "" }));
    expect(await person()).toMatchObject({ timezone: "UTC", githubLogin: "" });
  });

  test("a member changes their own, and nobody else's", async () => {
    const { ws, member, person } = await setUp();
    const before = await person();
    const userId = await d.join(ws.id, "member");
    await d.as(userId, (tx) => saveProfile(tx, { ...member, userId, role: "member" }, PERSON));
    const other = d.as(userId, (tx) => saveProfile(tx, member, PERSON));
    expect(await refused(other)).toBe("That didn't save. Reload the page.");
    expect(await person()).toEqual(before);
  });

  test("a time zone that does not exist is refused", async () => {
    const { member, run, person } = await setUp();
    const save = run((tx) => saveProfile(tx, member, { ...PERSON, timezone: "Mars/Olympus" }));
    expect(await refused(save)).toBe("Choose a time zone from the list.");
    expect(await person()).toMatchObject({ timezone: "UTC" });
  });

  test("a username GitHub would not allow is refused", async () => {
    const { member, run } = await setUp();
    for (const githubLogin of ["-jordan", "jordan-", "jor--dan", "jor_dan", "jor dan", "a".repeat(40)]) {
      const save = run((tx) => saveProfile(tx, member, { ...PERSON, githubLogin }));
      expect(await refused(save), githubLogin).toBe(
        "A GitHub username is up to 39 letters, numbers and single hyphens, with no hyphen at either end.",
      );
    }
    await run((tx) => saveProfile(tx, member, { ...PERSON, githubLogin: "a".repeat(39) }));
  });
});

describe("what the page shows", () => {
  test("an owner gets their own settings and the business's, with the next invoice number", async () => {
    const { member, run } = await setUp();
    await run((tx) => saveWorkspace(tx, member, BUSINESS));
    await run((tx) => saveProfile(tx, member, PERSON));
    expect(await run((tx) => loadSettings(tx, member))).toEqual({
      profile: PERSON,
      business: { ...BUSINESS, nextInvoiceNumber: 1 },
    });
  });

  test("a manager or a member gets only their own", async () => {
    const { ws, member } = await setUp();
    for (const role of ["manager", "member"] as const) {
      const userId = await d.join(ws.id, role);
      const settings = await d.as(userId, (tx) => loadSettings(tx, { ...member, userId, role }));
      expect(settings.business).toBeNull();
    }
  });
});

test("the currency stays while a draft is in it", async () => {
  const { ws, member, run, business } = await setUp();
  const draft = { workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-12-01", dueDate: "2026-12-31" };
  await run((tx) => tx.insert(invoices).values(draft));
  const change = (currency: string) => run((tx) => saveWorkspace(tx, member, { currency }));
  await change("USD");
  expect(await refused(change("EUR"))).toMatch(/Send or delete your draft invoices/);
  await run((tx) => tx.delete(invoices));
  await change("EUR");
  expect((await business()).currency).toBe("EUR");
});
