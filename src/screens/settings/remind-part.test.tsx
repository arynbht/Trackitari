// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { afterEach, expect, test } from "vitest";
import { loadSettings } from "@/data/settings";
import { SettingsScreen } from "./settings-screen";

afterEach(cleanup);

test("each reminder can be turned off", async () => {
  const { store } = await openForTest();
  render(<SettingsScreen />);
  const part = within(await screen.findByRole("region", { name: "Reminders" }));
  await userEvent.click(part.getByLabelText("Invoices that are nearly due or late"));
  await userEvent.click(part.getByRole("button", { name: "Save reminders" }));
  expect(await part.findByText("Saved")).toBeTruthy();
  expect(await store.read(loadSettings)).toMatchObject({
    ...{ remindInvoices: false, remindMonthEnd: true, remindNoTime: true, workDays: "12345" },
  });
});

test("a week has its days, and a target in hours, in money, or none", async () => {
  const { store } = await openForTest({ empty: true });
  render(<SettingsScreen />);
  const part = within(await screen.findByRole("region", { name: "Your week" }));
  const save = () => userEvent.click(part.getByRole("button", { name: "Save your week" }));
  await userEvent.click(part.getByLabelText("Friday"));
  await userEvent.click(part.getByLabelText("Sunday"));
  await save();
  expect(await part.findByText("Saved")).toBeTruthy();
  const none = { targetMinutes: null, targetCents: null };
  expect(await store.read(loadSettings)).toMatchObject({ ...none, workDays: "12347" });
  await userEvent.type(part.getByLabelText("Hours you want to work"), "32.5");
  await userEvent.type(part.getByLabelText("Money you want to earn"), "3,000");
  await save();
  expect(await part.findByText("Saved")).toBeTruthy();
  expect(await store.read(loadSettings)).toMatchObject({ targetMinutes: 1950, targetCents: 300_000 });
  await userEvent.clear(part.getByLabelText("Hours you want to work"));
  await userEvent.type(part.getByLabelText("Hours you want to work"), "0");
  await save();
  expect((await part.findByRole("alert")).textContent).toMatch(/^Enter the hours of a week/);
});

test("the next number shows how it will be printed, and keeps what goes before it", async () => {
  const { store } = await openForTest();
  render(<SettingsScreen />);
  const part = within(await screen.findByRole("region", { name: "How you get paid" }));
  await userEvent.type(await part.findByLabelText("What goes before the number"), "INV-");
  await userEvent.selectOptions(part.getByLabelText("Zeros in front"), "At least 6 digits, so INV-001042");
  await userEvent.click(part.getByRole("button", { name: "Save" }));
  expect(await part.findByText("Saved")).toBeTruthy();
  expect(await store.read(loadSettings)).toMatchObject({ invoicePrefix: "INV-", invoiceDigits: 6 });
  await userEvent.type(part.getByLabelText("What goes before the number"), "é");
  await userEvent.click(part.getByRole("button", { name: "Save" }));
  expect((await part.findByRole("alert")).textContent).toMatch(/^Before the number, use only letters/);
});
