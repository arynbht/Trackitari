import { afterAll, beforeAll, expect, test } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import * as t from "@/db/schema";
import { find } from "./find";

let d: Awaited<ReturnType<typeof testDatabase>>;
let ws: Awaited<ReturnType<typeof d.workspace>>;

beforeAll(async () => {
  d = await testDatabase();
  ws = await d.workspace("Pike");
  await d.as(ws.owner, async (tx) => {
    await tx.insert(t.tasks).values({ workspaceId: ws.id, projectId: ws.projectId, name: "Driver calls at 100%" });
    await tx
      .insert(t.contacts)
      .values({ workspaceId: ws.id, clientId: ws.clientId, name: "Priya Nair", email: "priya@example.com" });
  });
});
afterAll(() => d.close());

const titles = (by: string, text: string, over = {}) =>
  d.as(by, async (tx) => (await find(tx, { ...ownerOf(ws), userId: by, ...over }, text)).map((row) => row.title));

test("a word finds the client, the project and the person", async () => {
  expect(await titles(ws.owner, "pike")).toEqual(["Pike client", "Project"]);
  expect(await titles(ws.owner, "PRIYA")).toEqual(["Priya Nair"]);
});

test("a percent sign is a percent sign, not a match for everything", async () => {
  expect(await titles(ws.owner, "0%")).toEqual(["Driver calls at 100%"]);
  expect(await titles(ws.owner, "%%")).toEqual([]);
});

test("a member doesn't find who to call at a client, even if the page asks", async () => {
  const helper = await d.join(ws.id, "member");
  expect(await titles(helper, "priya")).toEqual([]);
});

test("nothing from another workspace is found", async () => {
  const other = await d.workspace("Someone else");
  expect(await titles(other.owner, "pike", { workspaceId: other.id })).toEqual([]);
});
