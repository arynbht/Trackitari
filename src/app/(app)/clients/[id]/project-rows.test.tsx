// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { ProjectWork } from "@/domain/budget";
import type { ProjectSummary } from "@/server/projects";
import { ProjectRows, type ProjectLine } from "./project-rows";

vi.mock("../../projects/actions", () => ({ saveProject: vi.fn(async () => ({ ok: true, data: "p9" })) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(cleanup);

const booking: ProjectSummary = {
  id: "p1",
  name: "Online booking",
  code: "HAR-2",
  startsOn: "2026-11-09",
  minutes: 31 * 60 + 15,
  budgetMinutes: 40 * 60,
  budgetCents: null,
  budgetEvery: "once",
  fixedCents: null,
  unbilledCents: 234000,
  rateCents: null,
  billable: true,
  repos: [],
  archived: false,
};
const work: ProjectWork = {
  name: "Online booking",
  finished: false,
  budget: { kind: "hours", minutes: 2400, every: "once" },
  minutes: booking.minutes,
  cents: 0,
  allMinutes: booking.minutes,
  rateCents: 12000,
  tasks: [],
};
const line = (project: Partial<ProjectSummary> = {}, own: Partial<ProjectWork> = {}): ProjectLine => ({
  project: { ...booking, ...project },
  work: { ...work, name: project.name ?? work.name, finished: project.archived ?? false, ...own },
});

const show = (projects: ProjectLine[], canManage = true) =>
  render(<ProjectRows clientId="c1" projects={projects} currency="USD" canManage={canManage} />);
const row = () => screen.getByRole("listitem");
const bar = () => row().querySelector<HTMLElement>("[data-bar] i");

test("a project opens from its row, with a bar for its budget and words beside it", () => {
  show([line()]);
  expect(screen.getByRole("link", { name: "Online booking" }).getAttribute("href")).toBe("/projects/p1");
  expect(row().textContent).toContain("31:15of 40:00 agreed");
  expect(row().textContent).toContain("HAR-2, $120 an hour");
  expect(row().textContent).toContain("$2,340not billed");
  expect(bar()?.style.width).toBe("78.125%");
});

test("past the budget it says how far over, and before that when it won't fit", () => {
  show([line({}, { minutes: 43 * 60 + 5 })]);
  expect(row().textContent).toContain("43:05of 40:00 agreed");
  expect(screen.getByText("3:05 over its 40:00")).toBeTruthy();
  expect(bar()?.style.width).toBe("100%");
  cleanup();
  show([line({}, { tasks: [{ estimateMinutes: 600, minutes: 0, done: false, rateCents: 0 }] })]);
  expect(screen.getByText("Heading 1:15 over")).toBeTruthy();
});

test("a monthly budget, a budget in money, a fixed price and none at all each say what they are", () => {
  const says = (project: Partial<ProjectSummary>, own: Partial<ProjectWork>) => {
    cleanup();
    show([line(project, own)]);
    return row().textContent;
  };
  const monthly = says(
    { budgetEvery: "month" },
    { budget: { kind: "hours", minutes: 240, every: "month" }, minutes: 60 },
  );
  expect(monthly).toContain("$120 an hour, repeats monthly");
  expect(monthly).toContain("1:00of 4:00 a month");
  expect(says({}, { budget: { kind: "money", cents: 500000, every: "once" }, cents: 250000 })).toContain(
    "$2,500of $5,000 agreed",
  );
  const priced = says(
    { fixedCents: 180000, billable: false },
    { budget: { kind: "price", cents: 180000 }, minutes: 600 },
  );
  expect(priced).toContain("fixed price");
  expect(priced).toContain("10:00 put in so far");
  expect(priced).toContain("$1,800agreed");
  expect(says({}, { budget: { kind: "none" } })).toContain("31:15logged");
  expect(bar()).toBeNull();
});

test("a member sees their own hours, no money and nothing to change", () => {
  show([line({ unbilledCents: null })], false);
  expect(row().textContent).toContain("31:15logged by you");
  expect(row().textContent).not.toContain("$");
  expect(row().textContent).not.toContain("40:00");
  expect(bar()).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});

test("a few archived projects stay in sight with how they ended, and many wait until asked for", () => {
  const old = (n: number) => line({ id: `o${n}`, name: `Old site ${n}`, archived: true });
  show([old(1)]);
  expect(row().textContent).toContain("Came in under its 40:00");
  cleanup();
  show([line(), old(1), old(2), old(3)]);
  expect(screen.queryByText("Old site 1")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show 3 archived projects" }));
  expect(screen.getByText("Old site 1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide archived projects" }));
  expect(screen.queryByText("Old site 1")).toBeNull();
});

test("with no projects, it asks for the first one", () => {
  show([]);
  fireEvent.click(screen.getByRole("button", { name: "Add your first project" }));
  expect(screen.getByRole("dialog").textContent).toContain("Add a project");
});
