import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { testDatabase } from "@test/database";
import { projectAtWork, toldWhy } from "@test/project-work";
import { tasks, timeEntries } from "@/db/schema";
import { draftInvoice } from "./invoices";
import { deleteTask, finishTask, moveTask, saveTask, taskForm, tasksOf, type TaskInput } from "./tasks";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

async function setUp() {
  const at = await projectAtWork(d);
  const { projectId } = at.ws;
  const save = (name: string, more: Partial<TaskInput> = {}) =>
    at.run((tx) => saveTask(tx, at.owner, { id: null, projectId, name, estimate: 60, assignedTo: null, ...more }));
  const list = (who = at.owner) => at.as(who, (tx) => tasksOf(tx, who, projectId));
  return { ...at, save, list };
}

const read = (estimate: string) =>
  taskForm.safeParse({ id: null, projectId: crypto.randomUUID(), name: "Emails", estimate, assignedTo: "" });

test("an estimate is typed as hours, or as hours and minutes", () => {
  expect(["4", "2.5", "2:30", ""].map((text) => read(text).data?.estimate)).toEqual([240, 150, 150, null]);
  for (const wrong of ["soon", "0", "-2", "2:75"]) {
    expect(read(wrong).error?.issues[0]?.message).toBe("Enter the estimate as hours, such as 4, 2.5 or 2:30.");
  }
});

describe("the tasks of a project", () => {
  test("each says what was spent on it, what that costs and who is on it", async () => {
    const { save, list, log, member } = await setUp();
    const id = await save("Emails", { assignedTo: member.userId });
    await save("Old phones");
    await log(2, { taskId: id });
    await log(1, { taskId: id, billable: false });
    const [emails, phones] = await list();
    expect(emails).toMatchObject({ name: "Emails", minutes: 180, cents: 20000, assignedTo: member.userId });
    expect(emails?.who).toMatch(/^Person/);
    expect(phones).toMatchObject({ name: "Old phones", minutes: 0, cents: 0, who: "" });
  });

  test("moving one up or down leaves the rest in order, and stops at the ends", async () => {
    const { save, list, run, owner } = await setUp();
    const a = await save("A");
    await save("B");
    const c = await save("C");
    const names = async () => (await list()).map((task) => task.name).join("");
    await run((tx) => moveTask(tx, owner, c, -1));
    expect(await names()).toBe("ACB");
    await run((tx) => moveTask(tx, owner, a, -1));
    expect(await names()).toBe("ACB");
    await run((tx) => moveTask(tx, owner, a, 1));
    expect(await names()).toBe("CAB");
  });

  test("tasks that share a place can still be moved", async () => {
    const { list, run, owner, save } = await setUp();
    await save("A");
    await save("B");
    await run((tx) => tx.update(tasks).set({ position: 0 }));
    const [first, second] = await list();
    await run((tx) => moveTask(tx, owner, first?.id ?? "", 1));
    expect((await list()).map((task) => task.id)).toEqual([second?.id, first?.id]);
  });

  test("two with the same name are refused, whatever the case", async () => {
    const { save } = await setUp();
    const id = await save("Emails");
    expect(await toldWhy(save("emails"))).toBe("This project already has a task called Emails.");
    await save("EMAILS", { id });
  });

  test("deleting one keeps its time on the project", async () => {
    const { save, list, log, run, owner } = await setUp();
    const id = await save("Emails");
    await log(2, { taskId: id });
    await run((tx) => deleteTask(tx, owner, id));
    expect(await list()).toEqual([]);
    expect(await run((tx) => tx.select().from(timeEntries))).toMatchObject([{ minutes: 120, taskId: null }]);
  });

  test("one with time on an invoice stays", async () => {
    const { ws, save, list, log, run, owner } = await setUp();
    const id = await save("Emails");
    await log(2, { taskId: id });
    await run((tx) => draftInvoice(tx, owner, ws.clientId, new Date("2026-12-09T15:00:00Z")));
    expect(await toldWhy(run((tx) => deleteTask(tx, owner, id)))).toBe(
      "Some of this task's time is on an invoice, so it stays. Finish it instead.",
    );
    expect(await list()).toHaveLength(1);
  });
});

describe("a member", () => {
  test("finishes a task they are on, and no other", async () => {
    const { save, list, as, member } = await setUp();
    const mine = await save("Emails", { assignedTo: member.userId });
    const other = await save("Old phones");
    await as(member, (tx) => finishTask(tx, member, mine, true));
    expect((await list()).map((task) => task.doneAt !== null)).toEqual([true, false]);
    expect(await toldWhy(as(member, (tx) => finishTask(tx, member, other, true)))).toMatch(/Only whoever is on a task/);
    await as(member, (tx) => finishTask(tx, member, mine, false));
    expect((await list())[0]?.doneAt).toBeNull();
  });

  test("sees no money, and only their own time", async () => {
    const { save, list, log, member } = await setUp();
    const id = await save("Emails", { assignedTo: member.userId });
    await log(2, { taskId: id });
    await log(1, { taskId: id, userId: member.userId });
    expect(await list(member)).toMatchObject([{ minutes: 60, cents: null, canFinish: true }]);
  });

  test("can't add, move or delete one", async () => {
    const { ws, save, as, member } = await setUp();
    const id = await save("Emails");
    const input = { id: null, projectId: ws.projectId, name: "Mine", estimate: null, assignedTo: null };
    const no = "Only an owner or a manager can change what the tasks are.";
    expect(await toldWhy(as(member, (tx) => saveTask(tx, member, input)))).toBe(no);
    expect(await toldWhy(as(member, (tx) => moveTask(tx, member, id, 1)))).toBe(no);
    expect(await toldWhy(as(member, (tx) => deleteTask(tx, member, id)))).toBe(no);
  });
});

test("another workspace's task can't be changed", async () => {
  const mine = await setUp();
  const theirs = await setUp();
  const id = await theirs.save("Emails");
  await toldWhy(mine.run((tx) => finishTask(tx, mine.owner, id, true)));
  await toldWhy(mine.run((tx) => deleteTask(tx, mine.owner, id)));
  await toldWhy(mine.save("Mine now", { id }));
  expect(await theirs.list()).toMatchObject([{ name: "Emails", doneAt: null }]);
});
