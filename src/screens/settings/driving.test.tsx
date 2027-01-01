// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test } from "vitest";
import { openForTest } from "@test/open";
import { loadSettings } from "@/data/settings";
import { SettingsScreen } from "./settings-screen";

afterEach(cleanup);

test("what a mile comes to is set here, and can be left empty", async () => {
  const { store } = await openForTest();
  render(<SettingsScreen />);
  const rate = await screen.findByLabelText<HTMLInputElement>("What each one comes to");
  const part = within(rate.closest("form")!);
  const save = () => userEvent.click(part.getByRole("button", { name: "Save driving" }));
  expect(rate.value).toBe("0.70");
  await userEvent.clear(rate);
  await userEvent.type(rate, "a lot");
  await save();
  expect((await part.findByRole("alert")).textContent).toBe("Enter what each one comes to, such as 0.70.");
  await userEvent.clear(rate);
  await userEvent.type(rate, "0.725");
  await userEvent.selectOptions(part.getByLabelText("You count in"), "Kilometers");
  await save();
  expect(await part.findByText("Saved")).toBeTruthy();
  expect(await store.read(loadSettings)).toMatchObject({ distanceUnit: "km", distanceRate: 725 });
  await userEvent.clear(rate);
  await save();
  await expect.poll(async () => (await store.read(loadSettings)).distanceRate).toBeNull();
});
