// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { ClientDetails, ProjectSummary } from "@/server/projects";
import { linkRepo, saveProject, setArchived, unlinkRepo } from "./actions";
import { ProjectRows } from "./project-rows";

vi.mock("./actions", () => ({
  saveProject: vi.fn(async () => ({ ok: true })),
  setArchived: vi.fn(async () => ({ ok: true })),
  linkRepo: vi.fn(async () => ({ ok: true })),
  unlinkRepo: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../actions", () => ({ saveClient: vi.fn() }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const harbor: ClientDetails = {
  id: "c1",
  name: "Harbor Dental",
  email: "",
  address: "",
  color: "sun",
  rateCents: 12000,
  paymentTermsDays: null,
};
const booking: ProjectSummary = {
  id: "p1",
  name: "Online booking",
  minutes: 31 * 60 + 15,
  budgetMinutes: 40 * 60,
  unbilledCents: 234000,
  rateCents: null,
  billable: true,
  repos: ["pike/harbor-booking"],
  archived: false,
};
const old: ProjectSummary = { ...booking, id: "p2", name: "Old site", budgetMinutes: null, archived: true };

const show = (projects: ProjectSummary[], canManage = true) =>
  render(<ProjectRows client={harbor} projects={projects} currency="USD" canManage={canManage} />);
const row = () => screen.getByRole("listitem");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pressWhenReady = async (name: string) => {
  await vi.waitFor(() => expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(false));
  press(name);
};
const bar = () => row().querySelector<HTMLElement>("[data-bar] i");

describe("a client's projects", () => {
  test("a budget is a bar in the client's colour with words", () => {
    show([booking]);
    expect(row().textContent).toContain("31:15 of 40:00");
    expect(row().textContent).not.toContain("over");
    expect(bar()?.style.background).toBe("var(--sun)");
    expect(bar()?.style.width).toBe("78.125%");
  });

  test("past the budget, it says how far over", () => {
    show([{ ...booking, minutes: 43 * 60 + 5 }]);
    expect(row().textContent).toContain("43:05 of 40:00, 3:05 over");
    expect(screen.getByText("3:05 over").tagName).toBe("EM");
    expect(bar()?.style.width).toBe("100%");
  });

  test("with no budget, it says only what was logged", () => {
    show([{ ...booking, budgetMinutes: null }]);
    expect(row().textContent).toContain("31:15 logged");
    expect(bar()).toBeNull();
  });

  test("says the rate, what is left to bill and the repositories", () => {
    show([booking]);
    expect(row().textContent).toContain("At the client's rate");
    expect(row().textContent).toContain("$2,340 not billed");
    expect(row().textContent).toContain("pike/harbor-booking");
    cleanup();
    show([{ ...booking, rateCents: 9550 }]);
    expect(row().textContent).toContain("$95.50 an hour");
    cleanup();
    show([{ ...booking, billable: false }]);
    expect(row().textContent).toContain("Not billable");
  });

  test("a member sees their own hours, no money and nothing to change", () => {
    show([{ ...booking, unbilledCents: null }], false);
    expect(row().textContent).toContain("You have logged 31:15. The budget is 40:00.");
    expect(row().textContent).not.toContain("$");
    expect(bar()).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("archiving can be undone, and archived projects stay out of the way until asked for", async () => {
    show([booking, old]);
    expect(screen.queryByText("Old site")).toBeNull();
    press("Archive Online booking");
    await vi.waitFor(() => expect(setArchived).toHaveBeenCalledWith({ id: "p1", archived: true }));
    press("Show archived");
    await pressWhenReady("Bring back Old site");
    await vi.waitFor(() => expect(setArchived).toHaveBeenCalledWith({ id: "p2", archived: false }));
  });

  test("says why archiving was refused", async () => {
    vi.mocked(setArchived).mockResolvedValueOnce({ ok: false, error: "That project can't be changed." });
    show([booking]);
    press("Archive Online booking");
    expect((await screen.findByRole("alert")).textContent).toBe("That project can't be changed.");
  });

  test("with no projects, it asks for the first one", () => {
    show([]);
    expect(screen.getByRole("button", { name: "Add your first project" })).toBeTruthy();
  });
});

describe("adding and changing a project", () => {
  test("sends what was typed", async () => {
    show([booking]);
    press("Add a project");
    type("Name", "Recall emails");
    type("Hourly rate", "130");
    type("Budget in hours", "12.5");
    fireEvent.click(screen.getByLabelText("Billable"));
    press("Add project");
    await vi.waitFor(() =>
      expect(saveProject).toHaveBeenCalledWith({
        id: null,
        clientId: "c1",
        name: "Recall emails",
        rate: "130",
        budgetHours: "12.5",
        billable: false,
      }),
    );
  });

  test("changing one starts from what is there, and says logged time keeps its rate", () => {
    show([{ ...booking, rateCents: 9550 }]);
    press("Change Online booking");
    const dialog = within(screen.getByRole("dialog"));
    expect((dialog.getByLabelText("Name") as HTMLInputElement).value).toBe("Online booking");
    expect((dialog.getByLabelText("Hourly rate") as HTMLInputElement).value).toBe("95.5");
    expect((dialog.getByLabelText("Budget in hours") as HTMLInputElement).value).toBe("40");
    expect(dialog.getByText(/Time already logged keeps its rate/)).toBeTruthy();
  });

  test("links and unlinks a repository", async () => {
    show([booking]);
    press("Change Online booking");
    type("Repository", "pike/recalls");
    press("Link repository");
    await vi.waitFor(() => expect(linkRepo).toHaveBeenCalledWith({ projectId: "p1", fullName: "pike/recalls" }));
    await pressWhenReady("Unlink pike/harbor-booking");
    await vi.waitFor(() =>
      expect(unlinkRepo).toHaveBeenCalledWith({ projectId: "p1", fullName: "pike/harbor-booking" }),
    );
  });

  test("shows why a repository was refused, and keeps what was typed", async () => {
    vi.mocked(linkRepo).mockResolvedValueOnce({ ok: false, error: "pike/web is already linked to Admin." });
    show([booking]);
    press("Change Online booking");
    type("Repository", "pike/web");
    press("Link repository");
    expect((await screen.findByRole("alert")).textContent).toBe("pike/web is already linked to Admin.");
    expect((screen.getByLabelText("Repository") as HTMLInputElement).value).toBe("pike/web");
  });

  test("the client itself can be changed from here", () => {
    show([booking]);
    press("Change client");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Harbor Dental");
  });
});
