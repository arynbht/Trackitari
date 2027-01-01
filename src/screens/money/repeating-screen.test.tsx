// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { afterEach, expect, test } from "vitest";
import { draftInvoice } from "@/data/drafts";
import { meOf } from "@/data/me";
import { billWhatIsDue, listRepeating } from "@/data/repeating";
import { repeatingBills } from "@/data/schema";
import { MoneyScreen } from "./money-screen";
import { RepeatingScreen } from "./repeating-screen";

afterEach(cleanup);

/** The sample has one: $85 for Harbor Dental on the 1st. */
async function show(options: Parameters<typeof openForTest>[0] = {}) {
  const native = await openForTest(options);
  render(<RepeatingScreen />);
  await screen.findByRole("heading", { level: 1 });
  return { native, user: userEvent.setup(), rows: () => native.store.read(listRepeating) };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

test("shows each bill with when it is next due, and what comes in a month", async () => {
  await show();
  expect(headline()).toBe("$85 is billed every month.");
  const row = within(screen.getByRole("list"));
  for (const words of ["Harbor Dental", "Hosting and updates", "On the 1st, next Jan 1", "$85"]) {
    expect(row.getByText(words)).toBeTruthy();
  }
});

test("one that is due today goes on a draft at once, and Money says so", async () => {
  const { user, rows } = await show();
  await user.click(button("Add a repeating bill"));
  await user.click(button("Add repeating bill"));
  expect((await screen.findByRole("alert")).textContent).toBe("Choose a client.");
  await user.selectOptions(field("Client"), "Fernwood School");
  await user.type(field("What it is for"), "Support");
  await user.type(field("Amount"), "200");
  await user.click(button("Add another line"));
  await user.type(field("What it is for, line 2"), "Backups");
  await user.type(field("Amount, line 2"), "50.50");
  await user.click(button("Add another line"));
  await user.selectOptions(field("Day of the month"), "9th");
  await user.click(button("Add repeating bill"));
  await closed();
  const fernwood = (await rows()).find((row) => row.clientName === "Fernwood School");
  expect(fernwood).toMatchObject({ nextOn: "2027-01-09", amountCents: 25_050, withHours: false });
  cleanup();
  render(<MoneyScreen />);
  const look = within(await screen.findByRole("region", { name: "Worth a look" }));
  expect(look.getByText("A repeating bill is on their draft, $250.50 in all.")).toBeTruthy();
  expect(look.getByRole("link", { name: "Look at the draft for Fernwood School" })).toBeTruthy();
});

test("one that is due waits while the client's draft is in another currency, and says so", async () => {
  const { native } = await show();
  await native.store.write(async (tx) => {
    await draftInvoice(tx, { ...(await meOf(tx)), currency: "EUR" }, (await listRepeating(tx))[0]!.clientId);
    await tx.update(repeatingBills).set({ nextOn: "2026-12-01" });
    expect(await billWhatIsDue(tx, await meOf(tx), native.now())).toBe(0);
  });
  cleanup();
  render(<RepeatingScreen />);
  expect(await screen.findByText("Waits until you send or delete their draft in EUR")).toBeTruthy();
});

test("a weekly one asks for a day, and can bill only the hours", async () => {
  const { user, rows } = await show();
  await user.click(button("Add a repeating bill"));
  await user.selectOptions(field("Client"), "Northline Freight");
  await user.click(field("Bill their hours too, up to the day before"));
  await user.selectOptions(field("How often"), "Every week");
  await user.click(button("Add repeating bill"));
  expect((await screen.findByRole("alert")).textContent).toBe("Choose the day of the next bill.");
  await user.type(field("Next bill on"), "2026-12-14");
  await user.click(button("Add repeating bill"));
  await closed();
  expect((await rows()).find((row) => row.clientName === "Northline Freight")).toMatchObject({
    ...{ every: "week", nextOn: "2026-12-14", withHours: true, lines: [] },
  });
  expect(screen.getByText("Every week, next Dec 14")).toBeTruthy();
  expect(screen.getByText("By the hour")).toBeTruthy();
});

test("it can be paused, resumed, changed and ended", async () => {
  const { user, rows } = await show();
  await user.click(button(/^Pause/));
  await waitFor(() => expect(headline()).toBe("No repeating bill is running."));
  await user.click(button(/^Resume/));
  await waitFor(() => expect(headline()).toBe("$85 is billed every month."));
  await user.click(button(/^Change/));
  expect(field("What it is for").value).toBe("Hosting and updates");
  await user.clear(field("Amount"));
  await user.type(field("Amount"), "95");
  await user.type(field("Last day, if it ends"), "2027-06-30");
  await user.click(button("Save changes"));
  await closed();
  expect(await rows()).toMatchObject([{ amountCents: 9_500, endsOn: "2027-06-30", nextOn: "2027-01-01" }]);
  expect(screen.getByText("Until Jun 30, 2027")).toBeTruthy();
  await user.click(button(/^End/));
  expect(within(screen.getByRole("dialog")).getByText(/stops being billed/)).toBeTruthy();
  await user.click(button("End it"));
  await waitFor(() => expect(headline()).toBe("Nothing repeats yet."));
});

test("with nothing set up it offers the first one, or a client when there is none", async () => {
  const { native } = await show({ empty: true });
  expect(screen.getByRole("link", { name: "Add a client" })).toBeTruthy();
  expect(await native.store.read((tx) => tx.$count(repeatingBills))).toBe(0);
});
