import { afterAll, beforeAll, expect, test } from "vitest";
import { testDatabase } from "@test/database";
import { projectAtWork, toldWhy } from "@test/project-work";
import { contactForm, contactsOf, deleteContact, saveContact } from "./contacts";
import { deleteNote, notesOf, writeNote } from "./notes";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const PRIYA = { id: null, name: "Priya Nair", role: "Office manager", email: "priya@harbor.example", phone: "" };

test("someone at a client is added, changed and deleted", async () => {
  const { ws, owner, run } = await projectAtWork(d);
  const { clientId } = ws;
  const list = () => run((tx) => contactsOf(tx, owner, clientId));
  await run((tx) => saveContact(tx, owner, { ...PRIYA, clientId }));
  const [priya] = await list();
  expect(priya).toMatchObject({ name: "Priya Nair", email: "priya@harbor.example" });
  const id = priya?.id ?? "";
  await run((tx) => saveContact(tx, owner, { ...PRIYA, id, clientId, phone: "(207) 555-0142" }));
  expect(await list()).toMatchObject([{ phone: "(207) 555-0142" }]);
  await run((tx) => deleteContact(tx, owner, id));
  expect(await list()).toEqual([]);
  expect(await toldWhy(run((tx) => deleteContact(tx, owner, id)))).toMatch(/isn't there any more/);
});

test("half an email address is refused, and none at all is fine", () => {
  const clientId = crypto.randomUUID();
  expect(contactForm.safeParse({ ...PRIYA, clientId, email: "priya@" }).error?.issues[0]?.message).toBe(
    "That email address isn't complete.",
  );
  expect(contactForm.safeParse({ ...PRIYA, clientId, email: "" }).success).toBe(true);
});

test("a member sees nobody at the client, and can't add anyone", async () => {
  const { ws, owner, member, as, run } = await projectAtWork(d);
  const { clientId } = ws;
  await run((tx) => saveContact(tx, owner, { ...PRIYA, clientId }));
  expect(await as(member, (tx) => contactsOf(tx, member, clientId))).toEqual([]);
  expect(await toldWhy(as(member, (tx) => saveContact(tx, member, { ...PRIYA, clientId })))).toMatch(/Only an owner/);
});

test("a client's notes and a project's are kept apart", async () => {
  const { ws, owner, run } = await projectAtWork(d);
  const { clientId, projectId } = ws;
  await run((tx) => writeNote(tx, owner, { clientId, body: "Call after 4" }));
  await run((tx) => writeNote(tx, owner, { clientId, projectId, body: "Owen wants cleanings apart" }));
  const bodies = async (of: { clientId: string; projectId?: string }) =>
    (await run((tx) => notesOf(tx, owner, of))).map((note) => note.body);
  expect(await bodies({ clientId })).toEqual(["Call after 4"]);
  expect(await bodies({ clientId, projectId })).toEqual(["Owen wants cleanings apart"]);
});

test("a member writes on a project, deletes only their own, and is kept out of the client's notes", async () => {
  const { ws, owner, member, as, run } = await projectAtWork(d);
  const { clientId, projectId } = ws;
  await run((tx) => writeNote(tx, owner, { clientId, body: "They pay late" }));
  await run((tx) => writeNote(tx, owner, { clientId, projectId, body: "From the owner" }));
  await as(member, (tx) => writeNote(tx, member, { clientId, projectId, body: "From Sam" }));
  expect(await as(member, (tx) => notesOf(tx, member, { clientId }))).toEqual([]);
  expect(await toldWhy(as(member, (tx) => writeNote(tx, member, { clientId, body: "Mine" })))).toBeTruthy();
  const seen = await as(member, (tx) => notesOf(tx, member, { clientId, projectId }));
  expect(seen.map((note) => [note.body, note.canDelete])).toEqual([
    ["From Sam", true],
    ["From the owner", false],
  ]);
  const [mine, theirs] = seen.map((note) => note.id);
  expect(await toldWhy(as(member, (tx) => deleteNote(tx, member, theirs ?? "")))).toMatch(/can't be deleted/);
  await as(member, (tx) => deleteNote(tx, member, mine ?? ""));
  expect(await run((tx) => notesOf(tx, owner, { clientId, projectId }))).toHaveLength(1);
});
