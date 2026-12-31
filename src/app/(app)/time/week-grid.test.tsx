// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Block, DayBlocks } from "@/domain/day";
import { addDays } from "@/domain/time";
import { weekGrid } from "@/domain/week";
import { WeekLinks } from "@/ui/week-links";
import type { TimeProject } from "@/server/time";
import { projectChoices, saveEntry, setLength } from "../_time/actions";
import { AddTimeProvider } from "../_time/add-time";
import { WeekGrid } from "./week-grid";

vi.mock("../_time/actions", () => ({
  projectChoices: vi.fn(async () => PROJECTS),
  saveEntry: vi.fn(async () => ({ ok: true })),
  setLength: vi.fn(async () => ({ ok: true })),
  removeEntry: vi.fn(),
  start: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const MONDAY = "2026-12-07";
const TODAY = "2026-12-09";

const project = (over: Partial<TimeProject>): TimeProject => ({
  id: "booking",
  name: "Online booking",
  clientId: "harbor",
  clientName: "Harbor Dental",
  color: "sun",
  noteRequired: false,
  tasks: [],
  ...over,
});
const PROJECTS = [project({}), project({ id: "site", name: "New website", clientName: "Calloway", clientId: "c" })];
const OWNER = { userId: "me", workspaceId: "here", workspaceName: "Pike" };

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

const show = (days: DayBlocks[] = WEEK, projects = PROJECTS) => {
  vi.mocked(projectChoices).mockResolvedValue(projects);
  render(
    <AddTimeProvider owner={OWNER} projects={projects}>
      <WeekGrid week={weekGrid(days)} today={TODAY} currency="USD" showMoney />
    </AddTimeProvider>,
  );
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

const HARBOR = "Harbor Dental, Online booking,";
const cell = (name: string) => table().getByRole("button", { name: `${HARBOR} ${name}` });
const typing = () => table().getByRole("textbox");

test("an empty day takes hours where it stands", async () => {
  const user = show();
  await press(user, `${HARBOR} Wednesday, add time`);
  await user.keyboard("1:30{Enter}");
  expect(vi.mocked(saveEntry).mock.calls[0]?.[0]).toMatchObject({
    id: null,
    projectId: "booking",
    date: TODAY,
    minutes: 90,
    start: null,
  });
});

test("typing over a day with one entry changes its length", async () => {
  const user = show();
  cell("Monday, 3:00").focus();
  await user.keyboard("90m{Tab}");
  expect(setLength).toHaveBeenCalledWith({ id: "a", minutes: 90 });
  expect(document.activeElement).toBe(cell("Tuesday, 1:45"));
});

test("arrow keys move between days, and Escape leaves a day as it was", async () => {
  const user = show();
  cell("Monday, 3:00").focus();
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(document.activeElement).toBe(cell("Wednesday, add time"));
  await user.keyboard("2{Escape}");
  expect(document.activeElement).toBe(cell("Wednesday, add time"));
  expect(saveEntry).not.toHaveBeenCalled();
});

test("typing over several entries opens them instead of guessing", async () => {
  const user = show();
  cell("Tuesday, 1:45").focus();
  await user.keyboard("2");
  expect(screen.getByRole("dialog", { name: `${HARBOR} Tuesday` })).toBeTruthy();
  expect(setLength).not.toHaveBeenCalled();
});

test("hours that make no sense stay in the cell with the reason", async () => {
  const user = show();
  cell("Monday, 3:00").focus();
  await user.keyboard("1:99{Enter}");
  expect(screen.getByRole("alert").textContent).toContain(`${HARBOR} Monday:`);
  expect(typing()).toHaveProperty("value", "1:99");
  expect(setLength).not.toHaveBeenCalled();
});

test("what the server refuses comes back with its reason", async () => {
  vi.mocked(setLength).mockResolvedValueOnce({ ok: false, error: "You already have Northline." });
  const user = show();
  cell("Monday, 3:00").focus();
  await user.keyboard("5{Enter}");
  expect((await screen.findByRole("alert")).textContent).toContain("You already have Northline.");
  expect(typing()).toHaveProperty("value", "5");
});

test.each([
  ["on an invoice", { billed: true }],
  ["approved", { approved: true }],
])("time that is %s can't be typed over, and says why", async (why, over) => {
  const user = show(WEEK.map((day, i) => (i === 0 ? { ...day, blocks: [block(over)] } : day)));
  cell(`Monday, 3:00, ${why}`).focus();
  await user.keyboard("5");
  expect(screen.getByRole("alert").textContent).toContain(why);
  expect(table().queryByRole("textbox")).toBeNull();
});

test("a client who wants a note gets the window, with the hours filled in", async () => {
  const user = show(WEEK, [project({ noteRequired: true })]);
  cell("Wednesday, add time").focus();
  await user.keyboard("2{Enter}");
  expect(screen.getByRole("dialog", { name: "Add time" })).toBeTruthy();
  expect(field("Day")).toBe(TODAY);
  expect(field("Length")).toBe("2:00");
  expect(screen.getByText(/Harbor Dental wants a note on every entry/)).toBeTruthy();
  expect(saveEntry).not.toHaveBeenCalled();
});

test("a project with no time this week can be given a row", async () => {
  const user = show();
  await user.click(screen.getByRole("button", { name: "Add a row" }));
  await user.selectOptions(screen.getByLabelText("Client and project"), "site");
  await user.click(screen.getByRole("button", { name: "Add this row" }));
  expect(table().getByRole("button", { name: "Calloway, New website, Monday, add time" })).toBeTruthy();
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
