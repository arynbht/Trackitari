// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { ExpenseRow } from "@/server/expenses";
import { deleteExpense, saveExpense } from "./actions";
import { ExpenseList, headline } from "./expense-list";

vi.mock("./actions", () => ({
  saveExpense: vi.fn(async () => ({ ok: true, data: "new" })),
  deleteExpense: vi.fn(async () => ({ ok: true, data: undefined })),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const train: ExpenseRow = {
  id: "e1",
  day: "2026-12-04",
  description: "Train to the client",
  amountCents: 4500,
  billable: true,
  projectId: "p1",
  projectName: "Website",
  clientName: "Harbor Dental",
  color: "sun",
  invoice: null,
  receipt: null,
  milesTenths: null,
  mileRateTenths: null,
};
const domain: ExpenseRow = {
  ...train,
  id: "e2",
  day: "2026-12-02",
  description: "Domain",
  amountCents: 1250,
  invoice: { id: "i40", number: "INV-0040" },
};
const lunch: ExpenseRow = {
  ...train,
  id: "e3",
  day: "2026-11-20",
  description: "Lunch",
  amountCents: 2000,
  billable: false,
};

const projects = [{ id: "p1", name: "Website", clientId: "c1", clientName: "Harbor Dental" }];

const show = (rows: ExpenseRow[]) =>
  render(<ExpenseList expenses={rows} projects={projects} currency="USD" today="2026-12-09" />);

const row = (words: string) => screen.getByText(words).closest("li") as HTMLElement;
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("the expenses page", () => {
  test("says what is spent and waiting to be billed", () => {
    expect(headline([train, domain, lunch], "USD")).toBe("$45 spent and not billed.");
    expect(headline([domain, lunch], "USD")).toBe("Every expense you can bill is on an invoice.");
    expect(headline([], "USD")).toBe("No expenses written down yet.");
  });

  test("groups expenses by month with the month's total", () => {
    show([train, domain, lunch]);
    const [december, november] = screen.getAllByRole("heading", { level: 2 });
    expect(december?.textContent).toBe("December 2026$57.50");
    expect(november?.textContent).toBe("November 2026$20");
  });

  test("a row shows the client's colour, the words, the project, where it stands and the amount", () => {
    show([train, domain, lunch]);
    expect(row("Train to the client").innerHTML).toContain("var(--sun)");
    expect(row("Train to the client").textContent).toContain("Harbor Dental, Website");
    expect(row("Train to the client").textContent).toContain("Not billed");
    expect(row("Train to the client").textContent).toContain("$45");
    expect(row("Lunch").textContent).toContain("Not billable");
    const on = within(row("Domain")).getByRole("link", { name: "On INV-0040" });
    expect(on.getAttribute("href")).toBe("/money/i40");
  });

  test("an expense on a draft says so, and one on an invoice can't be opened", () => {
    show([{ ...domain, invoice: { id: "i1", number: null } }]);
    expect(screen.getByRole("link", { name: "On a draft" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Domain" })).toBeNull();
  });

  test("with no expenses, it asks for the first one", () => {
    show([]);
    press("Add an expense");
    expect(screen.getByRole("heading", { name: "Add an expense" })).toBeTruthy();
  });
});

describe("writing down an expense", () => {
  const fill = () => {
    type("Amount", "45.50");
    type("What it was for", "Parking");
    fireEvent.change(field("Client and project"), { target: { value: "p1" } });
  };

  test("starts on today and billed to the client, and sends what was typed", async () => {
    show([train]);
    press("Add an expense");
    expect(field("Day").value).toBe("2026-12-09");
    expect(field("Bill the client for this").checked).toBe(true);
    fill();
    press("Add expense");
    await vi.waitFor(() =>
      expect(saveExpense).toHaveBeenCalledWith({
        id: null,
        projectId: "p1",
        day: "2026-12-09",
        amount: "45.50",
        description: "Parking",
        billable: true,
      }),
    );
    await vi.waitFor(() => expect(screen.queryByLabelText("Amount")).toBeNull());
  });

  test("keeps what was typed when it is refused", async () => {
    vi.mocked(saveExpense).mockResolvedValueOnce({ ok: false, error: "That day hasn't come yet." });
    show([train]);
    press("Add an expense");
    fill();
    press("Add expense");
    expect((await screen.findByRole("alert")).textContent).toBe("That day hasn't come yet.");
    expect(field("Amount").value).toBe("45.50");
    expect(field("What it was for").value).toBe("Parking");
  });

  test("changing one starts from what is there, even on a project that is archived", async () => {
    show([{ ...lunch, projectId: "old", projectName: "Old site" }]);
    press("Lunch");
    expect(field("Amount").value).toBe("20");
    expect(field("Day").value).toBe("2026-11-20");
    expect(field("Client and project").value).toBe("old");
    expect(field("Bill the client for this").checked).toBe(false);
    press("Save expense");
    await vi.waitFor(() =>
      expect(saveExpense).toHaveBeenCalledWith({
        id: "e3",
        projectId: "old",
        day: "2026-11-20",
        amount: "20",
        description: "Lunch",
        billable: false,
      }),
    );
  });

  test("delete asks once before anything goes", async () => {
    show([train]);
    press("Train to the client");
    press("Delete expense");
    expect(deleteExpense).not.toHaveBeenCalled();
    press("Keep it");
    press("Delete expense");
    press("Delete it for good");
    await vi.waitFor(() => expect(deleteExpense).toHaveBeenCalledWith("e1"));
    expect(deleteExpense).toHaveBeenCalledTimes(1);
  });

  test("a refused delete says why and keeps what was typed", async () => {
    vi.mocked(deleteExpense).mockResolvedValueOnce({ ok: false, error: "This expense is on INV-0041." });
    show([train]);
    press("Train to the client");
    type("What it was for", "Taxi");
    press("Delete expense");
    press("Delete it for good");
    expect((await screen.findByRole("alert")).textContent).toBe("This expense is on INV-0041.");
    expect(field("What it was for").value).toBe("Taxi");
  });
});
