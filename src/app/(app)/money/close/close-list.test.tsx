// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { CloseClient } from "@/server/close";
import { draftAll } from "./actions";
import { CloseList } from "./close-list";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", async (original) => ({ ...(await original()), useRouter: () => router }));
vi.mock("./actions", () => ({ draftAll: vi.fn(async () => ({ ok: true, data: 2 })) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const harbor: CloseClient = {
  clientId: "c1",
  clientName: "Harbor Dental",
  color: "sun",
  readyCents: 300000,
  canDraft: true,
  noRateMinutes: 0,
  waiting: [],
  overBudget: [],
};
const marsh: CloseClient = {
  ...harbor,
  clientId: "c2",
  clientName: "Marsh Bakery",
  color: "coral",
  readyCents: 118000,
};
const mill: CloseClient = {
  ...harbor,
  clientId: "c3",
  clientName: "Old Mill",
  readyCents: 50000,
  noRateMinutes: 135,
};
const studio: CloseClient = {
  ...harbor,
  clientId: "c4",
  clientName: "North Studio",
  readyCents: 0,
  canDraft: false,
  waiting: [{ userId: "u1", name: "Sam Whitlow", minutes: 300, week: "2026-11-23" }],
};

const show = (rows: CloseClient[]) => render(<CloseList rows={rows} currency="USD" />);
const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
const button = () => screen.getByRole("button", { name: /^Draft/ }) as HTMLButtonElement;
const linkTo = (name: string) => screen.getByRole("link", { name }).getAttribute("href");

describe("the list", () => {
  test("shows each client's colour, name and amount", () => {
    show([harbor, marsh]);
    const [first, second] = screen.getAllByRole("checkbox").map((check) => check.closest("li"));
    expect(first?.textContent).toBe("Harbor Dental$3,000");
    expect(second?.textContent).toBe("Marsh Bakery$1,180");
    expect(second?.querySelector("i")?.style.background).toBe("var(--coral)");
  });

  test("says what needs a look, with a link to fix it", () => {
    const over = { projectId: "p1", projectName: "Website", used: "12:00", budget: "10:00" };
    show([mill, { ...studio, overBudget: [over] }]);
    expect(linkTo("2:15 has no rate")).toBe("/clients/c3");
    expect(linkTo("5:00 by Sam Whitlow is not approved yet")).toBe("/team?week=2026-11-23");
    expect(linkTo("Website is at 12:00, past its budget of 10:00")).toBe("/clients/c4");
  });

  test("leaves unticked a client with no rate or with waiting hours, but not one over budget", () => {
    const over = { projectId: "p1", projectName: "Website", used: "12:00", budget: "10:00" };
    show([{ ...harbor, overBudget: [over] }, mill, studio]);
    expect(box("Harbor Dental").checked).toBe(true);
    expect(box("Old Mill").checked).toBe(false);
    expect(box("North Studio").checked).toBe(false);
    expect(box("North Studio").disabled).toBe(true);
  });

  test("the headline is the total of the ticked ones", () => {
    show([harbor, marsh, mill]);
    expect(headline()).toBe("$4,180 is ready to bill.");
    fireEvent.click(box("Old Mill"));
    expect(headline()).toBe("$4,680 is ready to bill.");
    fireEvent.click(box("Harbor Dental"));
    expect(headline()).toBe("$1,680 is ready to bill.");
  });
});

describe("drafting", () => {
  test("the button follows the ticks, and is off when nothing is ticked", () => {
    show([harbor, marsh]);
    expect(button().textContent).toBe("Draft 2 invoices");
    fireEvent.click(box("Marsh Bakery"));
    expect(button().textContent).toBe("Draft 1 invoice");
    fireEvent.click(box("Harbor Dental"));
    expect(button().textContent).toBe("Draft invoices");
    expect(button().disabled).toBe(true);
  });

  test("drafts the ticked clients and goes to Money", async () => {
    show([harbor, marsh, mill]);
    fireEvent.click(button());
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/money"));
    expect(draftAll).toHaveBeenCalledWith(["c1", "c2"]);
  });

  test("shows why it was refused, and stays", async () => {
    vi.mocked(draftAll).mockResolvedValueOnce({ ok: false, error: "There is nothing to bill Marsh Bakery for yet." });
    show([harbor, marsh]);
    fireEvent.click(button());
    expect((await screen.findByRole("alert")).textContent).toBe("There is nothing to bill Marsh Bakery for yet.");
    expect(router.push).not.toHaveBeenCalled();
  });

  test("with nothing to bill, it says so and links back", () => {
    show([]);
    expect(headline()).toBe("There is nothing to bill.");
    expect(screen.getByText("Everything you have finished is on an invoice.")).toBeTruthy();
    expect(linkTo("Back to Money")).toBe("/money");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
