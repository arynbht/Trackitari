// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { DailyReport } from "@/server/daily-reports";
import { save, sort } from "./actions";
import { ReportForm } from "./report-form";
import { OpenBlockers } from "./report-rows";

vi.mock("./actions", () => {
  const done = () => vi.fn(async () => ({ ok: true, data: undefined }));
  return { save: done(), sort: done() };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const did = () => screen.getByLabelText("What you did") as HTMLTextAreaElement;
const LOGGED = "Harbor Dental, Online booking, 3:00: Reminder texts.";

test("the day's logged time fills the form when asked, and is never sent by itself", async () => {
  render(<ReportForm day="2026-12-09" mine={null} logged={LOGGED} />);
  expect(did().value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Start from your logged time" }));
  expect(did().value).toBe(LOGGED);
  expect(save).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Start from your logged time" })).toBeNull();

  fireEvent.change(screen.getByLabelText("What is in your way"), { target: { value: "No logo" } });
  fireEvent.click(screen.getByRole("button", { name: "Save report" }));
  expect(await screen.findByText("Saved.")).toBeTruthy();
  expect(save).toHaveBeenCalledWith({ day: "2026-12-09", did: LOGGED, next: "", blocked: "No logo" });
});

test("starting from logged time keeps what was already typed", () => {
  render(<ReportForm day="2026-12-09" mine={{ did: "Called Harbor", next: "", blocked: "" }} logged={LOGGED} />);
  fireEvent.click(screen.getByRole("button", { name: "Start from your logged time" }));
  expect(did().value).toBe(`Called Harbor\n${LOGGED}`);
  expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
});

test("a blocker says whose it is and from when, and can be marked as sorted", async () => {
  const report: DailyReport = {
    userId: "u2",
    name: "Sam Whitlow",
    day: "2026-12-08",
    did: "",
    next: "",
    blocked: "No logo",
    sorted: false,
  };
  render(<OpenBlockers blockers={[report]} />);
  expect(screen.getByText("Sam Whitlow, Dec 8")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Mark as sorted" }));
  await vi.waitFor(() => expect(sort).toHaveBeenCalledWith({ userId: "u2", day: "2026-12-08", sorted: true }));
});
