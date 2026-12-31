import { describe, expect, test } from "vitest";
import { eventsFrom, type HistoryRow } from "./history";

const DRAFT = { number: null, sent_at: null, voided_at: null, void_reason: "", note: "" };
const SENT = { ...DRAFT, number: "INV-0039", sent_at: "2026-12-02T17:00:00+00:00" };

const row = (over: Partial<HistoryRow>): HistoryRow => ({
  table: "invoices",
  action: "update",
  before: DRAFT,
  after: DRAFT,
  date: "2026-12-02",
  actorId: "jordan",
  by: "Jordan Pike",
  ...over,
});
const edit = (note: string, over: Partial<HistoryRow> = {}) => row({ after: { ...DRAFT, note }, ...over });
const payment = (cents: number) =>
  row({ table: "payments", action: "insert", before: null, after: { amount_cents: cents } });
const kinds = (rows: HistoryRow[]) => eventsFrom(rows).map((event) => event.kind);

describe("what happened to an invoice", () => {
  test("says when the draft was made and when it was sent, with its number", () => {
    const rows = [row({ action: "insert", before: null }), row({ after: SENT })];
    expect(eventsFrom(rows)).toEqual([
      { kind: "draft_made", date: "2026-12-02", by: "Jordan Pike" },
      { kind: "sent", number: "INV-0039", date: "2026-12-02", by: "Jordan Pike" },
    ]);
  });

  test("says what was paid and what was taken back", () => {
    expect(eventsFrom([payment(132000), payment(-5000)])).toMatchObject([
      { kind: "received", amountCents: 132000 },
      { kind: "taken_back", amountCents: 5000 },
    ]);
  });

  test("says why it was voided", () => {
    const voided = { ...SENT, voided_at: "2026-12-03T10:00:00+00:00", void_reason: "Wrong rate" };
    expect(eventsFrom([row({ before: SENT, after: voided })])).toMatchObject([
      { kind: "voided", reason: "Wrong rate" },
    ]);
  });

  test("counts one person's changes to a draft on one day once", () => {
    expect(kinds([edit("a"), edit("b")])).toEqual(["draft_changed"]);
  });

  test("keeps changes by another person, or on another day, apart", () => {
    const rows = [
      edit("a"),
      edit("b", { actorId: "sam", by: "Sam Whitlow" }),
      edit("c"),
      edit("d", { date: "2026-12-03" }),
    ];
    expect(eventsFrom(rows).map((event) => [event.by, event.date])).toEqual([
      ["Jordan Pike", "2026-12-02"],
      ["Sam Whitlow", "2026-12-02"],
      ["Jordan Pike", "2026-12-03"],
    ]);
  });

  test("leaves out everything else", () => {
    const rows = [
      row({}),
      row({ before: SENT, after: SENT }),
      row({ action: "delete", after: null }),
      row({ table: "payments", action: "update", before: { amount_cents: 100 }, after: { amount_cents: 100 } }),
    ];
    expect(eventsFrom(rows)).toEqual([]);
  });
});
