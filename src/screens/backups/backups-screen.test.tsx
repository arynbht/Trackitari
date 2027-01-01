// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { afterEach, expect, test, vi } from "vitest";
import { clients, timeEntries } from "@/data/schema";
import { loadSettings, saveSettings } from "@/data/settings";
import { addDays, instantAt } from "@/domain/time";
import type { Backup, Native } from "@/native/native";
import { SAMPLE_TODAY, SAMPLE_ZONE } from "@/sample/fill";
import { app } from "@/ui/app";
import { BackupsScreen } from "./backups-screen";

afterEach(cleanup);

const copy = (days: number, minutes: number, more: Partial<Backup> = {}): Backup => {
  const at = instantAt(addDays(SAMPLE_TODAY, -days), minutes, SAMPLE_ZONE).getTime();
  return { name: `day-${at}.db`, at, bytes: 1000, entries: 10, clients: 2, why: "day", ...more };
};

const ELEVEN = [
  copy(0, 544),
  copy(1, 531),
  copy(2, 552, { why: "update" }),
  copy(5, 520),
  ...[6, 7, 8, 9, 12, 13, 14].map((days) => copy(days, 500)),
];

const holding = (copies: Backup[]) => ({ backups: vi.fn(async () => copies) });

async function show(own: Partial<Native> = holding(ELEVEN)) {
  const native = await openForTest(own);
  render(<BackupsScreen />);
  await screen.findByRole("heading", { name: "Copies" });
  return { native, user: userEvent.setup() };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const press = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole("button", { name }));
const rows = () =>
  within(screen.getByRole("region", { name: "Copies" }))
    .getAllByRole("listitem")
    .map((row) => row.textContent);
const secondFolder = (native: Native) => native.store.read(async (tx) => (await loadSettings(tx)).secondFolder);

test("the headline says when the last copy was made, and that all are on this computer", async () => {
  await show();
  expect(headline()).toBe("Your last copy is from today, 9:04 am.All 11 are on this computer.");
  expect(within(screen.getByRole("list", { name: "The last 14 days" })).getAllByRole("listitem")).toHaveLength(14);
});

test("with a second place the headline stops warning", async () => {
  const native = await openForTest(holding(ELEVEN));
  await native.store.write((tx) => saveSettings(tx, { secondFolder: "E:\\Backups" }));
  render(<BackupsScreen />);
  await screen.findByText("E:\\Backups");
  expect(headline()).toBe("Your last copy is from today, 9:04 am.");
});

test("with no copy yet it says so plainly", async () => {
  await show(holding([]));
  expect(headline()).toBe("There is no copy of your data yet.");
  expect(screen.queryByRole("button", { name: "Go back to this" })).toBeNull();
});

test("with no copy for three days it says so plainly", async () => {
  await show(holding([copy(3, 520)]));
  expect(headline()).toBe(
    "Your last copy is from Sunday, 8:40 am.None made for 3 days, and it is on this computer only.",
  );
});

test("a copy from two days ago is not yet late", async () => {
  await show(holding([copy(2, 520)]));
  expect(headline()).toBe("Your last copy is from Monday, 8:40 am.It is on this computer.");
});

test("choosing a folder saves it, copies at once and says where to", async () => {
  const { native, user } = await show({
    ...holding(ELEVEN),
    chooseFolders: vi.fn(async () => ["E:\\Backups"]),
  });
  await press(user, "Choose a folder");
  expect((await screen.findByRole("status")).textContent).toBe(
    "A copy is now in the Trackitari folder inside E:\\Backups.",
  );
  expect(native.chooseFolders).toHaveBeenCalledWith("Choose a folder for your copies", false);
  expect(native.backupNow).toHaveBeenCalledOnce();
  expect(await secondFolder(native)).toBe("E:\\Backups");
});

test("a copy that can't reach the folder says why", async () => {
  const { user } = await show({
    ...holding(ELEVEN),
    chooseFolders: vi.fn(async () => ["E:\\Backups"]),
    backupNow: vi.fn().mockRejectedValue("The drive E: isn't there."),
  });
  await press(user, "Choose a folder");
  expect((await screen.findByRole("alert")).textContent).toBe(
    "No copy reached E:\\Backups yet. The drive E: isn't there.",
  );
  expect(screen.queryByRole("status")).toBeNull();
});

test("closing the folder window changes nothing", async () => {
  const { native, user } = await show();
  await press(user, "Choose a folder");
  expect(native.backupNow).not.toHaveBeenCalled();
  expect(await secondFolder(native)).toBe("");
});

test("the second place can be changed and turned off", async () => {
  const chooseFolders = vi.fn(async () => ["E:\\Backups"]);
  const { native, user } = await show({ ...holding(ELEVEN), chooseFolders });
  await press(user, "Choose a folder");
  await screen.findByRole("button", { name: "Choose another folder" });
  chooseFolders.mockResolvedValue(["F:\\Copies"]);
  await press(user, "Choose another folder");
  await screen.findByText("F:\\Copies");
  await press(user, "Stop copying there");
  await screen.findByText("Not chosen yet");
  expect(await secondFolder(native)).toBe("");
});

test("the four newest copies are listed with what is in them, and the rest on asking", async () => {
  const { user } = await show();
  expect(rows()).toEqual([
    "Today, 9:04 am10 entries, 2 clientsGo back to this",
    "Yesterday, 8:51 am10 entries, 2 clientsGo back to this",
    "Monday, 9:12 am10 entries, 2 clients, made before an updateGo back to this",
    "Friday, 8:40 am10 entries, 2 clientsGo back to this",
  ]);
  await press(user, "Show all 11");
  expect(rows()).toHaveLength(11);
});

test("a copy says why it was made, and one that can't be opened can't be gone back to", async () => {
  await show(
    holding([
      copy(0, 600, { why: "asked", entries: 1, clients: 1 }),
      copy(0, 500, { why: "restore" }),
      copy(1, 500, { entries: null, clients: null }),
    ]),
  );
  expect(rows()).toEqual([
    "Today, 10:00 am1 entry, 1 client, made when you askedGo back to this",
    "Today, 8:20 am10 entries, 2 clients, made before going back to an older copyGo back to this",
    "Yesterday, 8:20 amThis copy couldn't be opened to count what is in it.",
  ]);
});

test("a copy can be made now, and the folder opened", async () => {
  const { native, user } = await show();
  await press(user, "Make a copy now");
  expect((await screen.findByRole("status")).textContent).toBe("A new copy is made.");
  expect(native.backupNow).toHaveBeenCalledOnce();
  expect(native.backups).toHaveBeenCalledTimes(2);
  await press(user, "Open the folder");
  expect(native.openBackups).toHaveBeenCalledOnce();
});

test("a list that can't be read again says so", async () => {
  const backups = vi.fn(async () => ELEVEN);
  const { user } = await show({ backups });
  backups.mockRejectedValue(new Error("The folder is gone."));
  await press(user, "Make a copy now");
  expect((await screen.findByRole("alert")).textContent).toBe("Your copies couldn't be read. The folder is gone.");
});

/** One copy from Friday that holds this much less than the data file does now. */
async function askedAbout(fewer: { entries: number; clients: number }, own: Partial<Native> = {}) {
  let friday: Backup[] = [];
  const opened = await show({ backups: vi.fn(async () => friday), ...own });
  const here = await opened.native.store.read(async (tx) => ({
    entries: await tx.$count(timeEntries),
    clients: await tx.$count(clients),
  }));
  friday = [copy(5, 520, { entries: here.entries - fewer.entries, clients: here.clients - fewer.clients })];
  await press(opened.user, "Make a copy now");
  await opened.user.click(await screen.findByRole("button", { name: "Go back to this" }));
  return { ...opened, dialog: await screen.findByRole("dialog", { name: "Go back to Friday, 8:40 am?" }) };
}

test("going back first says what will be gone", async () => {
  const { native, user, dialog } = await askedAbout({ entries: 3, clients: 1 });
  expect(dialog.textContent).toContain(
    "3 entries and one client added since then will be gone from your pages. Trackitari first copies what you have now, so you can come back to it.",
  );
  await press(user, "Keep what I have");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(native.restore).not.toHaveBeenCalled();
});

test("going back says what will come back", async () => {
  const { dialog } = await askedAbout({ entries: -2, clients: 0 });
  expect(dialog.textContent).toContain("2 entries removed since then will come back to your pages.");
});

test("going back says both when one is gone and the other comes back", async () => {
  const { dialog } = await askedAbout({ entries: 1, clients: -1 });
  expect(dialog.textContent).toContain(
    "One entry added since then will be gone from your pages. One client removed since then will come back to your pages.",
  );
});

test("a running timer counts as an entry", async () => {
  const { dialog } = await askedAbout({ entries: 0, clients: 0 });
  expect(dialog.textContent).toContain("You have as many entries and clients now as then.");
});

test("afterwards every page reads again and says which copy it went back to", async () => {
  const restore = vi.fn(async () => {
    await app().store.write((tx) => saveSettings(tx, { secondFolder: "E:\\Then" }));
  });
  const opened = await askedAbout({ entries: 3, clients: 0 }, { restore });
  await press(opened.user, "Go back to Friday");
  expect((await screen.findByRole("status")).textContent).toBe("You went back to the copy from Friday, 8:40 am.");
  expect(restore).toHaveBeenCalledWith(expect.stringMatching(/^day-/));
  await screen.findByText("E:\\Then");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a copy that can't be put back says why and stays in the question", async () => {
  const { user, dialog } = await askedAbout(
    { entries: 3, clients: 0 },
    { restore: vi.fn().mockRejectedValue("That copy is damaged.") },
  );
  await press(user, "Go back to Friday");
  expect((await within(dialog).findByRole("alert")).textContent).toBe("That copy is damaged.");
});

async function showSecond(secondCopyAt: Native["secondCopyAt"]) {
  const native = await openForTest({ ...holding(ELEVEN), secondCopyAt });
  await native.store.write((tx) => saveSettings(tx, { secondFolder: "E:\\Backups" }));
  render(<BackupsScreen />);
}

test("the second place says how old its newest copy is, and how many days when that is long", async () => {
  await showSecond(async () => copy(0, 544).at);
  expect(await screen.findByText("The newest copy there is from today, 9:04 am.")).toBeTruthy();
  cleanup();
  await showSecond(async () => copy(5, 520).at);
  expect(await screen.findByText("The newest copy there is from Friday, 8:40 am, 5 days ago.")).toBeTruthy();
});

test("before a place is chosen, and after, it says that anyone who can open it can read the copies", async () => {
  await show();
  expect(screen.getByText(/The copies aren’t locked/).textContent).toContain("bank details");
  cleanup();
  await showSecond(async () => null);
  expect(await screen.findByText(/The copies aren’t locked/)).toBeTruthy();
});

test("a second place with no copy from this computer, or that doesn't answer, says so", async () => {
  await showSecond(async () => null);
  expect(await screen.findByText("No copy from this computer is there yet.")).toBeTruthy();
  cleanup();
  await showSecond(async () => Promise.reject(new Error("That folder didn't answer.")));
  expect(await screen.findByText("It couldn’t be looked at. That folder didn't answer.")).toBeTruthy();
});
