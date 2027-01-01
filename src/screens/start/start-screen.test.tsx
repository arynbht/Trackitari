// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { calendars, clients, folders, projects } from "@/data/schema";
import { loadSettings } from "@/data/settings";
import { usualCurrency } from "@/data/start";
import { meetingsIn } from "@/domain/calendar";
import type { CalendarJob } from "@/work/calendar-worker";
import { StartScreen } from "./start-screen";

/** The test's window has no workers, so the same work is done in the window. */
class InlineWorker {
  onmessage: (message: { data: unknown }) => void = () => {};
  onerror: (event: Event) => void = () => {};
  postMessage({ ics, from, to, timezone }: CalendarJob) {
    queueMicrotask(() => this.onmessage({ data: meetingsIn(ics, from, to, timezone) }));
  }
  terminate() {}
}

beforeEach(() => void vi.stubGlobal("Worker", InlineWorker));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

async function open(own: Parameters<typeof openForTest>[0] = {}) {
  const { store } = await openForTest(own);
  render(<StartScreen />);
  return { store, user: userEvent.setup() };
}

const computer = () => new Intl.DateTimeFormat().resolvedOptions();
const you = () => within(screen.getByRole("region", { name: "You" }));
const first = () => within(screen.getByRole("region", { name: "Your first client" }));
const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const block = () => screen.getByTestId("block");
const start = () => screen.getByRole("button", { name: "Start my day" });

test("the headline and the block follow the rate, the client's name and the colour", async () => {
  const { user } = await open();
  expect(headline()).toBe("Every hour becomes a block.Say what an hour costs.");
  await user.selectOptions(you().getByLabelText("Currency"), "USD");
  await user.type(you().getByLabelText("Usual rate an hour"), "110");
  await user.type(first().getByLabelText("Name"), "Marsh Bakery");
  expect(headline()).toBe("Every hour becomes a block.Yours start at $110.");
  expect(block().textContent).toBe("Marsh Bakery$1101:00 at $110");
  expect(block().style.background).toBe("var(--sun)");
  expect(first().getByLabelText("Rate an hour").getAttribute("placeholder")).toBe("Your usual, 110");
  await user.type(first().getByLabelText("Rate an hour"), "95.50");
  await user.click(first().getByRole("radio", { name: "Mint" }));
  expect(block().textContent).toBe("Marsh Bakery$95.501:00 at $95.50");
  expect(block().style.background).toBe("var(--mint)");
});

test("the currency starts as this computer's own", async () => {
  await open({ empty: true });
  expect(you().getByLabelText<HTMLSelectElement>("Currency").value).toBe(usualCurrency(computer().locale));
});

test("the time zone is this computer's own as soon as the page opens, before a tool reads anything", async () => {
  const { store } = await open();
  await vi.waitFor(async () => expect((await store.read(loadSettings)).timezone).toBe(computer().timeZone));
});

test("Start my day saves what was typed and opens Today", async () => {
  const { user, store } = await open({ empty: true });
  window.location.hash = "#/settings";
  await user.type(you().getByLabelText("Your name or business"), "Pike Software");
  await user.type(you().getByLabelText("Usual rate an hour"), "110");
  await user.selectOptions(you().getByLabelText("Currency"), "GBP");
  await user.type(first().getByLabelText("Name"), "Harbor Dental");
  await user.click(first().getByRole("radio", { name: "Coral" }));
  await user.click(start());
  await vi.waitFor(() => expect(window.location.hash).toBe("#/today"));
  expect(await store.read(loadSettings)).toMatchObject({
    name: "Pike Software",
    rateCents: 11_000,
    currency: "GBP",
    timezone: computer().timeZone,
    started: true,
  });
  expect(await store.read((tx) => tx.select().from(clients))).toMatchObject([
    { name: "Harbor Dental", color: "coral", rateCents: null },
  ]);
  expect((await store.read((tx) => tx.select().from(projects))).map((row) => row.name)).toEqual(["General"]);
});

test("Today opens at its top, not as far down as the button was", async () => {
  const { user } = await open({ empty: true });
  window.scrollTo(0, 1400);
  await user.click(start());
  await vi.waitFor(() => expect(window.location.hash).toBe("#/today"));
  expect(window.scrollY).toBe(0);
});

test("everything can be left empty", async () => {
  const { user, store } = await open({ empty: true });
  await user.click(start());
  await vi.waitFor(() => expect(window.location.hash).toBe("#/today"));
  expect(await store.read(loadSettings)).toMatchObject({ name: "", rateCents: null, started: true });
  expect(await store.read((tx) => tx.select().from(clients))).toEqual([]);
});

test("what can't be right is said beside the button, and nothing typed is lost", async () => {
  const { user, store } = await open({ empty: true });
  const said = () => screen.getByRole("alert").textContent;
  await user.type(you().getByLabelText("Usual rate an hour"), "a lot");
  await user.click(start());
  await screen.findByRole("alert");
  expect(said()).toBe("Enter the hourly rate as an amount, such as 120 or 95.50.");
  expect(screen.getByRole("alert").parentElement).toBe(start().parentElement);
  expect(you().getByLabelText<HTMLInputElement>("Usual rate an hour").value).toBe("a lot");
  await user.clear(you().getByLabelText("Usual rate an hour"));
  await user.type(first().getByLabelText("Rate an hour"), "90");
  await user.click(start());
  await vi.waitFor(() => expect(said()).toBe("Give the client a name, or leave their rate empty."));
  expect((await store.read(loadSettings)).started).toBe(false);
});

test("the three tools work before anything else is saved, and typed text stays", async () => {
  const { user, store } = await open({ empty: true, chooseFolders: async () => ["/work/orders-form"] });
  await user.type(you().getByLabelText("Your name or business"), "Pike Software");
  await user.click(screen.getByRole("button", { name: "Add folders" }));
  await vi.waitFor(async () => expect(await store.read((tx) => tx.select().from(folders))).toHaveLength(1));
  await user.click(await screen.findByRole("button", { name: "Turn on" }));
  expect(await screen.findByRole("button", { name: "Turn off" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Add a calendar" }));
  const dialog = within(screen.getByRole("dialog", { name: "Add a calendar" }));
  await user.type(dialog.getByLabelText("Name"), "Work");
  await user.type(dialog.getByLabelText("Address"), "https://calendar.example/k3y/basic.ics");
  await user.click(dialog.getByRole("button", { name: "Add calendar" }));
  expect(await screen.findByRole("button", { name: "Remove Work" })).toBeTruthy();
  expect(await store.read((tx) => tx.select().from(calendars))).toHaveLength(1);
  expect(await store.read(loadSettings)).toMatchObject({ claudeCode: true, started: false, name: "" });
  expect(you().getByLabelText<HTMLInputElement>("Your name or business").value).toBe("Pike Software");
});

test("a folder added here can be for the first client, whose name is still being typed", async () => {
  const { user, store } = await open({ empty: true, chooseFolders: async () => ["/work/orders-form", "/work/notes"] });
  await screen.findByText("No project folders yet");
  await user.click(screen.getByRole("button", { name: "Add folders" }));
  const pick = await screen.findByLabelText<HTMLSelectElement>("Client for /work/orders-form");
  await user.selectOptions(pick, "Your first client");
  await user.click(start());
  expect((await screen.findByRole("alert")).textContent).toMatch(/^Give your first client a name, or choose/);
  await user.type(first().getByLabelText("Name"), "Marsh Bakery");
  expect(pick.selectedOptions[0]?.textContent).toBe("Marsh Bakery");
  await user.click(start());
  await vi.waitFor(() => expect(window.location.hash).toBe("#/today"));
  const [project] = await store.read((tx) => tx.select().from(projects));
  expect((await store.read((tx) => tx.select().from(folders))).map((row) => [row.path, row.projectId])).toEqual([
    ["/work/orders-form", project!.id],
    ["/work/notes", null],
  ]);
});
