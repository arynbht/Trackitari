// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import type { HistoryEvent } from "@/domain/history";
import { History } from "./history";

afterEach(cleanup);

test("says in plain words what happened, and who did it", () => {
  const by = "Jordan Pike";
  const events: HistoryEvent[] = [
    { kind: "draft_made", date: "2026-11-30", by },
    { kind: "draft_changed", date: "2026-11-30", by },
    { kind: "sent", number: "INV-0039", date: "2026-11-30", by },
    { kind: "received", amountCents: 132000, date: "2026-12-07", by },
    { kind: "taken_back", amountCents: 5000, date: "2026-12-08", by: "The app" },
    { kind: "voided", reason: "Billed twice", date: "2026-12-09", by },
  ];
  render(<History events={events} currency="USD" />);
  expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
    "Nov 30, Jordan Pike made the draft",
    "Nov 30, Jordan Pike changed the draft",
    "Nov 30, Jordan Pike sent it as INV-0039",
    "Dec 7, Jordan Pike recorded $1,320 received",
    "Dec 8, The app recorded $50 taken back",
    "Dec 9, Jordan Pike voided it: Billed twice",
  ]);
});
