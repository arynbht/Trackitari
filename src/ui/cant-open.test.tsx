// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Backup } from "@/native/native";
import { CantOpen } from "./cant-open";

afterEach(cleanup);

const NOW = new Date(2026, 11, 9, 15);
const copy = (day: number, entries: number | null): Backup => ({
  name: `day-${day}.db`,
  at: new Date(2026, 11, day, 9, 4).getTime(),
  bytes: 1000,
  entries,
  clients: entries === null ? null : 2,
  why: "day",
});
const REASON = "The file your data is in is damaged.";

test("data that can't be opened says why, and a copy can take its place", async () => {
  const goBack = vi.fn(async () => undefined);
  const copies = vi.fn(async () => [copy(9, 412), copy(8, null)]);
  render(<CantOpen reason={REASON} rescue={{ copies, goBack }} now={NOW} />);
  expect(screen.getByRole("alert").textContent).toContain(REASON);
  await userEvent.click(await screen.findByRole("button", { name: "Go back to Today, 9:04 am" }));
  expect(goBack).toHaveBeenCalledWith("day-9.db");
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

test("a copy that can't take its place says so and leaves the others to try", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const goBack = vi.fn(async () => Promise.reject(new Error("That copy is damaged, so nothing was changed.")));
  const copies = async () => [copy(9, 412), copy(8, 400)];
  render(<CantOpen reason={REASON} rescue={{ copies, goBack }} now={NOW} />);
  await userEvent.click(await screen.findByRole("button", { name: "Go back to Today, 9:04 am" }));
  expect(await screen.findByText("That copy is damaged, so nothing was changed.")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Go back to Yesterday, 9:04 am" }).disabled).toBe(false);
});
