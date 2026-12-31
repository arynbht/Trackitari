// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { ClientSummary } from "@/server/clients";
import { saveProject } from "../projects/actions";
import { saveClient } from "./actions";
import { ClientDialog } from "./client-dialog";
import { ClientList } from "./client-list";

vi.mock("next/navigation", async () => (await import("@test/address")).navigation());
vi.mock("./actions", () => ({ saveClient: vi.fn(async () => ({ ok: true, data: "new" })) }));
vi.mock("../projects/actions", () => ({ saveProject: vi.fn(async () => ({ ok: true, data: "p9" })) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/clients");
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
    type("Round time up to", "15");
    fireEvent.click(screen.getByLabelText("Every entry needs a note"));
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
        roundMinutes: "15",
        noteRequired: true,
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
          roundMinutes: 1,
          noteRequired: true,
        }}
      />,
    );
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Harbor Dental");
    expect((screen.getByLabelText("Hourly rate") as HTMLInputElement).value).toBe("95.5");
    expect((screen.getByLabelText("Sky") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Round time up to") as HTMLSelectElement).value).toBe("1");
    expect((screen.getByLabelText("Every entry needs a note") as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("First project")).toBeNull();
  });
});

describe("an address that asks for something new", () => {
  const open = (what: string, clients = [harbor], canManage = true) => {
    window.history.replaceState(null, "", `/clients?new=${what}`);
    show(clients, canManage);
  };
  const title = () => screen.queryByRole("dialog")?.querySelector("h2")?.textContent;

  test("opens the client window, and closing it clears the address", () => {
    open("client");
    expect(title()).toBe("Add a client");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(window.location.pathname + window.location.search).toBe("/clients");
    expect(title()).toBeUndefined();
  });

  test("opens the project window with the clients to choose from, then goes to the new project", async () => {
    open("project", [harbor, old]);
    expect(title()).toBe("Add a project");
    const names = [...(screen.getByLabelText("Client") as HTMLSelectElement).options].map((option) => option.text);
    expect(names).toEqual(["Choose one", "Harbor Dental"]);
    fireEvent.change(screen.getByLabelText("Client"), { target: { value: "a1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Recall emails" } });
    fireEvent.click(screen.getByRole("button", { name: "Add project" }));
    await vi.waitFor(() => expect(useRouter().replace).toHaveBeenCalledWith("/projects/p9"));
    expect(saveProject).toHaveBeenCalledWith(expect.objectContaining({ clientId: "a1", name: "Recall emails" }));
  });

  test("with no client yet, a project asks for one first", () => {
    open("project", []);
    fireEvent.click(screen.getByRole("button", { name: "Add a client" }));
    expect(title()).toBe("Add a client");
    expect(window.location.search).toBe("?new=client");
  });

  test("opens nothing for a member", () => {
    open("client", [harbor], false);
    expect(title()).toBeUndefined();
  });
});
