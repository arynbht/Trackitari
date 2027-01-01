// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { billPrice } from "@/data/drafts";
import { billDeposit, startProject } from "@/data/estimate-start";
import { issueInvoice } from "@/data/invoices";
import { meOf } from "@/data/me";
import { estimates, invoiceLines, projects } from "@/data/schema";
import { saveSettings } from "@/data/settings";
import { unbilledByClient } from "@/data/unbilled";
import type { Native } from "@/native/native";
import { useRoute } from "@/ui/route";
import { EstimateScreen } from "./estimate-screen";
import { EstimatesScreen } from "./estimates-screen";

vi.mock("@/work/estimate-pdf", () => ({ estimatePdf: () => Promise.resolve(new Uint8Array([1])) }));

beforeEach(() => {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(new Uint8Array([1]))));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

function Here() {
  const [, , , id] = useRoute().path.split("/");
  return id ? <EstimateScreen id={id} /> : <EstimatesScreen />;
}

const idOf = (native: Native, title: string) =>
  native.store.read(async (tx) => {
    const [row] = await tx.select({ id: estimates.id }).from(estimates).where(eq(estimates.title, title));
    return row!.id;
  });

async function show(title: string | null, own: Partial<Native> = {}) {
  const native = await openForTest(own);
  window.location.hash = `#/money/estimates${title === null ? "" : `/${title === "new" ? title : await idOf(native, title)}`}`;
  render(<Here />);
  await screen.findByRole("heading", { level: 1 });
  return { native, user: userEvent.setup() };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const WAITING = "Cake orders on the phone";
const ACCEPTED = "New website";
const DRAFT = "Sign up for school trips";

test("the list says what is waiting for a yes, and where each estimate stands", async () => {
  await show(null);
  expect(headline()).toBe("$1,666 is waiting for a yes.");
  const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
  expect(rows).toEqual([
    "Marsh Bakery $1,666, Cake orders on the phone",
    "Fernwood SchoolSign up for school tripsNot sent yet$1,890 to $2,520",
    "Marsh Bakery102, Cake orders on the phoneWaiting since Dec 4$1,666",
    "Calloway Architects101, New websiteAccepted$2,750",
  ]);
});

test("a new estimate is priced at the client's rate, saved as a draft, then numbered with its PDF", async () => {
  const { native, user } = await show("new");
  expect(headline()).toBe("A new estimate, $0 so far.");
  await user.selectOptions(await screen.findByLabelText("Client"), "Harbor Dental");
  expect(screen.getByLabelText("Rate an hour")).toHaveProperty("value", "120");
  await user.type(screen.getByLabelText("Title"), "Phone app");
  await user.type(screen.getByLabelText("Description"), "First version");
  await user.type(screen.getByLabelText("Hours"), "10");
  await user.click(button("Add a fixed amount"));
  await user.type(screen.getAllByLabelText("Description")[1]!, "Store fees");
  await user.type(screen.getByLabelText("Amount"), "99");
  expect(headline()).toBe("$1,299 for Harbor Dental, not sent yet.");
  await user.click(button("Save draft"));
  expect(await screen.findByText("Saved.")).toBeTruthy();
  await user.click(button("Save the PDF"));
  await user.click(button("Number it and save the PDF"));
  expect(await screen.findByText("Saved to /Downloads/Estimate 103 Harbor Dental.pdf")).toBeTruthy();
  expect(headline()).toBe("$1,299 is waiting for a yes from Harbor Dental.");
  expect(native.saveFile).toHaveBeenCalledOnce();
});

test("a new estimate can go straight to its PDF", async () => {
  const { user } = await show("new");
  await user.selectOptions(await screen.findByLabelText("Client"), "Harbor Dental");
  await user.type(screen.getByLabelText("Title"), "Phone app");
  await user.type(screen.getByLabelText("Description"), "First version");
  await user.type(screen.getByLabelText("Hours"), "10");
  await user.click(button("Save the PDF"));
  await user.click(button("Number it and save the PDF"));
  expect(await screen.findByText(/^Saved to .*Estimate 103/)).toBeTruthy();
});

test("nothing is saved while something is missing, and the first wrong field is ready to type in", async () => {
  const { native, user } = await show("new");
  await user.click(await screen.findByRole("button", { name: "Save draft" }));
  expect(screen.getByText("Choose a client.")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByLabelText("Client"));
  expect(await native.store.read((tx) => tx.select().from(estimates))).toHaveLength(3);
});

test("a PDF that can't be saved says so on the numbered estimate, which can try again", async () => {
  const saveFile = vi.fn().mockRejectedValueOnce(new Error("full")).mockResolvedValue("/Downloads/x.pdf");
  vi.spyOn(console, "error").mockReturnValue(undefined);
  const { user } = await show(DRAFT, { saveFile });
  await user.click(await screen.findByRole("button", { name: "Save the PDF" }));
  await user.click(button("Number it and save the PDF"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Estimate 103 has its number, but/);
  await user.click(button("Save the PDF"));
  expect(await screen.findByText("Saved to /Downloads/x.pdf")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("the paper has the lines, the total, the note and how long it holds", async () => {
  await show(WAITING);
  const paper = (await screen.findByRole("article", { name: "Estimate 102" })).textContent;
  for (const part of ["Pike Software", "For Marsh Bakery", "14:00 at $94", "$350", "Total$1,666", "Two rounds"]) {
    expect(paper).toContain(part);
  }
  expect(paper).toContain("This estimate holds until Jan 8, 2027.");
});

test("the email opens in their own program", async () => {
  const { native, user } = await show(WAITING);
  await user.click(await screen.findByRole("button", { name: "Write the email" }));
  expect(await screen.findByText("Add the PDF to it before you send it.")).toBeTruthy();
  expect(native.openLink).toHaveBeenCalledWith(
    expect.stringContaining("mailto:hello@marshbakery.example?subject=Estimate%20102"),
  );
});

test("a yes is written down, can be taken back, and a no too", async () => {
  const { user } = await show(WAITING);
  await user.click(await screen.findByRole("button", { name: "Mark accepted" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Mark accepted" }));
  await screen.findByRole("button", { name: "Make a project" });
  expect(headline()).toBe("Marsh Bakery said yes to $1,666.");
  expect(screen.getByText("They left Spanish version.")).toBeTruthy();
  await user.click(button("Take that back"));
  await user.click(await screen.findByRole("button", { name: "Mark turned down" }));
  expect(await screen.findByText("You marked it turned down on Dec 9, 2026.")).toBeTruthy();
});

test("a yes says which optional part they took and where a range ended up, and bills that", async () => {
  const { native, user } = await show(WAITING);
  await user.click(await screen.findByRole("button", { name: "Mark accepted" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("checkbox", { name: /Spanish version/ }));
  const amount = dialog.getByLabelText("Amount agreed for Spanish version");
  expect(amount).toHaveProperty("value", "400");
  await user.clear(amount);
  await user.type(amount, "700");
  await user.click(dialog.getByRole("button", { name: "Mark accepted" }));
  expect(dialog.getByText("Enter something between $400 and $600.")).toBeTruthy();
  await user.clear(amount);
  await user.type(amount, "500");
  await user.click(dialog.getByRole("button", { name: "Mark accepted" }));
  await user.click(await screen.findByRole("button", { name: "Make a project" }));
  expect(headline()).toBe("Marsh Bakery said yes to $2,166.");
  const form = within(screen.getByRole("dialog"));
  expect(form.getByText(/Its fixed price is \$2,166/)).toBeTruthy();
  await user.selectOptions(form.getByLabelText("You bill"), "hours");
  expect(form.getByText(/The \$850 that isn’t hours is billed once, beside them\./)).toBeTruthy();
  await user.click(form.getByRole("button", { name: "Make the project" }));
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/projects\//));
  const toBill = await native.store.read(unbilledByClient);
  expect(toBill.find((row) => row.clientName === "Marsh Bakery")).toMatchObject({ agreed: 2 });
});

test("a new estimate takes tax, a range and an optional line", async () => {
  const { user } = await show("new");
  await user.selectOptions(await screen.findByLabelText("Client"), "Harbor Dental");
  await user.type(screen.getByLabelText("Title"), "Phone app");
  await user.type(screen.getByLabelText("Description"), "First version");
  await user.type(screen.getByLabelText("Hours"), "10 to 14");
  await user.type(screen.getByLabelText("Tax, percent"), "10");
  await user.click(button("Add a fixed amount"));
  await user.type(screen.getAllByLabelText("Description")[1]!, "Store fees");
  await user.type(screen.getByLabelText("Amount"), "99");
  await user.click(screen.getAllByRole("checkbox", { name: "Optional" })[1]!);
  expect(headline()).toBe("$1,320 to $1,848 for Harbor Dental, not sent yet.");
  await user.click(button("Save the PDF"));
  await user.click(button("Number it and save the PDF"));
  const paper = (await screen.findByRole("article", { name: "Estimate 103" })).textContent;
  for (const part of ["10:00 to 14:00 at $120", "Tax at 10%$120 to $168", "Total$1,320 to $1,848", "OptionalNot in"]) {
    expect(paper).toContain(part);
  }
});

test("a yes becomes a project by the hour, with what it means said first", async () => {
  const { native, user } = await show(ACCEPTED);
  await user.click(await screen.findByRole("button", { name: "Make a project" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(/Its fixed price is \$2,750/)).toBeTruthy();
  await user.selectOptions(dialog.getByLabelText("You bill"), "hours");
  expect(dialog.getByText("Its budget is 25:00 hours.")).toBeTruthy();
  await user.clear(dialog.getByLabelText("Name"));
  await user.type(dialog.getByLabelText("Name"), "Website, second part");
  await user.click(dialog.getByRole("button", { name: "Make the project" }));
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/projects\//));
  const made = await native.store.read((tx) =>
    tx.select().from(projects).where(eq(projects.name, "Website, second part")),
  );
  expect(made).toMatchObject([{ budgetMinutes: 1500, rateCents: 11_000 }]);
});

test("a deposit goes on a draft invoice, half unless they say otherwise", async () => {
  const { native, user } = await show(ACCEPTED);
  await user.click(await screen.findByRole("button", { name: "Bill a deposit" }));
  expect(screen.getByLabelText("Amount")).toHaveProperty("value", "1375");
  await user.click(button("Put it on a draft"));
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/money\/[^/]+$/));
  const lines = await native.store.read((tx) =>
    tx.select().from(invoiceLines).where(eq(invoiceLines.description, "Deposit for New website, estimate 101")),
  );
  expect(lines).toMatchObject([{ amountCents: 137_500 }]);
});

test("a deposit that was sent is named as it is on paper, and says which bill takes it off", async () => {
  const native = await openForTest();
  const id = await idOf(native, ACCEPTED);
  const project = await native.store.write(async (tx) => {
    const me = await meOf(tx);
    await saveSettings(tx, { invoicePrefix: "INV-", invoiceDigits: 5 });
    await issueInvoice(tx, me, await billDeposit(tx, me, id, 50_000, native.now()), native.now());
    return startProject(tx, me, id, { name: "Website", bills: "price" }, native.now());
  });
  window.location.hash = `#/money/estimates/${id}`;
  render(<Here />);
  expect(await screen.findByRole("link", { name: "$500 is on invoice INV-01042" })).toBeTruthy();
  expect(button("Take it off the next invoice")).toBeTruthy();
  cleanup();
  await native.store.write(async (tx) => billPrice(tx, await meOf(tx), project));
  render(<Here />);
  expect(await screen.findByRole("link", { name: "It is taken off on a draft invoice" })).toBeTruthy();
});

test("a new version is a draft with the same lines", async () => {
  const { user } = await show(WAITING);
  await user.click(await screen.findByRole("button", { name: "Make a new version" }));
  expect(await screen.findByLabelText("Title")).toHaveProperty("value", WAITING);
  expect(screen.getAllByLabelText("Description")).toHaveLength(3);
});

test("a draft can be deleted, and a missing one says so", async () => {
  const { native, user } = await show(DRAFT);
  await user.click(await screen.findByRole("button", { name: "Delete draft" }));
  await user.click(button("Delete it"));
  await waitFor(() => expect(headline()).toBe("$1,666 is waiting for a yes."));
  expect(await native.store.read((tx) => tx.select().from(estimates))).toHaveLength(2);
  window.location.hash = "#/money/estimates/nothing";
  expect(await screen.findByRole("heading", { name: "That estimate isn't here." })).toBeTruthy();
});
