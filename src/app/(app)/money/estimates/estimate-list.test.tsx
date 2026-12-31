// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { startProject } from "./actions";
import { EstimateList, EstimatesTop, headline, WaitingPicture, type EstimateListRow } from "./estimate-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), unstable_rethrow: () => {} }));
vi.mock("./actions", () => ({
  startProject: vi.fn(async () => ({ ok: true, data: "p1" })),
  saveDraft: vi.fn(),
  send: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const waiting: EstimateListRow = {
  id: "e1",
  clientId: "c1",
  clientName: "Calloway Studio",
  color: "coral",
  title: "Client login for drawings",
  validUntil: "2027-01-08",
  sentOn: "2026-12-02",
  projectId: null,
  totalCents: 220000,
  totalMinutes: 1200,
  status: "sent",
};
const also: EstimateListRow = { ...waiting, id: "e2", clientName: "Harbor Dental", color: "sun", totalCents: 66000 };
const accepted: EstimateListRow = { ...waiting, id: "e3", title: "Booking page", status: "accepted" };
const ranOut: EstimateListRow = {
  ...waiting,
  id: "e4",
  title: "Old offer",
  status: "expired",
  validUntil: "2026-12-01",
};
const draft: EstimateListRow = { ...waiting, id: "e5", title: "New site", status: "draft", sentOn: null };
const no: EstimateListRow = { ...waiting, id: "e6", title: "Logo", status: "declined" };

const show = (rows: EstimateListRow[]) => render(<EstimateList estimates={rows} currency="USD" />);
const row = (title: string) => screen.getByRole("link", { name: new RegExp(title) }).closest("li") as HTMLElement;

describe("the estimates page", () => {
  test("says what is waiting for an answer", () => {
    expect(headline([waiting, also, accepted, draft], "USD")).toBe("$2,860 is waiting for a yes.");
    expect(headline([accepted, draft], "USD")).toBe("No estimate is waiting for an answer.");
    expect(headline([], "USD")).toBe("No estimates yet.");
  });

  test("opens with that sentence over the picture of what is waiting", () => {
    render(<EstimatesTop estimates={[waiting, also]} currency="USD" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("$2,860 is waiting for a yes.");
    expect(screen.getByRole("list", { name: "Waiting for a yes" })).toBeTruthy();
  });

  test("a row shows the client's colour, client, title, where it stands and the total", () => {
    show([waiting, accepted, ranOut, draft, no]);
    const first = row("Client login for drawings");
    expect(first.innerHTML).toContain("var(--coral)");
    expect(first.textContent).toContain("Calloway Studio");
    expect(first.textContent).toContain("Sent Dec 2, waiting");
    expect(first.textContent).toContain("$2,200");
    expect(row("Booking page").textContent).toContain("Accepted");
    expect(row("Old offer").textContent).toContain("Ran out Dec 1");
    expect(row("New site").textContent).toContain("Not sent yet");
    expect(row("Logo").textContent).toContain("Declined");
  });

  test("a sent one with no known day says it is waiting", () => {
    show([{ ...waiting, sentOn: undefined }]);
    expect(row("Client login").textContent).toContain("Sent, waiting");
  });

  test("the picture reads out each estimate that is waiting", () => {
    render(<WaitingPicture estimates={[waiting, also, draft]} currency="USD" />);
    const picture = screen.getByRole("list", { name: "Waiting for a yes" });
    const blocks = within(picture).getAllByRole("link");
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.textContent).toContain("Calloway Studio");
    expect(blocks[0]?.textContent).toContain("$2,200");
    expect(blocks[0]?.getAttribute("href")).toBe("/money/estimates/e1");
  });

  test("offers a new estimate, also when there are none", () => {
    show([]);
    fireEvent.click(screen.getByRole("button", { name: "New estimate" }));
    expect(push).toHaveBeenCalledWith("/money/estimates/new");
  });
});

describe("an accepted estimate", () => {
  test("starts the project and goes to the client's page", async () => {
    show([accepted, waiting]);
    expect(screen.getAllByRole("button", { name: /Start the project/ })).toHaveLength(1);
    fireEvent.click(within(row("Booking page")).getByRole("button", { name: /Start the project/ }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/clients/c1"));
    expect(startProject).toHaveBeenCalledWith("e3");
  });

  test("whose project was started has no button left", () => {
    show([{ ...accepted, projectId: "p1" }]);
    expect(screen.queryByRole("button", { name: /Start the project/ })).toBeNull();
    expect(row("Booking page").textContent).toContain("Accepted, project started");
  });

  test("that is refused says why and stays", async () => {
    vi.mocked(startProject).mockResolvedValueOnce({ ok: false, error: "That already exists." });
    show([accepted]);
    fireEvent.click(screen.getByRole("button", { name: /Start the project/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("That already exists.");
    expect(push).not.toHaveBeenCalled();
  });
});
