// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { monthlyHeadline, type RepeatingRow } from "@/server/repeating";
import { pauseRepeating, resumeRepeating, saveRepeating } from "./actions";
import { RepeatingList } from "./repeating-list";

vi.mock("./actions", () => ({
  saveRepeating: vi.fn(async () => ({ ok: true, data: "new" })),
  pauseRepeating: vi.fn(async () => ({ ok: true })),
  resumeRepeating: vi.fn(async () => ({ ok: true })),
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

const hosting: RepeatingRow = {
  id: "r1",
  clientId: "c1",
  clientName: "Harbor Dental",
  color: "sun",
  description: "Hosting",
  amountCents: 45000,
  every: "month",
  dayOfMonth: 1,
  nextOn: "2027-01-01",
  paused: false,
};
const care: RepeatingRow = {
  ...hosting,
  id: "r2",
  description: "Care plan",
  amountCents: 9950,
  dayOfMonth: 22,
  paused: true,
};
const clients = [
  { id: "c1", name: "Harbor Dental", archived: false },
  { id: "c2", name: "Marsh Bakery", archived: false },
  { id: "c3", name: "Old Mill", archived: true },
];

const show = (rows: RepeatingRow[], known = clients) =>
  render(<RepeatingList rows={rows} clients={known} currency="USD" today="2026-12-09" />);
const rowText = () => screen.getAllByRole("listitem").map((row) => row.textContent);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const valueOf = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

describe("the headline", () => {
  test("is what comes in every month, without the paused ones", () => {
    expect(monthlyHeadline([hosting, care], "USD")).toBe("$450 comes in every month.");
    expect(monthlyHeadline([hosting, { ...care, paused: false }], "USD")).toBe("$549.50 comes in every month.");
  });

  test("spreads the others over the year, and says it is about that", () => {
    const yearly = { ...hosting, every: "year" as const, amountCents: 120_000 };
    expect(monthlyHeadline([hosting, yearly], "USD")).toBe("About $550 comes in a month.");
  });

  test("says so when nothing is coming in", () => {
    expect(monthlyHeadline([care], "USD")).toBe("Every repeating bill is paused.");
    expect(monthlyHeadline([], "USD")).toBe("Nothing repeats yet.");
  });
});

describe("the list", () => {
  test("says who, what, when and how much", () => {
    show([hosting, care]);
    const [running, paused] = rowText();
    for (const part of ["Harbor Dental", "Hosting", "On the 1st, next Jan 1", "$450"]) {
      expect(running).toContain(part);
    }
    for (const part of ["Care plan", "Paused", "$99.50"]) expect(paused).toContain(part);
    expect(paused).not.toContain("next");
  });

  test.each([
    [2, "On the 2nd"],
    [3, "On the 3rd"],
    [11, "On the 11th"],
    [13, "On the 13th"],
    [21, "On the 21st"],
    [28, "On the 28th"],
  ])("writes day %i as %s", (dayOfMonth, words) => {
    show([{ ...hosting, dayOfMonth }]);
    expect(rowText()[0]).toContain(words);
  });

  test("says how often when it isn't every month, and the year when that is far off", () => {
    show([
      { ...hosting, every: "week", dayOfMonth: null, nextOn: "2026-12-14" },
      { ...hosting, id: "q", every: "quarter", nextOn: "2027-01-01" },
      { ...hosting, id: "y", every: "year", dayOfMonth: 20, nextOn: "2027-12-20" },
    ]);
    const [week, quarter, year] = rowText();
    expect(week).toContain("Every week, next Dec 14");
    expect(quarter).toContain("Every quarter, next Jan 1");
    expect(year).toContain("Every year, next Dec 20, 2027");
  });

  test("pauses a running one and resumes a paused one", async () => {
    show([hosting, care]);
    press("Pause Hosting for Harbor Dental");
    await vi.waitFor(() => expect(pauseRepeating).toHaveBeenCalledWith("r1"));
    press("Resume Care plan for Harbor Dental");
    await vi.waitFor(() => expect(resumeRepeating).toHaveBeenCalledWith("r2"));
  });

  test("shows why a pause was refused", async () => {
    vi.mocked(pauseRepeating).mockResolvedValueOnce({ ok: false, error: "That repeating bill isn't there any more." });
    show([hosting]);
    press(/^Pause/);
    expect((await screen.findByRole("alert")).textContent).toBe("That repeating bill isn't there any more.");
  });

  test("with none yet, it offers the first", () => {
    show([]);
    expect(screen.getByRole("button", { name: "Add your first repeating bill" })).toBeTruthy();
  });

  test("with no client to bill, it sends them to add one", () => {
    show([], []);
    expect(screen.getByRole("link", { name: "Add a client" }).getAttribute("href")).toBe("/clients");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("adding and changing one", () => {
  test("sends what was typed, and offers no archived client", async () => {
    show([hosting]);
    press("Add a repeating bill");
    expect(screen.queryByRole("option", { name: "Old Mill" })).toBeNull();
    type("Client", "c2");
    type("What it is for", "Retainer");
    type("Amount", "1,200");
    type("Day of the month", "15");
    press("Add repeating bill");
    await vi.waitFor(() =>
      expect(saveRepeating).toHaveBeenCalledWith({
        id: null,
        clientId: "c2",
        description: "Retainer",
        amount: "1,200",
        rhythm: { every: "month", dayOfMonth: 15 },
      }),
    );
  });

  test("one that isn't monthly asks for the day of the next bill instead", async () => {
    show([hosting]);
    press("Change Hosting for Harbor Dental");
    type("How often", "quarter");
    expect(screen.queryByLabelText("Day of the month")).toBeNull();
    type("Next bill on", "2027-02-10");
    press("Save changes");
    await vi.waitFor(() =>
      expect(saveRepeating).toHaveBeenCalledWith(
        expect.objectContaining({ id: "r1", rhythm: { every: "quarter", nextOn: "2027-02-10" } }),
      ),
    );
  });

  test("changing one starts from what is there", () => {
    show([{ ...care, clientId: "c3", clientName: "Old Mill" }]);
    press("Change Care plan for Old Mill");
    expect(valueOf("Client")).toBe("c3");
    expect(valueOf("What it is for")).toBe("Care plan");
    expect(valueOf("Amount")).toBe("99.5");
    expect(valueOf("Day of the month")).toBe("22");
  });

  test("shows why it was refused, and keeps the window open", async () => {
    vi.mocked(saveRepeating).mockResolvedValueOnce({ ok: false, error: "Choose a client." });
    show([]);
    press("Add your first repeating bill");
    press("Add repeating bill");
    expect((await screen.findByRole("alert")).textContent).toBe("Choose a client.");
    expect(screen.getByLabelText("Amount")).toBeTruthy();
  });
});
