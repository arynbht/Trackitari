import { afterAll, beforeAll, expect, test } from "vitest";
import { ownerOf, refusal, testDatabase } from "@test/database";
import { deleteFile, filesOf, keepFile, MOST_BYTES, openFile, tidyName } from "./files";

let d: Awaited<ReturnType<typeof testDatabase>>;
let ws: Awaited<ReturnType<typeof d.workspace>>;
let helper: string;

beforeAll(async () => {
  d = await testDatabase();
  ws = await d.workspace();
  helper = await d.join(ws.id, "member");
});
afterAll(() => d.close());

const by = (userId: string) => ({ ...ownerOf(ws), userId });
const paper = (text = "Agreed: 40 hours") => new File([text], "Agreement.txt", { type: "text/plain" });
const keep = (userId: string, owner: Parameters<typeof keepFile>[3], file = paper()) =>
  d.as(userId, (tx) => keepFile(tx, by(userId), file, owner));
const open = (userId: string, id: string) => d.as(userId, (tx) => openFile(tx, by(userId), id));

test("a file comes back exactly as it went in", async () => {
  const id = await keep(ws.owner, { clientId: ws.clientId }, new File([new Uint8Array([0, 255, 10, 13])], "Logo.bin"));
  expect([...((await open(ws.owner, id))?.content ?? [])]).toEqual([0, 255, 10, 13]);
  expect(await d.as(ws.owner, (tx) => filesOf(tx, by(ws.owner), { clientId: ws.clientId }))).toMatchObject([
    { name: "Logo.bin", sizeBytes: 4 },
  ]);
});

test("a member opens a project's files, and not the ones about the client", async () => {
  const about = await keep(ws.owner, { clientId: ws.clientId });
  const work = await keep(ws.owner, { clientId: ws.clientId, projectId: ws.projectId });
  expect(await open(helper, about)).toBeNull();
  expect(await open(helper, work)).toMatchObject({ name: "Agreement.txt" });
  expect(await refusal(keep(helper, { clientId: ws.clientId }))).toMatch(/row-level security/);
  expect(await refusal(d.as(helper, (tx) => deleteFile(tx, by(helper), work)))).toMatch(/can't be deleted/);
});

test("a receipt is for the person who added it and whoever runs the workspace", async () => {
  const id = await keep(helper, null);
  const other = await d.join(ws.id, "member");
  expect(await open(other, id)).toBeNull();
  expect(await open(ws.owner, id)).not.toBeNull();
});

test("nobody opens another workspace's file", async () => {
  const id = await keep(ws.owner, { clientId: ws.clientId });
  const stranger = await d.workspace();
  expect(await d.as(stranger.owner, (tx) => openFile(tx, by(stranger.owner), id))).toBeNull();
});

test("an empty or a huge file is refused in words", async () => {
  expect(await refusal(keep(ws.owner, null, paper("")))).toMatch(/empty/);
  expect(await refusal(keep(ws.owner, null, paper("x".repeat(MOST_BYTES + 1))))).toMatch(/over 4 MB/);
});

test("a name can't carry a folder or a line break, and keeps its ending", () => {
  expect(tidyName("C:\\work\\a\r\nb.pdf")).toBe("ab.pdf");
  expect(tidyName("../../etc/passwd")).toBe("passwd");
  expect(tidyName(`${"a".repeat(300)}.pdf`)).toMatch(/^a{196}\.pdf$/);
  expect(tidyName("\n")).toBe("File");
});
