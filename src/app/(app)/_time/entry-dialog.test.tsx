// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Block } from "@/domain/day";
import type { TimeProject } from "@/server/time";
import { saveEntry, start } from "./actions";
import { EntryDialog, type Editing } from "./entry-dialog";

const PROJECTS: TimeProject[] = [
  {
    id: "booking",
    name: "Online booking",
    clientId: "harbor",
    clientName: "Harbor Dental",
    color: "sun",
    noteRequired: true,
    tasks: [{ id: "email", name: "Confirmation email" }],
  },
  {
    id: "board",
    name: "Dispatch board",
    clientId: "north",
    clientName: "Northline",
    color: "coral",
    noteRequired: false,
    tasks: [],
  },
];

vi.mock("./actions", () => ({
  projectChoices: vi.fn(async () => PROJECTS),
  saveEntry: vi.fn(async () => ({ ok: true })),
  removeEntry: vi.fn(),
  start: vi.fn(async () => ({ ok: true })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const BLOCK: Block = {
  id: "a",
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
  note: "Calendar",
  source: "",
  billed: false,
  task: { id: "logo", name: "Logo" },
};

const show = async (editing: Editing) => {
  render(<EntryDialog editing={editing} onClose={vi.fn()} />);
  await vi.waitFor(() => screen.getByRole("option", { name: /Dispatch board/ }));
  return userEvent.setup();
};
const task = () => screen.getByLabelText("Task");

test("only the chosen project's tasks are offered, and none is needed", async () => {
  const user = await show({ kind: "timer" });
  expect(screen.queryByLabelText("Task")).toBeNull();
  await user.selectOptions(screen.getByLabelText("Client and project"), "booking");
  expect(
    within(task())
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["No task", "Confirmation email"]);
  await user.selectOptions(screen.getByLabelText("Client and project"), "board");
  expect(screen.queryByLabelText("Task")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Start" }));
  expect(start).toHaveBeenCalledWith({ projectId: "board", note: "", taskId: null });
});

test("a client who wants a note says so before anything is saved", async () => {
  const user = await show({ kind: "new", date: "2026-12-09" });
  expect(screen.queryByText(/wants a note/)).toBeNull();
  await user.selectOptions(screen.getByLabelText("Client and project"), "booking");
  expect(screen.getByText(/Harbor Dental wants a note on every entry/)).toBeTruthy();
  expect(screen.getByLabelText("What you did")).toHaveProperty("required", true);
});

test("time keeps the finished task it was on", async () => {
  const user = await show({ kind: "entry", date: "2026-12-09", block: BLOCK });
  expect(task()).toHaveProperty("value", "logo");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(vi.mocked(saveEntry).mock.calls[0]?.[0]).toMatchObject({ id: "a", taskId: "logo" });
});

test("billed time says why it can't change, and offers nothing to press", () => {
  render(
    <EntryDialog
      editing={{ kind: "entry", date: "2026-12-09", block: { ...BLOCK, billed: true } }}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByRole("dialog").textContent).toContain("on an invoice");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});
