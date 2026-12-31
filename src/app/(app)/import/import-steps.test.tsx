// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { Preview } from "@/server/imports";
import { requireMember, type Member } from "@/server/member";
import { bringIn, previewRows, undo } from "./actions";
import { ImportSteps } from "./import-steps";
import ImportPage from "./page";
import type { PastRow } from "./past-imports";

vi.mock("./actions", () => ({ previewRows: vi.fn(), bringIn: vi.fn(), undo: vi.fn() }));
vi.mock("@/server/member", () => ({ requireMember: vi.fn() }));
vi.mock("@/db/client", () => ({ asUser: vi.fn(async (_: string, work: (tx: unknown) => unknown) => work({})) }));
vi.mock("@/server/imports", () => ({ clientNames: vi.fn(async () => []), listImports: vi.fn(async () => []) }));
vi.mock("@/ui/page-top", () => ({ PageTop: ({ title }: { title: string }) => <h1>{title}</h1> }));

const nothingNew: Preview = { count: 0, minutes: 0, newClients: [], newProjects: [], alreadyThere: [] };

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
beforeEach(() => {
  vi.mocked(previewRows).mockResolvedValue({ ok: true, data: nothingNew });
  vi.mocked(bringIn).mockResolvedValue({ ok: true, data: "new" });
  vi.mocked(undo).mockResolvedValue({ ok: true, data: undefined });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const clients = [{ name: "Harbor Dental", projects: ["Website"] }];
const past: PastRow = { id: "a1", fileName: "may.csv", rowCount: 214, minutes: 18750, on: "Dec 9", undone: false };

const show = (rows: PastRow[] = []) => render(<ImportSteps clients={clients} past={rows} />);

const HEAD = "Date,Client,Project,Description,Hours";
const GOOD = [HEAD, "2026-12-09,Harbor Dental,Website,Logo,1.5", "2026-12-09,harbor dental,website,Call,1"];

function choose(lines: string[], name = "hours.csv") {
  const file = new File([lines.join("\n")], name, { type: "text/csv" });
  fireEvent.change(screen.getByLabelText("CSV file"), { target: { files: [file] } });
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const sentRows = () => vi.mocked(bringIn).mock.calls[0]![0].rows;

describe("bringing in a file", () => {
  test("starts by asking for a file and saying what it needs", () => {
    show();
    expect(screen.getByLabelText("CSV file")).toBeTruthy();
    expect(document.body.textContent).toContain("Date, Client, and either Hours or Start and End");
    expect(screen.queryByText("Files brought in")).toBeNull();
  });

  test("the button says exactly what will happen, and problem rows are listed by line", async () => {
    show();
    choose([...GOOD, "soon,Harbor Dental,Website,Logo,1", "2026-12-09,,Website,Logo,1"]);
    await button("Bring in 2 rows, 2:30");
    expect(document.body.textContent).toContain("2 rows have problems and will be left out");
    expect(screen.getByText("Line 4").parentElement?.textContent).toContain("“soon” isn't a date");
    expect(screen.getByText("Line 5").parentElement?.textContent).toContain("There's no client");
  });

  test("brings in the ready rows and says it is done", async () => {
    show();
    choose(GOOD);
    fireEvent.click(await button("Bring in 2 rows, 2:30"));
    expect((await screen.findByRole("status")).textContent).toContain("Brought in 2 rows, 2:30 from hours.csv.");
    expect(vi.mocked(bringIn).mock.calls[0]![0].fileName).toBe("hours.csv");
    expect(sentRows()).toHaveLength(2);
    expect(screen.getByLabelText("CSV file")).toBeTruthy();
  });

  test("two quick presses bring the file in once", async () => {
    vi.mocked(bringIn).mockReturnValue(new Promise(() => {}));
    show();
    choose(GOOD);
    const go = await button("Bring in 2 rows, 2:30");
    fireEvent.click(go);
    fireEvent.click(go);
    expect(bringIn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Bringing in" }).hasAttribute("disabled")).toBe(true);
  });

  test("leaves out rows already there unless asked to bring them again", async () => {
    vi.mocked(previewRows).mockResolvedValue({ ok: true, data: { ...nothingNew, alreadyThere: [2] } });
    show();
    choose(GOOD);
    await button("Bring in 1 row, 1:00");
    expect(document.body.textContent).toContain("1 row is already logged");
    fireEvent.click(screen.getByRole("checkbox"));
    expect(await button("Bring in 2 rows, 2:30")).toBeTruthy();
  });

  test("says when every row is already there", async () => {
    vi.mocked(previewRows).mockResolvedValue({ ok: true, data: { ...nothingNew, alreadyThere: [2, 3] } });
    show();
    choose(GOOD);
    expect((await button("Nothing new to bring in")).hasAttribute("disabled")).toBe(true);
  });

  test("a name that doesn't match can be pointed at one you have", async () => {
    show();
    choose([HEAD, "2026-12-09,Harbour,Web,Logo,1"]);
    fireEvent.change(await screen.findByLabelText("Client “Harbour” in your file"), {
      target: { value: "Harbor Dental" },
    });
    fireEvent.change(await screen.findByLabelText("Project “Web” for Harbor Dental"), {
      target: { value: "Website" },
    });
    fireEvent.click(await button("Bring in 1 row, 1:00"));
    await screen.findByRole("status");
    expect(sentRows()[0]).toMatchObject({ client: "Harbor Dental", project: "Website" });
  });

  test("names the clients and projects it will add", async () => {
    vi.mocked(previewRows).mockResolvedValue({
      ok: true,
      data: { ...nothingNew, newClients: ["Marsh"], newProjects: [{ client: "Marsh", project: "General" }] },
    });
    show();
    choose([HEAD, "2026-12-09,Marsh,,Logo,1"]);
    await button("Bring in 1 row, 1:00");
    expect(document.body.textContent).toContain("Adds the client Marsh.");
    expect(document.body.textContent).toContain("Adds the project General for Marsh.");
  });

  test("asks which way round the dates are when the file can't say", async () => {
    show();
    choose([HEAD, "01/02/2026,Harbor Dental,Website,Logo,1"]);
    expect(previewRows).not.toHaveBeenCalled();
    fireEvent.click(await button("1 February"));
    fireEvent.click(await button("Bring in 1 row, 1:00"));
    await screen.findByRole("status");
    expect(sentRows()[0]?.date).toBe("2026-02-01");
  });

  test.each([
    [["Invoice,Amount", "1,2"], "needs a heading row with Date, Client, and either Hours or Start and End"],
    [[HEAD], "has no rows under its headings"],
    [[HEAD, '2026-12-09,"Harbor,Website,Logo,1'], "isn't closed properly"],
    [[HEAD, ...Array.from({ length: 5001 }, () => "2026-12-09,A,B,C,1")], "at most 5,000 rows"],
    [[HEAD, ...Array.from({ length: 600 }, () => `2026-12-09,A,B,${"x".repeat(1900)},1`)], "too big to bring in"],
  ])("says what is wrong with a file it can't use", async (lines, message) => {
    show();
    choose(lines);
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(screen.getByLabelText("CSV file")).toBeTruthy();
    expect(previewRows).not.toHaveBeenCalled();
  });

  test("a file with the day written first that is too big to send is refused before any check", async () => {
    show();
    choose([HEAD, ...Array.from({ length: 600 }, () => `20/12/2026,A,B,${"x".repeat(1900)},1`)]);
    expect((await screen.findByRole("alert")).textContent).toContain("too big to bring in");
    expect(previewRows).not.toHaveBeenCalled();
  });

  test("says it is checking while the check is on its way", async () => {
    vi.mocked(previewRows).mockReturnValue(new Promise(() => {}));
    show();
    choose(GOOD);
    expect(await screen.findByText("Checking 2 rows…")).toBeTruthy();
  });

  test("a check that doesn't arrive can be tried again", async () => {
    vi.mocked(previewRows).mockRejectedValueOnce(new Error("offline"));
    show();
    choose(GOOD);
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing was brought in.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await button("Bring in 2 rows, 2:30")).toBeTruthy();
  });

  test("a refused file keeps the check on screen and can be sent again", async () => {
    vi.mocked(bringIn).mockResolvedValueOnce({ ok: false, error: "That didn't save. Nothing was changed." });
    show();
    choose(GOOD);
    fireEvent.click(await button("Bring in 2 rows, 2:30"));
    expect((await screen.findByRole("alert")).textContent).toBe("That didn't save. Nothing was changed.");
    fireEvent.click(screen.getByRole("button", { name: "Bring in 2 rows, 2:30" }));
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  test("another file can be chosen instead, with the keyboard only", async () => {
    const user = userEvent.setup();
    show();
    choose(GOOD);
    const other = await button("Choose another file");
    other.focus();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("button", { name: /Bring in/ })).toBeNull();
    expect(bringIn).not.toHaveBeenCalled();
  });
});

describe("files brought in", () => {
  test("are listed with their rows and hours, and an undone one says so", () => {
    show([past, { ...past, id: "b2", fileName: `${"long".repeat(50)}.csv`, minutes: 0, undone: true }]);
    const [first, second] = screen.getAllByRole("listitem");
    expect(first?.textContent).toContain("may.csv");
    expect(first?.textContent).toContain("214 rows, brought in Dec 9");
    expect(first?.textContent).toContain("312:30");
    expect(within(second!).queryByRole("button")).toBeNull();
    expect(second?.textContent).toContain("Undone");
  });

  test("undo asks first, naming what goes", async () => {
    show([past]);
    fireEvent.click(screen.getByRole("button", { name: "Undo may.csv" }));
    expect(undo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove 312:30" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove 312:30" })).toBeNull());
    expect(undo).toHaveBeenCalledWith("a1");
  });

  test("a refused undo says why", async () => {
    vi.mocked(undo).mockResolvedValue({ ok: false, error: "2 of the 3 rows from this file are on an invoice." });
    show([past]);
    fireEvent.click(screen.getByRole("button", { name: "Undo may.csv" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove 312:30" }));
    expect((await screen.findByRole("alert")).textContent).toContain("2 of the 3 rows");
  });
});

describe("who can open the page", () => {
  const member = { userId: "u", workspaceId: "w", timezone: "UTC", canManage: true } as Member;

  test("a manager gets the file chooser", async () => {
    vi.mocked(requireMember).mockResolvedValue(member);
    render(await ImportPage());
    expect(screen.getByLabelText("CSV file")).toBeTruthy();
  });

  test("a member is told who can bring hours in", async () => {
    vi.mocked(requireMember).mockResolvedValue({ ...member, canManage: false });
    render(await ImportPage());
    expect(screen.queryByLabelText("CSV file")).toBeNull();
    expect(document.body.textContent).toContain("Only an owner or a manager can bring in a file.");
  });
});
