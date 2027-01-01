// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test } from "vitest";
import { clients, timeEntries } from "@/data/schema";
import { ImportScreen } from "./import-screen";

afterEach(cleanup);

async function show() {
  const native = await openForTest();
  render(<ImportScreen />);
  await screen.findByRole("heading", { level: 1 });
  const user = userEvent.setup();
  const choose = (...lines: string[]) =>
    user.upload(screen.getByLabelText("CSV file"), new File([lines.join("\n")], "old.csv", { type: "text/csv" }));
  const imported = () =>
    native.store.read((tx) => tx.select().from(timeEntries).where(eq(timeEntries.source, "import")));
  return { native, user, choose, imported };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const TOGGL = "Client,Project,Description,Billable,Start date,Start time,End date,End time,Duration";
const rows = (name: string) =>
  within(screen.getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

test("a file from Toggl is shown row by row before anything is saved, then brought in", async () => {
  const { choose, user, imported } = await show();
  await choose(
    TOGGL,
    "Harbor Dental,Online booking,Old work,Yes,2026-10-01,09:00:00,2026-10-01,10:30:00,01:30:00",
    "Lantern Press,Catalog,Cover,Yes,2026-10-02,09:00:00,2026-10-02,11:00:00,02:00:00",
    "Lantern Press,Catalog,Cover,Yes,someday,,,,soon",
  );
  expect(await screen.findByText("Adds the client Lantern Press.")).toBeTruthy();
  expect(rows("Rows that come in")).toEqual([
    "Line 2Oct 1, 2026, Harbor Dental, Online booking, 1:30, Old work",
    "Line 3Oct 2, 2026, Lantern Press, Catalog, 2:00, Cover",
  ]);
  expect(rows("Rows with a problem")).toEqual(["Line 4“someday” isn't a date. “soon” isn't a length of time."]);
  expect(await imported()).toEqual([]);
  await user.click(button("Bring in 2 rows, 3:30"));
  expect(await screen.findByText("Brought in 2 rows, 3:30 from old.csv.")).toBeTruthy();
  expect(await imported()).toHaveLength(2);
});

test("hours are priced by the file, and the rows that come in say at what rate", async () => {
  const { choose, user, imported } = await show();
  await choose(
    `${TOGGL},Amount (USD)`,
    "Harbor Dental,Online booking,Old work,Yes,2026-10-01,,,,01:30:00,120.00",
    "Harbor Dental,Online booking,More work,Yes,2026-10-02,,,,01:00:00,",
  );
  expect(
    await screen.findByText(/at the rates in the file\. 1 row has no rate and gets the one you have here\./),
  ).toBeTruthy();
  expect(rows("Rows that come in")).toEqual([
    "Line 2Oct 1, 2026, Harbor Dental, Online booking, 1:30 at $80, Old work",
    "Line 3Oct 2, 2026, Harbor Dental, Online booking, 1:00, More work",
  ]);
  await user.click(button(/^Bring in 2 rows/));
  await screen.findByText(/^Brought in/);
  expect((await imported()).map((entry) => entry.rateCents)).toEqual([8000, 12000]);
});

test("rates in another currency are refused, and the hours can come in without them", async () => {
  const { choose, user } = await show();
  await choose("Date,Client,Hours,Billable Rate (EUR)", '2026-10-01,Harbor Dental,"1,5","80,00"');
  expect((await screen.findByRole("alert")).textContent).toMatch(/^This file has money in EUR, and you bill in USD/);
  expect(screen.queryByRole("button", { name: /^Bring in/ })).toBeNull();
  await user.selectOptions(screen.getByLabelText("Hourly rate"), "Not in this file");
  expect(await screen.findByRole("button", { name: "Bring in 1 row, 1:30" })).toBeTruthy();
  expect(screen.getByText(/at the rates your clients have here\.$/)).toBeTruthy();
});

test("columns nobody can guess are chosen by hand", async () => {
  const { choose, user } = await show();
  await choose("Tag,When,Who,How much", "x,2026-10-01,Harbor Dental,1.5");
  expect(screen.getByText("Choose which column has the date.")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Date"), "When");
  await user.selectOptions(screen.getByLabelText("Client"), "Who");
  await user.selectOptions(screen.getByLabelText("How long it took"), "How much");
  expect(await screen.findByRole("button", { name: "Bring in 1 row, 1:30" })).toBeTruthy();
});

test("dates that read two ways are asked about once", async () => {
  const { choose, user } = await show();
  await choose("Date,Client,Hours", "01/02/2026,Harbor Dental,1");
  await user.click(button("1 February"));
  await waitFor(() => expect(rows("Rows that come in")[0]).toContain("Feb 1, 2026"));
});

test("a name can be matched to a client and a project that are here already", async () => {
  const { native, choose, user, imported } = await show();
  await choose("Date,Client,Project,Hours", "2026-10-01,Harbor,Booking,1");
  await user.selectOptions(screen.getByLabelText("Client “Harbor” in your file"), "Harbor Dental");
  await user.selectOptions(screen.getByLabelText("Project “Booking” for Harbor Dental"), "Online booking");
  await user.click(await screen.findByRole("button", { name: /^Bring in/ }));
  await screen.findByText(/^Brought in 1 row/);
  expect(await imported()).toHaveLength(1);
  expect(await native.store.read((tx) => tx.select().from(clients).where(eq(clients.name, "Harbor")))).toEqual([]);
});

test("the same file again has nothing new, whatever it was matched to the first time", async () => {
  const { choose, user } = await show();
  const file = ["Date,Client,Hours", "2026-10-01,Harbor,1"];
  await choose(...file);
  await user.selectOptions(screen.getByLabelText("Client “Harbor” in your file"), "Harbor Dental");
  await user.click(await screen.findByRole("button", { name: /^Bring in/ }));
  await screen.findByText(/^Brought in 1 row/);
  await choose(...file);
  expect(await screen.findByText("1 row is here already and will be left out.")).toBeTruthy();
  expect(button("Nothing new to bring in")).toHaveProperty("disabled", true);
});

test("hours can be marked billed, and a file can be taken out again", async () => {
  const { choose, user, imported } = await show();
  await choose("Date,Client,Hours", "2026-10-01,Harbor Dental,1");
  await user.click(await screen.findByLabelText("I have billed all of these already"));
  await user.click(button(/^Bring in/));
  await screen.findByText(/^Brought in/);
  expect(await imported()).toMatchObject([{ billedElsewhere: true }]);
  await user.click(button("Undo old.csv"));
  await user.click(button("Take it out"));
  expect(await screen.findByText("Undone")).toBeTruthy();
  expect(await imported()).toEqual([]);
});

test("clients come from a file too, and the ones here already are left alone", async () => {
  const { native, choose, user } = await show();
  await user.selectOptions(screen.getByLabelText("What is in it"), "Clients");
  await choose("Name,Email,Rate", "Lantern Press,hello@lantern.example,80", "Harbor Dental,other@harbor.example,1");
  expect(rows("Clients that come in")).toEqual(["Line 2Lantern Press, hello@lantern.example, 80 an hour"]);
  expect(screen.getByText("You have 1 client from this file already. Nothing about it changes.")).toBeTruthy();
  await user.click(button("Add 1 client"));
  expect(await screen.findByText("Added 1 client from old.csv.")).toBeTruthy();
  const [harbor] = await native.store.read((tx) => tx.select().from(clients).where(eq(clients.name, "Harbor Dental")));
  expect(harbor?.email).toBe("accounts@harbordental.example");
});

test("a file with nothing in it says so", async () => {
  const { choose } = await show();
  await choose("Date,Client,Hours");
  expect((await screen.findByRole("alert")).textContent).toBe("The file has no rows under its headings.");
});
