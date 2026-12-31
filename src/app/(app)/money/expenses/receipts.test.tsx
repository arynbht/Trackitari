// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { ExpenseRow } from "@/server/expenses";
import { deleteReceipt, putReceipt, saveExpense } from "./actions";
import { ExpenseList } from "./expense-list";

const address = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/money/expenses",
  useSearchParams: () => new URLSearchParams(address.search),
  unstable_rethrow: () => {},
}));
vi.mock("./actions", () => ({
  saveExpense: vi.fn(async () => ({ ok: true, data: "new" })),
  putReceipt: vi.fn(async () => ({ ok: true, data: undefined })),
  deleteReceipt: vi.fn(async () => ({ ok: true, data: undefined })),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
beforeEach(() => {
  address.search = "";
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const taxi: ExpenseRow = {
  id: "e1",
  day: "2026-12-04",
  description: "Taxi",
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
const projects = [{ id: "p1", name: "Website", clientId: "c1", clientName: "Harbor Dental" }];
type Rest = Partial<Parameters<typeof ExpenseList>[0]>;
const show = (rows: ExpenseRow[] = [taxi], rest: Rest = {}) =>
  render(<ExpenseList expenses={rows} projects={projects} currency="USD" today="2026-12-09" {...rest} />);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pdf = new File(["%PDF-1.7"], "Taxi.pdf", { type: "application/pdf" });
const choose = (label: string, file: File) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });

describe("a receipt in a row", () => {
  test("can be added", async () => {
    show();
    expect(screen.queryByRole("link", { name: /Download/ })).toBeNull();
    choose("Receipt for Taxi", pdf);
    await vi.waitFor(() => expect(putReceipt).toHaveBeenCalledWith({ expenseId: "e1", receipt: pdf }));
  });

  test("can be opened and replaced, also on an invoice", async () => {
    const billed = { ...taxi, receipt: { id: "f1", name: "Taxi.pdf" }, invoice: { id: "i1", number: "INV-0040" } };
    show([billed]);
    const link = screen.getByRole("link", { name: "Download the receipt for Taxi" });
    expect(link.getAttribute("href")).toBe("/files/f1");
    expect(screen.getByRole("button", { name: "Replace the receipt for Taxi" })).toBeTruthy();
    choose("Receipt for Taxi", pdf);
    await vi.waitFor(() => expect(putReceipt).toHaveBeenCalled());
  });

  test("over 4 MB isn't sent, and says so", async () => {
    show();
    choose("Receipt for Taxi", new File([new Uint8Array(4_200_000)], "scan.pdf", { type: "application/pdf" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/over 4 MB/);
    expect(putReceipt).not.toHaveBeenCalled();
  });
});

describe("a new expense", () => {
  const fill = () => {
    type("What it was for", "Taxi");
    fireEvent.change(screen.getByLabelText("Client and project"), { target: { value: "p1" } });
  };

  test("opens from its address, and closing clears that", () => {
    const replaced = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    address.search = "new=expense";
    show([]);
    expect(screen.getByLabelText("Amount")).toBeTruthy();
    fireEvent(screen.getByRole("dialog"), new Event("close"));
    expect(replaced).toHaveBeenCalledWith(null, "", "/money/expenses");
  });

  test("counts miles at the workspace's rate", async () => {
    show([], { mileRate: 700 });
    press("Add an expense");
    fill();
    press("Count miles instead");
    expect(screen.queryByLabelText("Paid for each mile")).toBeNull();
    type("Miles", "12.4");
    expect(screen.getByText("$8.68 at $0.70 a mile")).toBeTruthy();
    fireEvent.submit(screen.getByLabelText("Miles").closest("form")!);
    await vi.waitFor(() => expect(saveExpense).toHaveBeenCalled());
    const [sent] = vi.mocked(saveExpense).mock.calls[0]!;
    expect(sent).toMatchObject({ miles: "12.4", mileRate: undefined });
    expect(sent).not.toHaveProperty("amount");
  });

  test("asks for the rate when the workspace has none", async () => {
    show([]);
    press("Add an expense");
    fill();
    press("Count miles instead");
    type("Miles", "10");
    type("Paid for each mile", "0.725");
    expect(screen.getByText("$7.25 at $0.725 a mile")).toBeTruthy();
    fireEvent.submit(screen.getByLabelText("Miles").closest("form")!);
    await vi.waitFor(() => expect(saveExpense).toHaveBeenCalledWith(expect.objectContaining({ mileRate: "0.725" })));
  });

  test("one that was driven keeps the rate it had", () => {
    show([{ ...taxi, milesTenths: 100, mileRateTenths: 600, amountCents: 600 }], { mileRate: 700 });
    expect(screen.getByText("10 miles")).toBeTruthy();
    press("Taxi");
    expect((screen.getByLabelText("Miles") as HTMLInputElement).value).toBe("10");
    expect(screen.getByText("$6 at $0.60 a mile")).toBeTruthy();
  });
});

describe("receipts without an expense", () => {
  const waiting = [
    { id: "f1", name: "Taxi.pdf", day: "2026-12-08", from: null },
    { id: "f2", name: "Hotel.pdf", day: "2026-12-07", from: "Jo Park" },
  ];

  test("are listed with who sent them, and can be opened", () => {
    show([], { waiting });
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows[0]!.textContent).toContain("Came in Dec 8");
    expect(rows[1]!.textContent).toContain("From Jo Park, Dec 7");
    expect(screen.getByRole("link", { name: "Hotel.pdf" }).getAttribute("href")).toBe("/files/f2");
  });

  test("are made into an expense with that receipt on it", async () => {
    show([], { waiting });
    press("Make an expense from Taxi.pdf");
    expect((screen.getByLabelText("Day") as HTMLInputElement).value).toBe("2026-12-08");
    type("Amount", "45");
    type("What it was for", "Taxi");
    fireEvent.submit(screen.getByLabelText("Amount").closest("form")!);
    await vi.waitFor(() =>
      expect(saveExpense).toHaveBeenCalledWith(expect.objectContaining({ id: null, amount: "45", receiptId: "f1" })),
    );
  });

  test("are deleted only when asked twice", async () => {
    show([], { waiting });
    press("Delete Hotel.pdf");
    expect(deleteReceipt).not.toHaveBeenCalled();
    press("Delete Hotel.pdf for good");
    await vi.waitFor(() => expect(deleteReceipt).toHaveBeenCalledWith("f2"));
  });
});
