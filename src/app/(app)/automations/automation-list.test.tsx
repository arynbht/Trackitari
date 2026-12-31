// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { AutomationRow, Chore, PastRun } from "@/server/automation-record";
import { deleteAutomation, saveAutomation, setAutomation, switchAllOff, tryAutomation } from "./actions";
import { AutomationList } from "./automation-list";

vi.mock("./actions", () => ({
  deleteAutomation: vi.fn(async () => ({ ok: true })),
  saveAutomation: vi.fn(async () => ({ ok: true, data: "new" })),
  setAutomation: vi.fn(async () => ({ ok: true })),
  switchAllOff: vi.fn(async () => ({ ok: true })),
  tryAutomation: vi.fn(async () => ({ ok: true, data: { act: [], overLimit: 0 } })),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  // Back to the answers above. Clearing alone would leave an unused answer for the next test.
  vi.resetAllMocks();
});

const marsh: Chore = { action: "email_reminder", kind: "invoice", named: { who: "Marsh Bakery", about: "INV-0038" } };
const emailed: PastRun = { ...marsh, id: "run1", outcome: "done", reason: "", date: "2026-12-07" };
const failed: PastRun = {
  ...marsh,
  id: "run2",
  outcome: "failed",
  reason: "Marsh Bakery has no email address. Add one on their page.",
  date: "2026-12-06",
};
const held: PastRun = { ...marsh, id: "run3", outcome: "over_limit", reason: "", date: "2026-12-05" };

const late: AutomationRow = {
  id: "a1",
  trigger: "invoice.overdue",
  action: "email_reminder",
  atLeast: 7,
  enabled: true,
  dailyLimit: 20,
  removed: false,
  runs: [emailed, failed, held],
};
const budget: AutomationRow = {
  ...late,
  id: "a2",
  trigger: "project.budget",
  action: "notify_me",
  atLeast: 80,
  enabled: false,
  runs: [],
};
const LATE = "When an invoice is 7 days late, email the client a reminder.";
const BUDGET = "When a project has used 80% of its budget, tell me.";

const show = (rules: AutomationRow[]) => render(<AutomationList rules={rules} currency="USD" />);
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
/** For a button that is busy until the server has answered. */
async function pressWhenReady(name: string): Promise<void> {
  await vi.waitFor(() => expect(button(name).disabled).toBe(false));
  press(name);
}
const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const valueOf = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const offered = (label: string) =>
  within(screen.getByLabelText(label))
    .getAllByRole("option")
    .map((option) => option.textContent);
const wouldDo = (act: Chore[], overLimit = 0) =>
  vi.mocked(tryAutomation).mockResolvedValueOnce({ ok: true, data: { act, overLimit } });

describe("deleting one", () => {
  test("asks first, and says that what it did stays", async () => {
    show([late, budget]);
    press(`Delete: ${LATE}`);
    expect(screen.getByRole("dialog").textContent).toContain("What it already did stays on record");
    expect(deleteAutomation).not.toHaveBeenCalled();
    press("Delete it");
    await vi.waitFor(() => expect(deleteAutomation).toHaveBeenCalledWith("a1"));
  });

  test("leaves its past runs to read, with nothing to switch on or change", () => {
    show([{ ...late, enabled: false, removed: true }]);
    expect(screen.getByRole("heading", { name: "Deleted" })).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: /^(Change|Delete)/ })).toBeNull();
    press(`Show what it did: ${LATE}`);
    expect(screen.getByRole("list", { name: "What it did" }).textContent).toContain(
      "Emailed Marsh Bakery about INV-0038.",
    );
  });
});

describe("the rows", () => {
  test("read as their sentence, with a real switch and what they did last", () => {
    show([late, budget]);
    const [first, second] = screen.getAllByRole("listitem");

    expect(first!.textContent).toContain(LATE);
    expect(first!.textContent).toContain("Emailed Marsh Bakery, Dec 7");
    expect(second!.textContent).toContain(BUDGET);
    expect(second!.textContent).toContain("Hasn’t done anything yet");
    expect(screen.getByRole("switch", { name: LATE }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("switch", { name: BUDGET }).getAttribute("aria-checked")).toBe("false");
    expect(button(`Change: ${BUDGET}`)).toBeTruthy();
  });

  test("say so when the last thing they tried failed", () => {
    show([{ ...late, runs: [failed] }]);
    expect(screen.getByRole("listitem").textContent).toContain("Couldn’t email Marsh Bakery about INV-0038, Dec 6");
  });

  test("switch off at once, and back on only through what they would do now", async () => {
    show([late, budget]);
    fireEvent.click(screen.getByRole("switch", { name: LATE }));
    await vi.waitFor(() => expect(setAutomation).toHaveBeenCalledWith({ id: "a1", enabled: false }));
    fireEvent.click(screen.getByRole("switch", { name: BUDGET }));
    expect(setAutomation).toHaveBeenCalledTimes(1);
    press("Show what it would do");
    await pressWhenReady("Switch it on");
    await vi.waitFor(() =>
      expect(saveAutomation).toHaveBeenCalledWith(expect.objectContaining({ id: "a2", switchOn: true })),
    );
  });

  test("show why a switch didn't move", async () => {
    vi.mocked(setAutomation).mockResolvedValueOnce({ ok: false, error: "That automation isn't there any more." });
    show([late]);
    fireEvent.click(screen.getByRole("switch"));
    expect((await screen.findByRole("alert")).textContent).toBe("That automation isn't there any more.");
  });
});

describe("adding and changing one", () => {
  test("builds the sentence from choices, and offers only what that rule allows", () => {
    show([late]);
    press("Add an automation");
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain(LATE);
    expect(offered("Then")).toEqual(["email the client a reminder", "tell me"]);

    choose("When", "project.budget");
    expect(offered("Then")).toEqual(["tell me"]);
    expect(dialog.textContent).toContain(BUDGET);

    choose("When", "client.unbilled");
    expect(offered("Then")).toEqual(["draft their invoice", "tell me"]);
    choose("Amount not yet billed", "1,500");
    expect(dialog.textContent).toContain("When a client has $1,500 or more not yet billed, draft their invoice.");

    choose("When", "timer.running");
    expect(offered("Then")).toEqual(["tell me"]);
  });

  test("shows what would happen right now before it can be switched on", async () => {
    wouldDo([marsh]);
    wouldDo([marsh]);
    show([late]);
    press("Add an automation");
    expect(screen.queryByRole("button", { name: "Switch it on" })).toBeNull();

    press("Show what it would do");
    expect(await screen.findByText("Right now this would email Marsh Bakery about INV-0038.")).toBeTruthy();
    const terms = { id: null, trigger: "invoice.overdue", action: "email_reminder", atLeast: 7, dailyLimit: 20 };
    expect(tryAutomation).toHaveBeenCalledWith(terms);
    expect(saveAutomation).not.toHaveBeenCalled();

    // A second press in the same place asks again, and switches nothing on.
    await pressWhenReady("Show what it would do");
    expect(tryAutomation).toHaveBeenCalledTimes(2);
    expect(saveAutomation).not.toHaveBeenCalled();
    await pressWhenReady("Switch it on");
    await vi.waitFor(() => expect(saveAutomation).toHaveBeenCalledWith({ ...terms, switchOn: true }));
  });

  test("asks to be shown again when a choice changes", async () => {
    wouldDo([marsh]);
    show([late]);
    press("Add an automation");
    press("Show what it would do");
    await screen.findByRole("button", { name: "Switch it on" });

    choose("Days late", "14");

    expect(screen.queryByText(/Right now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Switch it on" })).toBeNull();
  });

  test("says when there is nothing to do yet, and can be saved switched off", async () => {
    show([late]);
    press("Add an automation");
    press("Show what it would do");
    const nothing = "Right now there is nothing for it to do. It will act when something matches.";
    expect(await screen.findByText(nothing)).toBeTruthy();

    await pressWhenReady("Save it switched off");
    await vi.waitFor(() => expect(saveAutomation).toHaveBeenCalledWith(expect.objectContaining({ switchOn: false })));
  });

  test("says how many would wait for another day", async () => {
    wouldDo([marsh, { ...marsh, named: { who: "Old Mill", about: "INV-0040" } }], 3);
    show([late]);
    press("Add an automation");
    press("Show what it would do");
    const would =
      "Right now this would email Marsh Bakery about INV-0038 and email Old Mill about INV-0040. " +
      "3 more would wait, because it acts at most 20 times a day.";
    expect(await screen.findByText(would)).toBeTruthy();
  });

  test("won't try a number that isn't one", () => {
    show([late]);
    press("Add an automation");
    choose("Days late", "1.5");
    press("Show what it would do");

    expect(screen.getByText("Enter a whole number, 1 or more.")).toBeTruthy();
    expect(tryAutomation).not.toHaveBeenCalled();
  });

  test("changing one starts from what is there, and leaves its switch alone", async () => {
    show([{ ...late, trigger: "client.unbilled", action: "notify_me", atLeast: 50050, dailyLimit: 3 }]);
    press(/^Change:/);
    expect(valueOf("When")).toBe("client.unbilled");
    expect(valueOf("Amount not yet billed")).toBe("500.5");
    expect(valueOf("Then")).toBe("notify_me");

    press("Show what it would do");
    await pressWhenReady("Save changes");

    await vi.waitFor(() =>
      expect(saveAutomation).toHaveBeenCalledWith({
        id: "a1",
        trigger: "client.unbilled",
        action: "notify_me",
        atLeast: 50050,
        dailyLimit: 3,
        switchOn: false,
      }),
    );
  });
});

describe("switching everything off, and the record", () => {
  test("asks once, then switches them all off", async () => {
    show([late, budget]);
    press("Switch everything off");
    expect(switchAllOff).not.toHaveBeenCalled();

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Switch everything off" }));

    await vi.waitFor(() => expect(switchAllOff).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("isn't offered when everything is off already", () => {
    show([budget]);
    expect(screen.queryByRole("button", { name: "Switch everything off" })).toBeNull();
  });

  test("shows the last runs in words, with failures and their reasons", () => {
    const told: PastRun = { ...emailed, id: "run4", action: "notify_me", kind: "timer", date: "2026-12-04" };
    const already: PastRun = { ...emailed, id: "run6", outcome: "nothing_to_do", date: "2026-12-02" };
    const gone: PastRun = { ...emailed, id: "run5", named: null, date: "2026-12-03" };
    show([{ ...late, runs: [...late.runs, told, gone, already] }]);
    expect(screen.queryByText(/Couldn’t/)).toBeNull();

    press(`Show what it did: ${LATE}`);

    const runs = within(screen.getByRole("list", { name: "What it did" }))
      .getAllByRole("listitem")
      .map((run) => run.textContent);
    expect(runs).toEqual([
      "Dec 7Emailed Marsh Bakery about INV-0038.",
      "Dec 6Couldn’t email Marsh Bakery about INV-0038. Marsh Bakery has no email address. Add one on their page.",
      "Dec 5Didn’t email Marsh Bakery about INV-0038, because the daily limit was reached.",
      "Dec 4Told Marsh Bakery about a timer on INV-0038.",
      "Dec 3Emailed about something since deleted.",
      "Dec 2Didn’t email Marsh Bakery about INV-0038, because another automation had already sent it that day.",
    ]);
    expect(button(`Hide what it did: ${LATE}`).getAttribute("aria-expanded")).toBe("true");
  });
});

describe("with none yet", () => {
  test.each([
    ["Remind late clients after 7 days", LATE],
    ["Warn me at 80% of a budget", BUDGET],
    ["Draft an invoice at $1,000 unbilled", "When a client has $1,000 or more not yet billed, draft their invoice."],
  ])("offers to start from: %s", (name, sentence) => {
    show([]);
    press(name);
    expect(screen.getByRole("dialog").textContent).toContain(sentence);
  });

  test("still lets a person build their own", () => {
    show([]);
    press("Add an automation");
    expect(screen.getByLabelText("When")).toBeTruthy();
  });
});
