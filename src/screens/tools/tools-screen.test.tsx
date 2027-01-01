// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test, vi } from "vitest";
import { activity, business, calendars, clients, folders, projects } from "@/data/schema";
import type { Native } from "@/native/native";
import { fillDay } from "@/work/fill-day";
import { ToolsScreen } from "./tools-screen";

afterEach(cleanup);

const at = (name: string) => `C:\\Users\\pike\\Projects\\${name}`;
const found = vi.fn(async (path: string) => ({ path, name: path.split("\\").at(-1)!, git: true, lastCommitAt: null }));

async function show(own: Partial<Native> = {}, before: (native: Native) => Promise<unknown> = async () => undefined) {
  const native = await openForTest({ lookAtFolder: found, ...own });
  await before(native);
  render(<ToolsScreen />);
  await waitFor(() => expect(rows().length || screen.queryByText("No project folders yet.")).toBeTruthy());
  return { native, user: userEvent.setup() };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const part = () => screen.getByRole("region", { name: "Project folders" });
const rows = () => within(part()).queryAllByRole("listitem");
const row = (name: string) => rows().find((item) => item.querySelector("b")?.textContent === name)!;
const list = (name: string) => screen.getByRole<HTMLSelectElement>("combobox", { name: `Client for ${name}` });
const options = (name: string) => [...list(name).options].map((option) => option.textContent);
const chosen = (name: string) => list(name).selectedOptions[0]?.textContent;
const addButton = () => screen.getByRole("button", { name: "Add folders" });

/** Without the sample's calendar, reading the tools needs nothing a test hasn't got. */
const noCalendar = (native: Native) => native.store.write((tx) => tx.delete(calendars));

const folderNamed = (native: Native, name: string) =>
  native.store.read(async (tx) => (await tx.select().from(folders).where(eq(folders.name, name)))[0]);

const nothingOn = (native: Native) =>
  native.store.write(async (tx) => {
    await tx.delete(folders);
    await tx.delete(calendars);
    await tx.update(business).set({ claudeCode: false });
  });

test("the headline says how many tools fill in the day, and how many folders have no client", async () => {
  await show();
  await screen.findByText("Three tools fill in your day.");
  expect(headline()).toBe("Three tools fill in your day.One folder has no client yet.");
});

test("with one tool and every folder spoken for, the headline has no warning", async () => {
  await show({}, async (native) => {
    await noCalendar(native);
    await native.store.write(async (tx) => {
      await tx.update(business).set({ claudeCode: false });
      await tx.update(folders).set({ notForAClient: true }).where(eq(folders.name, "menu-board"));
    });
  });
  await screen.findByText("One tool fills in your day.");
  expect(headline()).toBe("One tool fills in your day.");
});

test("with no tool on, the headline says so and what to do first", async () => {
  await show({}, nothingOn);
  await screen.findByText("No project folders yet.");
  expect(headline()).toBe("Nothing fills in your day yet.Start by adding a project folder.");
  expect(addButton()).toBeTruthy();
});

test("a folder's row says its name, last commit, path and how many commits wait for a client", async () => {
  await show();
  expect(row("menu-board").textContent).toContain("menu-board");
  expect(row("menu-board").textContent).toContain("Last commit Sunday at 5:30");
  expect(row("menu-board").textContent).toContain("3 commits are waiting for a client");
  expect(row("menu-board").textContent).toContain(at("menu-board"));
  expect(row("harbor-booking").textContent).toContain("No commits of yours seen yet");
  expect(row("harbor-booking").textContent).not.toContain("waiting");
});

test("a folder that couldn't be read says what went wrong", async () => {
  await show({}, (native) =>
    native.store.write((tx) =>
      tx.update(folders).set({ problem: "That folder isn't there." }).where(eq(folders.name, "northline-app")),
    ),
  );
  expect(row("northline-app").textContent).toContain("That folder isn't there.");
});

test("the list offers every client, their projects when they have more than one, and two ways out", async () => {
  await show({}, (native) =>
    native.store.write(async (tx) => {
      const [harbor] = await tx.select().from(clients).where(eq(clients.name, "Harbor Dental"));
      await tx.insert(projects).values({ clientId: harbor!.id, name: "Newsletter" });
    }),
  );
  expect(options("menu-board")).toEqual([
    "Choose a client",
    "Calloway Architects",
    "Fernwood School",
    "Harbor Dental, Newsletter",
    "Harbor Dental, Online booking",
    "Marsh Bakery",
    "Northline Freight",
    "Our own work",
    "Not for a client",
    "Stop reading this folder",
  ]);
  expect(chosen("menu-board")).toBe("Choose a client");
  expect(chosen("harbor-booking")).toBe("Harbor Dental, Online booking");
  expect(chosen("northline-app")).toBe("Northline Freight");
});

test("a folder whose project is finished still says whose it is", async () => {
  await show({}, (native) =>
    native.store.write((tx) => tx.update(projects).set({ archivedAt: new Date() }).where(eq(projects.code, "HAR-2"))),
  );
  expect(chosen("harbor-booking")).toBe("Harbor Dental, a finished project");
});

test("choosing a client gives them the folder and the commits that were waiting", async () => {
  const { native, user } = await show();
  await user.selectOptions(list("menu-board"), "Marsh Bakery");
  await waitFor(() => expect(chosen("menu-board")).toBe("Marsh Bakery"));
  expect(row("menu-board").textContent).not.toContain("waiting");
  const folder = await folderNamed(native, "menu-board");
  const seen = await native.store.read((tx) => tx.select().from(activity).where(eq(activity.folderId, folder!.id)));
  expect(seen.map(({ projectId }) => projectId)).toEqual([folder!.projectId, folder!.projectId, folder!.projectId]);
});

test("a folder can be set as not for a client", async () => {
  const { native, user } = await show();
  await user.selectOptions(list("menu-board"), "Not for a client");
  await waitFor(() => expect(headline()).toBe("Three tools fill in your day."));
  expect(await folderNamed(native, "menu-board")).toMatchObject({ notForAClient: true, projectId: null });
});

test("a folder can be stopped from being read", async () => {
  const { native, user } = await show();
  await user.selectOptions(list("menu-board"), "Stop reading this folder");
  await waitFor(() => expect(rows()).toHaveLength(2));
  expect(await folderNamed(native, "menu-board")).toBeUndefined();
});

test("adding folders asks for many at once, adds each one once and reads them at once", async () => {
  const chooseFolders = vi.fn(async () => [at("menu-board"), at("orders-form")]);
  const commits = vi.fn(async (path: string) =>
    path === at("orders-form") ? [{ hash: "a1", at: Date.parse("2026-12-09T15:00:00Z"), title: "Order form" }] : [],
  );
  const { user } = await show({ chooseFolders, commits }, noCalendar);
  await user.click(addButton());
  await waitFor(() => expect(row("orders-form")?.textContent).toContain("1 commit is waiting for a client"));
  expect(row("orders-form").textContent).toContain("Last commit today at 10:00");
  expect(chooseFolders).toHaveBeenCalledWith("Choose your project folders", true);
  expect(rows()).toHaveLength(4);
});

test("a folder added while the tools are being read is still read at once", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const commits = vi.fn(async (_path: string) => held.then(() => []));
  const { native, user } = await show({ chooseFolders: async () => [at("orders-form")], commits }, noCalendar);
  const earlier = fillDay(native, async () => []);
  await waitFor(() => expect(commits).toHaveBeenCalled());
  await user.click(addButton());
  await waitFor(() => expect(row("orders-form")).toBeTruthy());
  release();
  await earlier;
  await waitFor(() => expect(commits).toHaveBeenCalledWith(at("orders-form"), expect.any(Date)));
});

test("a folder that can't be looked at says why and adds nothing", async () => {
  const { user } = await show({
    chooseFolders: async () => [at("orders-form")],
    lookAtFolder: vi.fn().mockRejectedValue("That folder couldn't be opened."),
  });
  await user.click(addButton());
  expect((await screen.findByRole("alert")).textContent).toBe("That folder couldn't be opened.");
  expect(rows()).toHaveLength(3);
});

test("without git the folders part says so, with a link to get it", async () => {
  const openLink = vi.fn(async () => undefined);
  const { user } = await show({ tools: async () => ({ git: false, claudeCode: true }), openLink });
  const link = await within(part()).findByRole("link", { name: "git-scm.com" });
  expect(part().textContent).toContain("Git isn't on this computer");
  await user.click(link);
  expect(openLink).toHaveBeenCalledWith("https://git-scm.com");
});

test("with git there, nothing is said about it", async () => {
  await show();
  expect(part().textContent).not.toContain("git-scm.com");
});
