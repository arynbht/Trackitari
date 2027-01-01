// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, expect, test } from "vitest";
import { App } from "@/app";
import { business, timeEntries } from "@/data/schema";
import { loadSettings } from "@/data/settings";

// Today waits for its fonts before it places captions, and happy-dom has no fonts to wait for.
beforeAll(() => void Object.defineProperty(document, "fonts", { value: { ready: Promise.resolve() } }));

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

const look = async () => within(await screen.findByRole("region", { name: "Worth a look" }));
const noLook = () => waitFor(() => expect(screen.queryByRole("region", { name: "Worth a look" })).toBeNull());

test("a late invoice is one line with its reminder, and goes once that is written", async () => {
  const native = await openForTest();
  render(<App />);
  expect((await look()).getByText("Marsh Bakery is 9 days late on $940.")).toBeTruthy();
  await userEvent.click((await look()).getByRole("button", { name: "Write a reminder" }));
  await noLook();
  expect(native.openLink).toHaveBeenCalledOnce();
});

test("a working day with no time can be filled in, or was a day off", async () => {
  const native = await openForTest();
  await native.store.write(async (tx) => {
    await tx.delete(timeEntries).where(eq(timeEntries.workDate, "2026-12-08"));
    await tx.update(business).set({ remindInvoices: false });
  });
  render(<App />);
  const row = await look();
  expect(row.getByText("No time is logged on Tuesday, December 8.")).toBeTruthy();
  expect(row.getByRole("link", { name: "Add it" }).getAttribute("href")).toBe("#/today?day=2026-12-08");
  await userEvent.click(row.getByRole("button", { name: "I was off" }));
  await noLook();
  expect((await native.store.read(loadSettings)).dayOff).toBe("2026-12-08");
});

test("bills that came due while the app was closed are on a draft as it opens, and once only", async () => {
  let tick: () => void = () => undefined;
  const native = await openForTest({
    now: () => new Date("2027-02-03T15:00:00Z"),
    onTick: (run) => {
      tick = run;
      return () => undefined;
    },
  });
  await native.store.write((tx) => tx.update(business).set({ remindInvoices: false, remindNoTime: false }));
  render(<App />);
  const says = "A repeating bill is on the draft for Harbor Dental, $170 in all.";
  expect(await screen.findByText(says)).toBeTruthy();
  tick();
  await native.store.read(async () => undefined);
  expect(screen.getByText(says)).toBeTruthy();
});
