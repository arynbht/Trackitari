// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { LogDay, LogRow, LogTotals } from "@/server/time-log";
import { changeChosen, saveNote } from "./actions";
import { LogList } from "./log-list";

vi.mock("./actions", () => ({
  changeChosen: vi.fn(async () => ({ ok: true })),
  saveNote: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../../_time/actions", () => ({
  projectChoices: vi.fn(async () => []),
  saveEntry: vi.fn(),
  removeEntry: vi.fn(),
  start: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const row = (id: string, over: Partial<LogRow["block"]> = {}): LogRow => ({
  block: {
    id,
    kind: "done",
    projectId: "booking",
    projectName: "Online booking",
    clientName: "Harbor Dental",
    color: "sun",
    start: 540,
    minutes: 60,
    chargeMinutes: 60,
    billable: true,
    rateCents: 12000,
    note: `Note ${id}`,
    source: "",
    billed: false,
    task: null,
    ...over,
  },
  from: "Typed",
  who: "Jordan Pike",
  state: over.billed ? "billed" : "unbilled",
  invoiceId: over.billed ? "inv" : null,
});

const TOTALS = { counts: {}, entries: 3, minutes: 180, cents: 36000, unbilledCents: 0 } as LogTotals;

const show = (canManage = true) => {
  const rows = [row("a"), row("b"), row("c", { billed: true })];
  const days: LogDay[] = [{ date: "2026-12-08", minutes: 180, cents: 36000, rows }];
  render(<LogList days={days} totals={TOTALS} currency="USD" canManage={canManage} showWho={canManage} />);
  return userEvent.setup();
};
const boxes = () => screen.getAllByRole("checkbox", { name: /^Choose 1:00/ });
const tick = (user: ReturnType<typeof userEvent.setup>, at: number) => user.click(boxes()[at] as HTMLElement);

test("the chosen ones are added up and changed together", async () => {
  const user = show();
  await tick(user, 0);
  await tick(user, 1);
  expect(screen.getByText("2 chosen, 2:00, $240")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Make not billable" }));
  expect(changeChosen).toHaveBeenCalledWith({ ids: ["a", "b"], change: { kind: "billable", billable: false } });
  expect(screen.getByText("2 entries changed.")).toBeTruthy();
  expect(boxes().some((box) => (box as HTMLInputElement).checked)).toBe(false);
});

test("nothing is offered while one of them is billed, except to leave it out", async () => {
  const user = show();
  await user.click(screen.getByRole("checkbox", { name: "Choose all that are shown" }));
  expect(screen.getByText(/1 of them is on an invoice or approved/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Leave it out" }));
  expect(screen.getByText("2 chosen, 2:00, $240")).toBeTruthy();
});

test("deleting asks first, and a refusal keeps them chosen", async () => {
  vi.mocked(changeChosen).mockResolvedValueOnce({ ok: false, error: "One of these is approved." });
  const user = show();
  await tick(user, 0);
  await user.click(screen.getByRole("button", { name: "Delete" }));
  expect(changeChosen).not.toHaveBeenCalled();
  const dialog = within(screen.getByRole("dialog", { name: "Delete this time?" }));
  await user.click(dialog.getByRole("button", { name: "Delete 1 entry" }));
  expect(dialog.getByRole("alert").textContent).toBe("One of these is approved.");
  expect(boxes()[0]).toHaveProperty("checked", true);
});

test("a note is saved with Enter, put back with Escape, and fixed once it is billed", async () => {
  const user = show();
  await user.click(screen.getByRole("button", { name: "Note, Note a. Change it" }));
  await user.keyboard(" and more{Escape}");
  expect(saveNote).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Note, Note a. Change it" }));
  await user.keyboard("{End} and more{Enter}");
  expect(saveNote).toHaveBeenCalledWith({ id: "a", note: "Note a and more" });
  expect(screen.queryByRole("button", { name: /Note c/ })).toBeNull();
});

test("a refused note stays open with the reason", async () => {
  vi.mocked(saveNote).mockResolvedValueOnce({ ok: false, error: "Harbor Dental wants a note on every entry." });
  const user = show();
  await user.click(screen.getByRole("button", { name: "Note, Note a. Change it" }));
  await user.clear(screen.getByRole("textbox"));
  await user.keyboard("{Enter}");
  expect((await screen.findByRole("alert")).textContent).toContain("wants a note");
  expect(screen.getByRole("textbox")).toHaveProperty("value", "");
});

test("a member sees hours and no money", () => {
  show(false);
  expect(document.body.textContent).not.toContain("$");
  expect(screen.queryByText("Amount")).toBeNull();
});
