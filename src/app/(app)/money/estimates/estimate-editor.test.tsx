// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { deleteDraft, linkAgain, saveDraft, send } from "./actions";
import { EstimateEditor } from "./estimate-editor";
import { readHours, type EditedEstimate } from "./typed-estimate";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), unstable_rethrow: () => {} }));
vi.mock("./actions", () => ({
  saveDraft: vi.fn(async () => ({ ok: true, data: "e1" })),
  send: vi.fn(async () => ({ ok: true, data: { id: "e1", url: "https://app.test/c/token" } })),
  startProject: vi.fn(),
  linkAgain: vi.fn(async () => ({ ok: true, data: "https://app.test/c/another" })),
  deleteDraft: vi.fn(async () => ({ ok: true, data: undefined })),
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

const clients = [{ id: "c1", name: "Calloway Studio" }];
const saved: EditedEstimate = {
  id: "e1",
  clientId: "c1",
  clientName: "Calloway Studio",
  title: "Booking page",
  validUntil: "2027-01-08",
  projectId: null,
  status: "draft",
  lines: [
    { description: "Design", minutes: 2420, rateCents: 11000, amountCents: 443667 },
    { description: "Domain name", minutes: null, rateCents: null, amountCents: 2500 },
  ],
};

const show = (estimate: EditedEstimate | null = null) =>
  render(<EstimateEditor estimate={estimate} clients={clients} currency="USD" today="2026-12-09" />);

const line = (n: number) => within(screen.getByRole("group", { name: `Line ${n}` }));
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const total = () => screen.getByText("Total").parentElement?.textContent;

function fill() {
  type(field("Client"), "c1");
  type(field("Title"), "Booking page");
  type(line(1).getByLabelText("Description"), "Design");
  type(line(1).getByLabelText("Hours"), "1h 30m");
  type(line(1).getByLabelText("Rate an hour"), "110");
}

test("hours are read the way the quick-add box reads them, and a plain number is hours", () => {
  expect(["8", "1.5", "1:30", "1h 30m", "45m", "40h", "120"].map(readHours)).toEqual([480, 90, 90, 90, 45, 2400, 7200]);
  expect(["", "0", "soon", "9-11", "8 at 2", "-3"].map(readHours)).toEqual([null, null, null, null, null, null]);
});

describe("writing an estimate", () => {
  test("has a client, a title, a last day and a line, and the total follows what is typed", () => {
    show();
    expect(field("Good until").type).toBe("date");
    fill();
    expect(total()).toBe("Total$165");
    press("Add a fixed amount");
    type(line(2).getByLabelText("Amount"), "25.50");
    expect(total()).toBe("Total$190.50");
    expect(line(2).queryByLabelText("Hours")).toBeNull();
  });

  test("lines are added and removed with the keyboard, and focus follows", async () => {
    const user = userEvent.setup();
    show();
    screen.getByRole("button", { name: "Add hours" }).focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(line(2).getByLabelText("Description"));
    screen.getByRole("button", { name: "Remove line 2" }).focus();
    await user.keyboard(" ");
    expect(screen.queryByRole("group", { name: "Line 2" })).toBeNull();
    expect(document.activeElement).toBe(line(1).getByLabelText("Description"));
  });

  test("focus comes back to the same line each time the one after it goes", async () => {
    const user = userEvent.setup();
    show();
    press("Add hours");
    press("Add hours");
    for (const number of [3, 2]) {
      line(1).getByLabelText("Hours").focus();
      await user.click(screen.getByRole("button", { name: `Remove line ${number}` }));
      expect(document.activeElement).toBe(line(number - 1).getByLabelText("Description"));
    }
    press("Add hours");
    await user.click(screen.getByRole("button", { name: "Remove line 2" }));
    expect(document.activeElement).toBe(line(1).getByLabelText("Description"));
  });

  test("a saved draft opens with what was saved, hours over a day too", () => {
    show(saved);
    expect(field("Title").value).toBe("Booking page");
    expect(line(1).getByLabelText<HTMLInputElement>("Hours").value).toBe("40.33");
    expect(line(2).getByLabelText<HTMLInputElement>("Amount").value).toBe("25");
    expect(total()).toBe("Total$4,461.67");
  });
});

describe("saving and sending", () => {
  const lines = [{ description: "Design", minutes: 90, rateCents: 11000 }];
  const typed = { id: null, clientId: "c1", title: "Booking page", validUntil: null, lines };

  test("Save draft keeps it and moves to its own address", async () => {
    show();
    fill();
    press("Save draft");
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/money/estimates/e1?saved=1"));
    expect(saveDraft).toHaveBeenCalledWith(typed);
    expect(send).not.toHaveBeenCalled();
  });

  test("the page a new draft moves to still says it is saved", () => {
    render(<EstimateEditor estimate={saved} clients={clients} currency="USD" today="2026-12-09" justSaved />);
    expect(screen.getByRole("status").textContent).toBe("Saved.");
  });

  test("saving a saved draft again says it is saved", async () => {
    show(saved);
    press("Save draft");
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  test("what is missing is said beside its field, and nothing is sent", () => {
    show();
    press("Send estimate");
    expect(field("Client").getAttribute("aria-invalid")).toBe("true");
    expect(field("Title").getAttribute("aria-invalid")).toBe("true");
    expect(line(1).getByLabelText("Hours").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field("Client"));
    expect(screen.queryByRole("button", { name: "Send it" })).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  test("an estimate whose last day has passed can't be sent", () => {
    show({ ...saved, validUntil: "2026-12-01" });
    press("Send estimate");
    expect(field("Good until").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByRole("button", { name: "Send it" })).toBeNull();
  });

  test("Send estimate asks once, then shows words and the client's link to copy", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show();
    fill();
    press("Send estimate");
    expect(send).not.toHaveBeenCalled();
    press("Send it");
    const link = await screen.findByLabelText<HTMLInputElement>("Link");
    expect(link.value).toBe("https://app.test/c/token");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(typed);
    expect(screen.queryByLabelText("Title")).toBeNull();
    expect(screen.getByText("Design")).toBeTruthy();
    press("Copy");
    expect(writeText).toHaveBeenCalledWith("https://app.test/c/token");
    vi.unstubAllGlobals();
  });

  test("a refused send says why and keeps what was typed", async () => {
    vi.mocked(send).mockResolvedValueOnce({ ok: false, error: "That client isn't there. Reload the page." });
    show();
    fill();
    press("Send estimate");
    press("Send it");
    expect((await screen.findByRole("alert")).textContent).toBe("That client isn't there. Reload the page.");
    expect(field("Title").value).toBe("Booking page");
  });

  test("a sent one is words and lines, not fields", () => {
    show({ ...saved, status: "sent" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "$4,461.67 is waiting for a yes from Calloway Studio.",
    );
    expect(screen.getByText("40:20 hours at $110")).toBeTruthy();
  });

  test("an accepted one can start the project", () => {
    show({ ...saved, status: "accepted" });
    expect(screen.getByRole("button", { name: /Start the project/ })).toBeTruthy();
  });
});

describe("an estimate that is there", () => {
  test("a sent one gives a new link and says the old one still works", async () => {
    show({ ...saved, status: "sent" });
    press("Get the link again");
    expect(((await screen.findByLabelText("Link")) as HTMLInputElement).value).toBe("https://app.test/c/another");
    expect(linkAgain).toHaveBeenCalledWith("e1");
    expect(screen.getByRole("dialog").textContent).toContain("One you sent before keeps working");
    expect(screen.queryByRole("button", { name: "Delete draft" })).toBeNull();
  });

  test("a draft is deleted once that is confirmed, and one never saved has nothing to delete", async () => {
    show(saved);
    expect(screen.queryByRole("button", { name: "Get the link again" })).toBeNull();
    press("Delete draft");
    expect(deleteDraft).not.toHaveBeenCalled();
    press("Delete it");
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/money/estimates"));
    expect(deleteDraft).toHaveBeenCalledWith("e1");
    cleanup();
    show();
    expect(screen.queryByRole("button", { name: "Delete draft" })).toBeNull();
  });
});
