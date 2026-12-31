// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Block, DayBlocks } from "@/domain/day";
import { addDays } from "@/domain/time";
import { weekGrid } from "@/domain/week";
import { WeekLinks } from "@/ui/week-links";
import { WeekGrid } from "./week-grid";

vi.mock("../_time/actions", () => ({
  projectChoices: vi.fn(async () => []),
  saveEntry: vi.fn(),
  removeEntry: vi.fn(),
  start: vi.fn(),
}));

afterEach(cleanup);

const MONDAY = "2026-12-07";
const TODAY = "2026-12-09";

const block = (over: Partial<Block>): Block => ({
  id: "a",
  kind: "done",
  projectId: "booking",
  projectName: "Online booking",
  clientName: "Harbor Dental",
  color: "sun",
  start: 540,
  minutes: 180,
  chargeMinutes: over.minutes ?? 180,
  billable: true,
  rateCents: 12000,
  note: "Booking calendar",
  source: "",
  billed: false,
  ...over,
});

const WEEK: DayBlocks[] = Array.from({ length: 7 }, (_, i) => ({ date: addDays(MONDAY, i), blocks: [], commits: [] }));
WEEK[0]?.blocks.push(block({}));
WEEK[1]?.blocks.push(
  block({ id: "b", start: 500, minutes: 75, note: "Reminder texts" }),
  block({ id: "c", start: null, minutes: 30, note: "Phone call" }),
);

const show = (days: DayBlocks[] = WEEK) => {
  render(<WeekGrid week={weekGrid(days)} today={TODAY} currency="USD" showMoney />);
  return userEvent.setup();
};
const table = () => within(screen.getByRole("table"));
const press = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(table().getByRole("button", { name }));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;

test("the week is a table with a header for each project and each day", () => {
  show();
  expect(table().getByRole("rowheader", { name: /Harbor Dental.*Online booking/ })).toBeTruthy();
  expect(table().getByRole("columnheader", { name: "Mon 7" })).toBeTruthy();
  expect(table().getByRole("columnheader", { name: "Sun 13" })).toBeTruthy();
});

test("each time in the table is a button that says whose it is, which day and how long", () => {
  show();
  expect(table().getByRole("button", { name: "Harbor Dental, Online booking, Monday, 3:00" })).toBeTruthy();
  expect(table().getByRole("button", { name: "Harbor Dental, Online booking, Tuesday, 1:45" })).toBeTruthy();
});

test("time can be added on an empty day up to today, and not on a day to come", () => {
  show();
  expect(table().getByRole("button", { name: "Harbor Dental, Online booking, Wednesday, add time" })).toBeTruthy();
  expect(table().queryByRole("button", { name: /Thursday/ })).toBeNull();
});

test("a day with one entry opens that entry", async () => {
  const user = show();
  await press(user, "Harbor Dental, Online booking, Monday, 3:00");
  expect(screen.getByRole("dialog", { name: "Change this time" })).toBeTruthy();
  expect(field("What you did")).toBe("Booking calendar");
  expect(field("Day")).toBe(MONDAY);
});

test("a day with several entries lists them, and each one opens", async () => {
  const user = show();
  await press(user, "Harbor Dental, Online booking, Tuesday, 1:45");
  const list = within(screen.getByRole("dialog", { name: "Harbor Dental, Online booking, Tuesday" }));
  expect(list.getByRole("button", { name: /Reminder texts.*8:20 am to 9:35 am.*1:15/ })).toBeTruthy();

  await user.click(list.getByRole("button", { name: /Phone call.*No set time.*0:30/ }));
  expect(screen.getByRole("dialog", { name: "Change this time" })).toBeTruthy();
  expect(field("What you did")).toBe("Phone call");
});

test("an empty day opens a new entry on that day", async () => {
  const user = show();
  await press(user, "Harbor Dental, Online booking, Wednesday, add time");
  expect(screen.getByRole("dialog", { name: "Add time" })).toBeTruthy();
  expect(field("Day")).toBe(TODAY);
});

test("on a phone each day is its own list under the day's name", async () => {
  const user = show();
  const tuesday = within(screen.getByRole("region", { name: /Tuesday, December 8/ }));
  expect(tuesday.getByRole("button", { name: "Harbor Dental, Online booking, Tuesday, 1:45" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: /Thursday/ })).toBeNull();

  await user.click(tuesday.getByRole("button", { name: "Add time on Tuesday" }));
  expect(field("Day")).toBe("2026-12-08");
});

test("a week with nothing logged says so and offers to add time today", async () => {
  const user = show(WEEK.map((day) => ({ ...day, blocks: [] })));
  expect(screen.queryByRole("table")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Add time" }));
  expect(field("Day")).toBe(TODAY);
});

test("a past week links to the weeks on both sides of it", () => {
  render(<WeekLinks path="/time" monday="2026-11-30" today={TODAY} />);
  expect(screen.getByRole("link", { name: "Previous week" }).getAttribute("href")).toBe("/time?week=2026-11-23");
  expect(screen.getByRole("link", { name: "Next week" }).getAttribute("href")).toBe("/time?week=2026-12-07");
});

test("this week has no week after it to go to", () => {
  render(<WeekLinks path="/time" monday={MONDAY} today={TODAY} />);
  const next = screen.getByRole("link", { name: "Next week" });
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(next.getAttribute("href")).toBeNull();
});
