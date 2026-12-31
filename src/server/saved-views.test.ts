import { afterAll, beforeAll, expect, test } from "vitest";
import { first, ownerOf, refusal, testDatabase } from "@test/database";
import type { Member } from "./member";
import { deleteView, saveView, viewsOf } from "./saved-views";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const samId = await d.join(ws.id, "member");
  const sam: Member = { ...owner, userId: samId, role: "member", canManage: false };
  return { owner, sam };
}
const save = (who: Member, name: string) =>
  d.as(who.userId, (tx) => saveView(tx, who, { name, query: "show=waiting" }));
const list = (who: Member) => d.as(who.userId, (tx) => viewsOf(tx, who));

test("each person has their own views, whatever the others call theirs", async () => {
  const { owner, sam } = await setUp();
  await save(owner, "To approve");
  await save(sam, "To approve");
  await save(sam, "Mine");
  expect((await list(owner)).map((view) => view.name)).toEqual(["To approve"]);
  expect((await list(sam)).map((view) => view.name)).toEqual(["Mine", "To approve"]);
});

test("two views can't have one name", async () => {
  const { owner } = await setUp();
  await save(owner, "To approve");
  expect(await refusal(save(owner, "To approve"))).toMatch(/already have a view called To approve/);
});

test("nobody can delete someone else's view, not even an owner", async () => {
  const { owner, sam } = await setUp();
  await save(sam, "Mine");
  const { id } = first(await list(sam));
  await d.as(owner.userId, (tx) => deleteView(tx, owner, id));
  expect(await list(sam)).toHaveLength(1);
  await d.as(sam.userId, (tx) => deleteView(tx, sam, id));
  expect(await list(sam)).toEqual([]);
});
