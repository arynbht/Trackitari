import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { first, ownerOf, refusal, testDatabase } from "@test/database";
import type * as client from "@/db/client";
import * as t from "@/db/schema";
import { suggestDay } from "./activity";
import { countNote, keepNote, noteFrom, titlesBehind, writesNotes } from "./work-note";

let d: Awaited<ReturnType<typeof testDatabase>>;
vi.mock("@/db/client", async (original) => ({
  ...(await original<typeof client>()),
  asService: (work: Parameters<typeof d.asServer>[0]) => d.asServer(work),
}));

beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
afterEach(() => vi.unstubAllEnvs());

const DAY = "2026-12-09";
const now = new Date(`${DAY}T18:00:00Z`);

async function morning() {
  const ws = await d.workspace();
  const me = ownerOf(ws);
  await d.as(ws.owner, async (tx) => {
    await tx.update(t.workspaces).set({ claudeNotes: true }).where(eq(t.workspaces.id, ws.id));
    await tx.insert(t.activityEvents).values(
      ["fix slot race", "add test"].map((title, i) => ({
        workspaceId: ws.id,
        userId: ws.owner,
        projectId: ws.projectId,
        source: "github" as const,
        externalId: `${ws.id}${i}`,
        happenedAt: new Date(`${DAY}T1${i}:00:00Z`),
        title,
      })),
    );
    await suggestDay(tx, me, DAY, now);
  });
  const draft = () => d.as(ws.owner, async (tx) => first(await tx.select().from(t.suggestions)));
  return { ws, me, draft, id: (await draft()).id };
}

const withKey = () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "key-for-tests");
  vi.stubEnv("CLAUDE_MODEL", "a-model");
};
const answers = (stop_reason: string, text: string) =>
  vi.fn<typeof fetch>(async () =>
    Response.json({ stop_reason, content: [{ type: "thinking" }, { type: "text", text }] }),
  );

test("only the commit titles are sent, and one line comes back", async () => {
  withKey();
  const send = answers("end_turn", "Two people can no longer book\nthe same slot.");
  expect(await noteFrom(["fix slot race", "add test"], send)).toBe("Two people can no longer book the same slot");
  const sent = JSON.parse(String(send.mock.calls[0]?.[1]?.body));
  expect(sent.messages).toEqual([{ role: "user", content: '["fix slot race","add test"]' }]);
});

test("a refusal, a cut-off answer or no answer leaves the note alone and says so", async () => {
  withKey();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const send of [
    answers("refusal", ""),
    answers("max_tokens", "Two people can no"),
    vi.fn<typeof fetch>(async () => new Response("", { status: 529 })),
    vi.fn<typeof fetch>(async () => Promise.reject(new Error("offline"))),
  ]) {
    expect(await refusal(noteFrom(["fix"], send))).toMatch(/couldn't write the note/);
  }
  expect(JSON.stringify(log.mock.calls)).not.toContain("key-for-tests");
  log.mockRestore();
});

test("nothing is read for a workspace that hasn't turned it on, or without a key", async () => {
  const { ws, me, id } = await morning();
  expect(await d.as(ws.owner, (tx) => writesNotes(tx, me))).toBe(false);
  withKey();
  expect(await d.as(ws.owner, (tx) => titlesBehind(tx, me, id))).toEqual(["fix slot race", "add test"]);
  await d.as(ws.owner, (tx) => tx.update(t.workspaces).set({ claudeNotes: false }).where(eq(t.workspaces.id, ws.id)));
  expect(await refusal(d.as(ws.owner, (tx) => titlesBehind(tx, me, id)))).toMatch(/are off/);
});

test("reading the same commits again keeps the note that was written", async () => {
  const { ws, me, id, draft } = await morning();
  await d.as(ws.owner, (tx) => keepNote(tx, me, id, "Stopped double bookings"));
  await d.as(ws.owner, (tx) => suggestDay(tx, me, DAY, now));
  expect(await draft()).toMatchObject({ id, note: "Stopped double bookings" });
});

test("nobody writes on someone else's suggestion", async () => {
  withKey();
  const { ws, id } = await morning();
  const other = await d.join(ws.id, "manager");
  const them = { ...ownerOf(ws), userId: other };
  expect(await refusal(d.as(other, (tx) => titlesBehind(tx, them, id)))).toMatch(/no commits/);
  expect(await refusal(d.as(other, (tx) => keepNote(tx, them, id, "Hello")))).toMatch(/isn't there/);
});

test("a workspace gets fifty notes a day, and another isn't held back by it", async () => {
  const one = ownerOf(await d.workspace());
  for (let i = 0; i < 50; i++) await countNote(one);
  expect(await refusal(countNote(one))).toMatch(/50 notes today/);
  await countNote(ownerOf(await d.workspace()));
});
