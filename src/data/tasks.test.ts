import { expect, test } from "vitest";
import { atWork, ME, toldWhy } from "@test/at-work";
import { contactForm, contactsOf, deleteContact, saveContact } from "./contacts";
import { deleteNote, notesOf, writeNote } from "./notes";
import { tasks, timeEntries } from "./schema";
import { deleteTask, finishTask, moveTask, saveTask, taskForm, tasksOf, type TaskInput } from "./tasks";

const NOW = new Date("2026-12-09T15:00:00Z");

async function setUp() {
  const at = await atWork();
  const { run, projectId } = at;
  const save = (name: string, more: Partial<TaskInput> = {}) =>
    run((tx) => saveTask(tx, { id: null, projectId, name, estimate: 60, ...more }));
  const list = () => run((tx) => tasksOf(tx, projectId));
  const names = async () => (await list()).map((task) => task.name).join("");
  return { ...at, save, list, names };
}

test("an estimate is typed as hours, or as hours and minutes", () => {
  const read = (estimate: string) =>
    taskForm.safeParse({ id: null, projectId: crypto.randomUUID(), name: "Emails", estimate });
  expect(["4", "2.5", "2:30", ""].map((text) => read(text).data?.estimate)).toEqual([240, 150, 150, null]);
  for (const wrong of ["soon", "0", "-2", "2:75"]) {
    expect(read(wrong).error?.issues[0]?.message).toBe("Enter the estimate as hours, such as 4, 2.5 or 2:30.");
  }
});

test("each task says what was spent on it and what that costs", async () => {
  const { save, list, log } = await setUp();
  const id = await save("Emails");
  await save("Old phones");
  await log(2, { taskId: id });
  await log(1, { taskId: id, billable: false });
  expect(await list()).toMatchObject([
    { name: "Emails", minutes: 180, cents: 20000, estimateMinutes: 60 },
    { name: "Old phones", minutes: 0, cents: 0 },
  ]);
});

test("moving one up or down leaves the rest in order, and stops at the ends", async () => {
  const { save, names, run } = await setUp();
  const a = await save("A");
  await save("B");
  const c = await save("C");
  await run((tx) => moveTask(tx, c, -1));
  expect(await names()).toBe("ACB");
  await run((tx) => moveTask(tx, a, -1));
  expect(await names()).toBe("ACB");
  await run((tx) => moveTask(tx, a, 1));
  expect(await names()).toBe("CAB");
});

test("tasks that share a place can still be moved", async () => {
  const { save, list, run } = await setUp();
  await save("A");
  await save("B");
  await run((tx) => tx.update(tasks).set({ position: 0 }));
  const [first, second] = await list();
  await run((tx) => moveTask(tx, first?.id ?? "", 1));
  expect((await list()).map((task) => task.id)).toEqual([second?.id, first?.id]);
});

test("two with the same name are refused, whatever the case", async () => {
  const { save } = await setUp();
  const id = await save("Emails");
  expect(await toldWhy(save("emails"))).toBe("This project already has a task called Emails.");
  await save("EMAILS", { id });
});

test("one is finished and opened again, and one that is gone says so", async () => {
  const { save, list, run } = await setUp();
  const id = await save("Emails");
  await run((tx) => finishTask(tx, id, true, NOW));
  expect(await list()).toMatchObject([{ doneAt: NOW }]);
  await run((tx) => finishTask(tx, id, false, NOW));
  expect(await list()).toMatchObject([{ doneAt: null }]);
  const gone = run((tx) => finishTask(tx, crypto.randomUUID(), true, NOW));
  expect(await toldWhy(gone)).toBe("That task isn't there any more.");
});

test("deleting one keeps its time on the project", async () => {
  const { save, list, log, run } = await setUp();
  const id = await save("Emails");
  await log(2, { taskId: id });
  await run((tx) => deleteTask(tx, id));
  expect(await list()).toEqual([]);
  expect(await run((tx) => tx.select().from(timeEntries))).toMatchObject([{ minutes: 120, taskId: null }]);
});

const PRIYA = { id: null, name: "Priya Nair", role: "Office manager", email: "priya@harbor.example", phone: "" };

test("someone at a client is added, changed and deleted", async () => {
  const { clientId, run } = await setUp();
  const list = () => run((tx) => contactsOf(tx, clientId));
  await run((tx) => saveContact(tx, { ...PRIYA, clientId }));
  const id = (await list())[0]?.id ?? "";
  await run((tx) => saveContact(tx, { ...PRIYA, id, clientId, phone: "(207) 555-0142" }));
  expect(await list()).toMatchObject([{ name: "Priya Nair", phone: "(207) 555-0142" }]);
  await run((tx) => deleteContact(tx, id));
  expect(await list()).toEqual([]);
  expect(await toldWhy(run((tx) => deleteContact(tx, id)))).toMatch(/isn't there any more/);
});

test("half an email address is refused, and none at all is fine", () => {
  const read = (email: string) => contactForm.safeParse({ ...PRIYA, clientId: crypto.randomUUID(), email });
  expect(read("priya@").error?.issues[0]?.message).toBe("That email address isn't complete.");
  expect(read("").success).toBe(true);
});

test("a client's notes and a project's are kept apart, and one can be deleted", async () => {
  const { clientId, projectId, run } = await setUp();
  await run((tx) => writeNote(tx, { clientId, body: "Call after 4" }, NOW));
  await run((tx) => writeNote(tx, { clientId, projectId, body: "Owen wants cleanings apart" }, NOW));
  const read = (of: { clientId: string; projectId?: string }) => run((tx) => notesOf(tx, ME, of));
  expect(await read({ clientId })).toMatchObject([{ body: "Call after 4", day: "2026-12-09" }]);
  const [note, ...rest] = await read({ clientId, projectId });
  expect([note?.body, rest.length]).toEqual(["Owen wants cleanings apart", 0]);
  await run((tx) => deleteNote(tx, note?.id ?? ""));
  expect(await read({ clientId, projectId })).toEqual([]);
});
