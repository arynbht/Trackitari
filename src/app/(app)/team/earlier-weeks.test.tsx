// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { PersonWeek } from "@/server/team-weeks";
import { approve, reopen } from "./actions";
import { EarlierWeeks } from "./earlier-weeks";

vi.mock("./actions", () => {
  const done = () => vi.fn(async () => ({ ok: true, data: undefined }));
  return { approve: done(), reopen: done() };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const waiting: PersonWeek = {
  userId: "u2",
  name: "Sam Whitlow",
  monday: "2026-11-30",
  minutes: 255,
  waitingMinutes: 195,
  canReopen: true,
  standing: "Waiting for approval",
};
const done = { ...waiting, monday: "2026-11-23", waitingMinutes: 0, canReopen: false, standing: "Approved" };

const rows = () => screen.getAllByRole("listitem").map((row) => within(row));

test("an owner approves or reopens a week right where it is listed", async () => {
  render(<EarlierWeeks weeks={[waiting, done]} canManage />);
  fireEvent.click(rows()[0]!.getByRole("button", { name: "Approve 3:15" }));
  await vi.waitFor(() => expect(approve).toHaveBeenCalledWith({ userId: "u2", monday: "2026-11-30" }));
  const again = rows()[0]!.getByRole<HTMLButtonElement>("button", { name: "Reopen week" });
  await vi.waitFor(() => expect(again.disabled).toBe(false));
  fireEvent.click(again);
  await vi.waitFor(() => expect(reopen).toHaveBeenCalledWith({ userId: "u2", monday: "2026-11-30" }));
  expect(rows()[1]!.queryByRole("button")).toBeNull();
  expect(rows()[1]!.getByText("Approved")).toBeTruthy();
});

test("each week leads to its own page", () => {
  render(<EarlierWeeks weeks={[waiting, done]} canManage />);
  expect(screen.getByRole("link", { name: "Nov 30 to Dec 6" }).getAttribute("href")).toBe("/team?week=2026-11-30");
});

test("a member reads where their hours stand, with nothing to press", () => {
  render(<EarlierWeeks weeks={[{ ...waiting, canReopen: false }]} canManage={false} />);
  expect(screen.getByText("Waiting for approval")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
