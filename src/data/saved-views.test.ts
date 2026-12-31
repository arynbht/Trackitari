import { beforeEach, expect, test } from "vitest";
import type { Store } from "./db";
import { memoryStore } from "./memory";
import { deleteView, saveView, viewsOf } from "./saved-views";

let store: Store;
beforeEach(async () => {
  ({ store } = await memoryStore());
});
const save = (name: string) => store.write((tx) => saveView(tx, { name, query: "show=typed" }));
const names = async () => (await store.read(viewsOf)).map((view) => view.name);

test("views are kept by name", async () => {
  await save("Typed");
  await save("Mine");
  expect(await names()).toEqual(["Mine", "Typed"]);
});

test("two views can't have one name", async () => {
  await save("Typed");
  await expect(save("Typed")).rejects.toThrow(/already have a view called Typed/);
});

test("a view can be deleted", async () => {
  await save("Typed");
  const [view] = await store.read(viewsOf);
  await store.write((tx) => deleteView(tx, view?.id ?? ""));
  expect(await names()).toEqual([]);
});
