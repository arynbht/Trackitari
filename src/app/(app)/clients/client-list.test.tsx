// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { ClientSummary } from "@/server/clients";
import { saveClient } from "./actions";
import { ClientDialog } from "./client-dialog";
import { ClientList } from "./client-list";

vi.mock("./actions", () => ({ saveClient: vi.fn(async () => ({ ok: true, data: "new" })) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const harbor: ClientSummary = {
  id: "a1",
  name: "Harbor Dental",
  color: "sun",
  unbilledCents: 234000,
  balanceCents: 94000,
  overdue: true,
  projectCount: 2,
  archived: false,
};
const old: ClientSummary = {
  ...harbor,
  id: "b2",
  name: "Old Mill",
  unbilledCents: 0,
  balanceCents: 0,
  overdue: false,
  archived: true,
};

const show = (clients: ClientSummary[], canManage = true) =>
  render(<ClientList clients={clients} currency="USD" canManage={canManage} />);

describe("the clients page", () => {
  test("says who owes what and what is waiting to be billed", () => {
    show([harbor]);
    const row = within(screen.getByRole("listitem"));
    expect(row.getByRole("link", { name: "Harbor Dental" }).getAttribute("href")).toBe("/clients/a1");
    expect(screen.getByRole("listitem").textContent).toContain("$2,340 not billed");
    expect(screen.getByRole("listitem").textContent).toContain("$940 owed, overdue");
    expect(screen.getByRole("listitem").innerHTML).toContain("var(--sun)");
  });

  test("archived clients stay out of the way until asked for", () => {
    show([harbor, old]);
    expect(screen.queryByText("Old Mill")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show archived" }));
    expect(screen.getByRole("link", { name: "Old Mill" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide archived" }));
    expect(screen.queryByText("Old Mill")).toBeNull();
  });

  test("with no clients, it asks for the first one", () => {
    show([]);
    expect(screen.getByRole("button", { name: "Add your first client" })).toBeTruthy();
  });

  test("only an owner or a manager is offered to add one, and only they see amounts", () => {
    show([harbor], false);
    expect(screen.queryByRole("button", { name: /add/i })).toBeNull();
    expect(screen.getByRole("listitem").textContent).not.toContain("$");
    cleanup();
    show([], false);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("adding and changing a client", () => {
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  test("sends what was typed", async () => {
    show([harbor]);
    fireEvent.click(screen.getByRole("button", { name: "Add a client" }));
    type("Name", "Marsh Bakery");
    type("Hourly rate", "1,250.50");
    fireEvent.click(screen.getByLabelText("Coral"));
    fireEvent.click(screen.getByRole("button", { name: "Add client" }));
    await vi.waitFor(() =>
      expect(saveClient).toHaveBeenCalledWith({
        id: null,
        name: "Marsh Bakery",
        email: "",
        address: "",
        color: "coral",
        rate: "1,250.50",
        paymentDays: "",
        firstProject: "",
      }),
    );
  });

  test("shows why it was refused, and keeps the window open", async () => {
    vi.mocked(saveClient).mockResolvedValueOnce({ ok: false, error: "You already have a client called Marsh." });
    show([]);
    fireEvent.click(screen.getByRole("button", { name: "Add your first client" }));
    type("Name", "Marsh");
    fireEvent.click(screen.getByRole("button", { name: "Add client" }));
    expect((await screen.findByRole("alert")).textContent).toBe("You already have a client called Marsh.");
    expect(screen.getByLabelText("Name")).toBeTruthy();
  });

  test("changing one starts from what is there, and asks for no first project", () => {
    render(
      <ClientDialog
        open
        onClose={() => {}}
        client={{
          id: "a1",
          name: "Harbor Dental",
          email: "a@harbor.example",
          address: "2 Quay",
          color: "sky",
          rateCents: 9550,
          paymentTermsDays: 14,
        }}
      />,
    );
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Harbor Dental");
    expect((screen.getByLabelText("Hourly rate") as HTMLInputElement).value).toBe("95.5");
    expect((screen.getByLabelText("Sky") as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("First project")).toBeNull();
  });
});
