// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { ProjectSummary } from "@/server/projects";
import { start } from "../../_time/actions";
import { addFile } from "../../clients/_parts/actions";
import { Files } from "../../clients/_parts/files";
import {
  copyProject,
  deleteTask,
  finishTask,
  linkRepo,
  moveTask,
  saveRates,
  saveTask,
  setArchived,
  unlinkRepo,
} from "../actions";
import { ArchiveProject, ProjectButtons } from "./project-buttons";
import { Repositories } from "./repositories";
import { Tasks, type TaskLine } from "./tasks";
import { Who } from "./who";

vi.mock("next/navigation", async () => (await import("@test/address")).navigation());
vi.mock("../../_time/actions", () => ({ start: vi.fn(async () => ({ ok: true })) }));
vi.mock("../../clients/_parts/actions", () => ({
  addFile: vi.fn(async () => ({ ok: true })),
  deleteFile: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../actions", () => {
  const ok = () => vi.fn(async () => ({ ok: true, data: "p9" }));
  return {
    copyProject: ok(),
    deleteTask: ok(),
    finishTask: ok(),
    linkRepo: ok(),
    moveTask: ok(),
    saveProject: ok(),
    saveRates: ok(),
    saveTask: ok(),
    setArchived: ok(),
    unlinkRepo: ok(),
  };
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string) => fireEvent.click(button(name));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

const task = (name: string, more: Partial<TaskLine> = {}): TaskLine => ({
  id: name,
  name,
  estimateMinutes: 660,
  minutes: 705,
  cents: 130375,
  assignedTo: "sam",
  who: "Sam",
  doneOn: null,
  canFinish: true,
  ...more,
});
const showTasks = (tasks: TaskLine[], canManage = true) =>
  render(
    <Tasks
      projectId="p1"
      tasks={tasks}
      team={[{ userId: "jordan", name: "Jordan" }]}
      currency="USD"
      canManage={canManage}
      log="/time/log?client=c1&project=p1"
    />,
  );

describe("the tasks", () => {
  test("one past its estimate says how far, and its hours open the log", () => {
    showTasks([task("Accounts")]);
    expect(screen.getByRole("listitem").textContent).toContain("11:45 of 11:000:45 over$1,303.75");
    expect(screen.getByRole("link", { name: "11:45" }).getAttribute("href")).toBe(
      "/time/log?client=c1&project=p1&task=Accounts",
    );
  });

  test("a member finishes the ones they are on, and sees no money and no other hours", async () => {
    const mine = task("Accounts", { cents: null, minutes: 90 });
    showTasks([mine, task("Old phones", { cents: null, minutes: 0, canFinish: false })], false);
    const [own, other] = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect([own?.disabled, other?.disabled]).toEqual([false, true]);
    if (own) fireEvent.click(own);
    await vi.waitFor(() => expect(finishTask).toHaveBeenCalledWith({ id: "Accounts", done: true }));
    expect(document.body.textContent).toContain("You logged 1:30Planned at 11:00");
    expect(document.body.textContent).not.toContain("$");
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("a new one sends what was typed", async () => {
    showTasks([]);
    press("Add a task");
    type("Task", "Emails");
    type("How long it should take", "2:30");
    type("Who is on it", "jordan");
    press("Add task");
    await vi.waitFor(() =>
      expect(saveTask).toHaveBeenCalledWith({
        id: null,
        projectId: "p1",
        name: "Emails",
        estimate: "2:30",
        assignedTo: "jordan",
      }),
    );
  });

  test("deleting one asks again, and says its time stays", async () => {
    showTasks([task("Accounts")]);
    press("Accounts");
    press("Delete Accounts");
    expect(deleteTask).not.toHaveBeenCalled();
    expect(screen.getByText("Its 11:45 stays on the project, on no task.")).toBeTruthy();
    press("Delete for good");
    await vi.waitFor(() => expect(deleteTask).toHaveBeenCalledWith("Accounts"));
  });

  test("someone who left stays on their task until it is given to someone else", () => {
    showTasks([task("Accounts")]);
    press("Accounts");
    expect((screen.getByLabelText("Who is on it") as HTMLSelectElement).value).toBe("sam");
    expect(screen.getByText("Sam, who left")).toBeTruthy();
  });

  test("the order is changed one place at a time", async () => {
    showTasks([task("A"), task("B")]);
    press("Change order");
    expect(button("Move A up").disabled).toBe(true);
    expect(button("Move B down").disabled).toBe(true);
    press("Move B up");
    await vi.waitFor(() => expect(moveTask).toHaveBeenCalledWith({ id: "B", by: -1 }));
  });

  test("many finished ones fold away", () => {
    const done = ["A", "B", "C", "D"].map((name) => task(name, { doneOn: "2026-12-02" }));
    showTasks([...done, task("Accounts")]);
    expect(screen.queryByText("A")).toBeNull();
    press("Show 4 finished tasks");
    expect(screen.getAllByText("Finished Dec 2")).toHaveLength(4);
  });
});

const booking: ProjectSummary = {
  id: "p1",
  name: "Online booking",
  code: "HAR-2",
  startsOn: null,
  minutes: 0,
  budgetMinutes: null,
  budgetCents: null,
  budgetEvery: "once",
  fixedCents: null,
  unbilledCents: 0,
  rateCents: null,
  billable: true,
  repos: [],
  archived: false,
};
const CLIENTS = [
  { id: "c1", name: "Harbor" },
  { id: "c2", name: "Marsh" },
];
const showButtons = (project: Partial<ProjectSummary> = {}, canManage = true) =>
  render(<ProjectButtons project={{ ...booking, ...project }} clientId="c1" clients={CLIENTS} canManage={canManage} />);

describe("what can be done with a project", () => {
  test("a timer starts on it", async () => {
    showButtons({}, false);
    press("Start timer");
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("What you are doing"), { target: { value: "Emails" } });
    fireEvent.click(dialog.getByRole("button", { name: "Start timer" }));
    await vi.waitFor(() => expect(start).toHaveBeenCalledWith({ projectId: "p1", note: "Emails" }));
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });

  test("a copy can be for another client, and opens when it is made", async () => {
    showButtons();
    press("Copy project");
    type("Name", "Booking for Marsh");
    type("Client", "c2");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Copy project" }));
    await vi.waitFor(() => expect(useRouter().push).toHaveBeenCalledWith("/projects/p9"));
    expect(copyProject).toHaveBeenCalledWith({
      projectId: "p1",
      clientId: "c2",
      name: "Booking for Marsh",
      code: "",
    });
  });

  test("archiving can be undone, and says why when it is refused", async () => {
    vi.mocked(setArchived).mockResolvedValueOnce({ ok: false, error: "That project can't be changed." });
    render(<ArchiveProject id="p1" name="Online booking" />);
    press("Archive project");
    expect((await screen.findByRole("alert")).textContent).toBe("That project can't be changed.");
    expect(setArchived).toHaveBeenCalledWith({ id: "p1", archived: true });
    cleanup();
    showButtons({ archived: true });
    expect(screen.queryByRole("button", { name: "Start timer" })).toBeNull();
    press("Bring it back");
    await vi.waitFor(() => expect(setArchived).toHaveBeenCalledWith({ id: "p1", archived: false }));
  });
});

describe("the repositories", () => {
  const show = (repos: string[]) => render(<Repositories projectId="p1" repos={repos} canManage />);

  test("one is linked and unlinked", async () => {
    show(["pike/harbor-booking"]);
    press("Unlink pike/harbor-booking");
    await vi.waitFor(() =>
      expect(unlinkRepo).toHaveBeenCalledWith({ projectId: "p1", fullName: "pike/harbor-booking" }),
    );
    press("Add a repository");
    type("Repository", "pike/recalls");
    press("Link repository");
    await vi.waitFor(() => expect(linkRepo).toHaveBeenCalledWith({ projectId: "p1", fullName: "pike/recalls" }));
  });

  test("a refusal says why, and keeps what was typed", async () => {
    vi.mocked(linkRepo).mockResolvedValueOnce({ ok: false, error: "pike/web is already linked to Admin." });
    show([]);
    press("Add a repository");
    type("Repository", "pike/web");
    press("Link repository");
    expect((await screen.findByRole("alert")).textContent).toBe("pike/web is already linked to Admin.");
    expect((screen.getByLabelText("Repository") as HTMLInputElement).value).toBe("pike/web");
  });
});

test("everyone's rate is sent, with an empty one for whoever has none of their own", async () => {
  const rates = [
    { userId: "jordan", name: "Jordan", rateCents: null },
    { userId: "sam", name: "Sam", rateCents: 9500 },
  ];
  render(<Who projectId="p1" people={[]} rates={rates} usualCents={12000} currency="USD" log="/time/log?project=p1" />);
  press("Change rates");
  expect((screen.getByLabelText("Jordan") as HTMLInputElement).placeholder).toBe("120");
  type("Sam", "99.50");
  press("Save rates");
  await vi.waitFor(() =>
    expect(saveRates).toHaveBeenCalledWith({
      projectId: "p1",
      people: [
        { userId: "jordan", rate: "" },
        { userId: "sam", rate: "99.50" },
      ],
    }),
  );
});

test("a file that is too big is refused before it is sent", async () => {
  render(<Files files={[]} owner={{ clientId: "c1", projectId: "p1" }} />);
  const choose = (size: number) =>
    fireEvent.change(screen.getByLabelText("File to add"), {
      target: { files: [new File([new Uint8Array(size)], "scan.pdf")] },
    });
  choose(4_000_000);
  expect((await screen.findByRole("alert")).textContent).toMatch(/scan.pdf is over 3.9 MB/);
  expect(addFile).not.toHaveBeenCalled();
  choose(1000);
  await vi.waitFor(() => expect(addFile).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1" })));
});
