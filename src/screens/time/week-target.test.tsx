// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { afterEach, expect, test } from "vitest";
import { saveSettings } from "@/data/settings";
import { WeekScreen } from "./week-screen";

afterEach(cleanup);

test("the week says how far it is, and a day off takes its share away", async () => {
  await openForTest();
  render(<WeekScreen params={new URLSearchParams()} />);
  expect(await screen.findByText(/of your 30:00\. That leaves .* for today and 2 more days\./)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Days off" }));
  const dialog = within(screen.getByRole("dialog", { name: "Days off this week" }));
  expect(dialog.getAllByRole("checkbox")).toHaveLength(5);
  await userEvent.click(dialog.getByLabelText("Friday, December 11"));
  await userEvent.click(dialog.getByRole("button", { name: "Save days off" }));
  expect(await screen.findByText(/of your 24:00, with Friday off\. .* for today and 1 more day\./)).toBeTruthy();
});

test("nobody hears about a target they didn't set", async () => {
  const { store } = await openForTest();
  await store.write((tx) => saveSettings(tx, { targetMinutes: null }));
  render(<WeekScreen params={new URLSearchParams()} />);
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByText(/of your/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Days off" })).toBeNull();
});
