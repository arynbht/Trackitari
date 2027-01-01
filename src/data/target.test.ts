import { beforeEach, expect, it } from "vitest";
import { atWork, ME } from "@test/at-work";
import { whatWaits } from "./reminders";
import { saveSettings } from "./settings";
import { saveDaysOff, targetOf } from "./target";

const MONDAY = "2026-12-07";
let work: Awaited<ReturnType<typeof atWork>>;
beforeEach(async () => {
  work = await atWork();
});
const target = (monday = MONDAY) => work.run((tx) => targetOf(tx, monday));

it("is nothing until hours or money are asked for, and can be either", async () => {
  expect(await target()).toBeNull();
  await work.run((tx) => saveSettings(tx, { targetCents: 300_000 }));
  expect(await target()).toEqual({ minutes: null, cents: 300_000, workDays: "12345", daysOff: [] });
});

it("is never nothing or longer than a week", async () => {
  await expect(work.run((tx) => saveSettings(tx, { targetMinutes: 0 }))).rejects.toThrow();
  await expect(work.run((tx) => saveSettings(tx, { targetMinutes: 10_081 }))).rejects.toThrow();
  await expect(work.run((tx) => saveSettings(tx, { targetCents: 0 }))).rejects.toThrow();
});

it("knows every day off of its week, also one said on Today, and lets them be changed", async () => {
  await work.run((tx) => saveSettings(tx, { targetMinutes: 1800 }));
  await work.run((tx) => saveSettings(tx, { dayOff: "2026-12-08" }));
  await work.run((tx) => saveSettings(tx, { dayOff: "2026-12-09" }));
  await work.run((tx) => saveDaysOff(tx, "2026-12-14", ["2026-12-14", "2027-01-01"]));
  expect((await target())?.daysOff).toEqual(["2026-12-08", "2026-12-09"]);
  await work.run((tx) => saveDaysOff(tx, MONDAY, ["2026-12-10"]));
  expect((await target())?.daysOff).toEqual(["2026-12-10"]);
  expect((await target("2026-12-14"))?.daysOff).toEqual(["2026-12-14"]);
});

it("a day off is no working day without time, until it is taken back", async () => {
  await work.log(1, { workDate: "2026-12-09" });
  const asked = async () => (await work.run((tx) => whatWaits(tx, ME, new Date("2026-12-11T10:00:00Z")))).noTimeOn;
  await work.run((tx) => saveSettings(tx, { dayOff: "2026-12-10" }));
  expect(await asked()).toBeNull();
  await work.run((tx) => saveDaysOff(tx, MONDAY, []));
  expect(await asked()).toBe("2026-12-10");
});
