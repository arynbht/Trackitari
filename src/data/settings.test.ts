import { expect, test } from "vitest";
import { atWork, toldWhy } from "@test/at-work";
import { loadBank, saveBank } from "./bank";
import { find } from "./find";
import { contacts, tasks } from "./schema";
import { loadSettings, saveSettings } from "./settings";
import { hideGuide, setupGuide } from "./setup-guide";

test("each part of the settings is saved on its own", async () => {
  const { run } = await atWork();
  await run((tx) => saveSettings(tx, { name: "Pike Software", address: "118 Wharf Street" }));
  await run((tx) => saveSettings(tx, { rateCents: 10000, currency: "EUR", roundMinutes: 15 }));
  expect(await run(loadSettings)).toMatchObject({
    name: "Pike Software",
    address: "118 Wharf Street",
    rateCents: 10000,
    currency: "EUR",
    roundMinutes: 15,
    timezone: "UTC",
  });
});

test("a time zone or currency that does not exist is refused", async () => {
  const { run } = await atWork();
  expect(await toldWhy(run((tx) => saveSettings(tx, { timezone: "Mars/Olympus" })))).toBe(
    "Choose a time zone from the list.",
  );
  expect(await toldWhy(run((tx) => saveSettings(tx, { currency: "ZZQ" })))).toBe("Choose a currency from the list.");
});

test("the guide ticks what is done, and goes once everything is or it is put away", async () => {
  const { run, log } = await atWork();
  const done = async () => (await run(setupGuide))?.map((step) => step.done);
  expect(await done()).toEqual([false, true, true, false, false, false]);
  await run((tx) => saveSettings(tx, { rateCents: 0, address: "1 High Street" }));
  expect(await done()).toEqual([true, true, true, false, false, false]);
  await run((tx) => saveSettings(tx, { claudeCode: true }));
  await run(async (tx) => saveBank(tx, { ...(await loadBank(tx)), accountNumber: "12345678" }));
  expect(await done()).toEqual([true, true, true, true, false, true]);
  await log(1);
  expect(await done()).toBeUndefined();
  const other = await atWork();
  await other.run(hideGuide);
  expect(await other.run(setupGuide)).toBeNull();
});

test("a word finds the client, the project and the person, and % means only itself", async () => {
  const { run, clientId, projectId, log } = await atWork();
  await run(async (tx) => {
    await tx.insert(contacts).values({ clientId, name: "Priya Nair", email: "priya@harbor.example" });
    await tx.insert(tasks).values({ projectId, name: "Driver calls at 100%" });
  });
  const titles = async (text: string) => (await run((tx) => find(tx, text))).map((row) => row.title);
  expect(await titles("harbor")).toEqual(["Harbor", "Project", "Priya Nair"]);
  expect(await titles("PRIYA")).toEqual(["Priya Nair"]);
  expect(await titles("0%")).toEqual(["Driver calls at 100%"]);
  expect(await titles("%%")).toEqual([]);
  const note = `${"meeting ".repeat(9)}1234567😀 and more`;
  expect(note.slice(0, 80).isWellFormed()).toBe(false);
  await log(1, { note });
  expect(await titles("meeting")).toEqual([note]);
});
