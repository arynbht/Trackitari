// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test } from "vitest";
import { projects, tasks } from "@/data/schema";
import { App } from "../../app";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

// happy-dom loads no fonts, and the captions of the day wait for them.
Object.defineProperty(document, "fonts", { value: { ready: Promise.resolve() } });

/** Opens a page of the sample, with the Dispatch board on a budget of its own. */
async function show(address: string, budgetMinutes: number, { finishTasks = false } = {}) {
  const native = await openForTest();
  const [project] = await native.store.write((tx) =>
    tx.update(projects).set({ budgetMinutes }).where(eq(projects.name, "Dispatch board")).returning(),
  );
  if (finishTasks) await native.store.write((tx) => tx.update(tasks).set({ doneAt: native.now() }));
  window.location.hash = address.replace("ID", project!.id);
  render(<App />);
  return (await screen.findByRole("heading", { level: 1 })).textContent;
}

// The sample has 17:10 on the Dispatch board.
test.each([
  [20, "Dispatch board has used 17:10 of its 20:00."],
  [16, "Dispatch board is 1:10 over its 16:00."],
])("with a budget of %d hours Today says so, with a way to the project", async (hours, says) => {
  await show("/today", hours * 60);
  const budgets = within(screen.getByRole("region", { name: "Budgets running out" }));
  expect(budgets.getByRole("listitem").textContent).toBe(says);
  expect(budgets.getByRole("link").getAttribute("href")).toMatch(/^#\/projects\//);
});

test("a budget with plenty left isn't mentioned", async () => {
  await show("/today", 60 * 60);
  expect(screen.queryByText("Budgets running out")).toBeNull();
});

test("the project's own page says how much is used, when its tasks give no other warning", async () => {
  expect(await show("/projects/ID", 20 * 60, { finishTasks: true })).toBe(
    "Dispatch board has 2:50 left.It has used 17:10 of its 20:00.",
  );
});
