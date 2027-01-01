import { expect, test } from "vitest";
import { atWork, toldWhy } from "@test/at-work";
import { clients, projects } from "./schema";
import { loadSettings } from "./settings";
import { regionCurrency, startDay, usualCurrency } from "./start";

test("the currency is the one this computer's region uses", () => {
  expect(["en-US", "en-GB", "de-DE", "en-IN", "pt-BR", "de-CH", "bg-BG"].map(usualCurrency)).toEqual([
    "USD",
    "GBP",
    "EUR",
    "INR",
    "BRL",
    "CHF",
    "EUR",
  ]);
});

test("it is US dollars when the region says nothing or uses a currency the app can't keep", () => {
  expect(["de", "en", "ja-JP", "ko-KR", "ar-KW", "es-419", "C"].map(usualCurrency)).toEqual(Array(7).fill("USD"));
  expect(regionCurrency("de")).toBeNull();
  expect(regionCurrency("ja-JP")).toBeNull();
  expect(regionCurrency("en-US")).toBe("USD");
});

const STARTED = { name: "Pike Software", rateCents: 11_000, currency: "EUR", timezone: "Europe/Lisbon" };
const NOW = new Date("2026-12-09T15:00:00Z");

test("starting keeps the business and the first client, with a project to log time on", async () => {
  const { run } = await atWork();
  await run((tx) =>
    startDay(tx, { ...STARTED, folderIds: [], client: { name: "Marsh Bakery", color: "mint", rateCents: null } }, NOW),
  );
  expect(await run(loadSettings)).toMatchObject({ ...STARTED, started: true });
  const saved = await run((tx) => tx.select().from(clients));
  const marsh = saved.find((client) => client.name === "Marsh Bakery");
  expect(marsh).toMatchObject({ color: "mint", rateCents: null });
  const own = (await run((tx) => tx.select().from(projects))).filter((project) => project.clientId === marsh?.id);
  expect(own.map((project) => project.name)).toEqual(["General"]);
});

test("a client who can't be saved leaves nothing saved", async () => {
  const { run } = await atWork();
  const client = { name: "harbor", color: "sun" as const, rateCents: null };
  expect(await toldWhy(run((tx) => startDay(tx, { ...STARTED, folderIds: [], client }, NOW)))).toBe(
    "You already have a client called Harbor.",
  );
  expect(await run(loadSettings)).toMatchObject({ name: "", started: false });
});
