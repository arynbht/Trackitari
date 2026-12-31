// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { ProjectSummary } from "@/server/projects";
import { saveProject } from "../projects/actions";
import { ProjectDialog } from "./project-dialog";

vi.mock("../projects/actions", () => ({ saveProject: vi.fn(async () => ({ ok: true, data: "p9" })) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const booking: ProjectSummary = {
  id: "p1",
  name: "Online booking",
  code: "HAR-2",
  startsOn: "2026-11-09",
  minutes: 1875,
  budgetMinutes: 2400,
  budgetCents: null,
  budgetEvery: "once",
  fixedCents: null,
  unbilledCents: 234000,
  rateCents: 9550,
  billable: true,
  repos: [],
  archived: false,
};

const onClose = vi.fn();
const show = (project?: ProjectSummary) =>
  render(<ProjectDialog open onClose={onClose} client="c1" project={project} />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

test("a new project by the hour sends what was typed, and nothing it wasn't asked", async () => {
  show();
  type("Name", "Recall emails");
  type("Code", "HAR-4");
  type("Hourly rate", "130");
  type("Budget", "hours");
  type("Budget in hours", "12.5");
  type("It lasts for", "month");
  press("Add project");
  await vi.waitFor(() =>
    expect(saveProject).toHaveBeenCalledWith({
      id: null,
      clientId: "c1",
      name: "Recall emails",
      code: "HAR-4",
      startsOn: "",
      billable: true,
      rate: "130",
      price: "",
      priceCoversLogged: false,
      budgetHours: "12.5",
      budgetAmount: "",
      budgetEvery: "month",
    }),
  );
  await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
});

test("changing one starts from what is there, and says logged time keeps its rate", () => {
  show(booking);
  expect(["Name", "Code", "Starts", "Hourly rate", "Budget in hours"].map(value)).toEqual([
    "Online booking",
    "HAR-2",
    "2026-11-09",
    "95.50",
    "40",
  ]);
  expect(screen.getByText(/Time already logged keeps its rate/)).toBeTruthy();
});

test("a budget that is turned off is not sent", async () => {
  show(booking);
  type("Budget", "none");
  press("Save project");
  await vi.waitFor(() =>
    expect(saveProject).toHaveBeenCalledWith(expect.objectContaining({ budgetHours: "", budgetAmount: "" })),
  );
});

test("a fixed price has no budget, and asks what becomes of time that isn't billed yet", async () => {
  show(booking);
  type("How it bills", "price");
  expect(screen.queryByLabelText("Budget")).toBeNull();
  press("Save project");
  expect(screen.getByRole("alert").textContent).toBe("Enter the price you agreed.");
  expect(saveProject).not.toHaveBeenCalled();
  type("Price", "1800");
  fireEvent.click(screen.getByLabelText("The price covers the time that isn't billed yet"));
  press("Save project");
  await vi.waitFor(() =>
    expect(saveProject).toHaveBeenCalledWith(
      expect.objectContaining({
        price: "1800",
        billable: false,
        budgetHours: "",
        priceCoversLogged: false,
      }),
    ),
  );
});

test("a project that already has a price isn't asked again", () => {
  show({ ...booking, fixedCents: 180000, budgetMinutes: null, billable: false });
  expect(value("Price")).toBe("1800");
  expect(screen.queryByLabelText(/price covers/)).toBeNull();
});
