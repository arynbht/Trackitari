// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test } from "vitest";
import { draftInvoice } from "@/data/drafts";
import { addPayment, cancelInvoice, listInvoices } from "@/data/invoices";
import { meOf } from "@/data/me";
import { clients, invoiceLines, projects } from "@/data/schema";
import { dueLine } from "@/domain/due";
import type { Native } from "@/native/native";
import { SAMPLE_NOW, SAMPLE_TODAY } from "@/sample/fill";
import { MoneyScreen } from "./money-screen";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

const invoicesOf = (native: Native) => native.store.read((tx) => listInvoices(tx, SAMPLE_TODAY));

const numbered = async (native: Native, number: number) =>
  (await invoicesOf(native)).find((invoice) => invoice.number === number)!;

const pay = (native: Native, id: string, amountCents: number) =>
  native.store.write(async (tx) =>
    addPayment(tx, await meOf(tx), id, { amountCents, receivedOn: SAMPLE_TODAY, note: "" }, SAMPLE_NOW),
  );

const clientNamed = async (native: Native, name: string) => {
  const [client] = await native.store.read((tx) => tx.select().from(clients).where(eq(clients.name, name)));
  return client!;
};

const addFixedPrice = async (native: Native, clientName: string) => {
  const { id: clientId } = await clientNamed(native, clientName);
  await native.store.write((tx) =>
    tx.insert(projects).values({ clientId, name: "Shop sign", fixedCents: 180_000, billable: false }),
  );
};

/** How tall the stylesheet draws a block, as a share of the tallest. */
const sizeOf = (link: HTMLElement) => Number(link.querySelector("i")!.style.getPropertyValue("--size"));

async function show(arrange: (native: Native) => Promise<unknown> = async () => {}, empty = false) {
  const native = await openForTest({ empty });
  await arrange(native);
  render(<MoneyScreen />);
  await screen.findByRole("heading", { level: 1 });
  return { native, user: userEvent.setup() };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const picture = () => screen.getByRole("group", { name: "When it is due" });
const part = (name: string) => within(screen.getByRole("region", { name }));
const rows = (name: string) =>
  part(name)
    .getAllByRole("listitem")
    .map((row) => row.textContent);
const rowOf = (name: string, text: string) =>
  within(
    part(name)
      .getAllByRole("listitem")
      .find((row) => row.textContent?.includes(text))!,
  );

test("the headline says what is owed and how much of that is late", async () => {
  await show();
  expect(headline()).toBe("You are owed $2,507.50,and $940 of it is late.");
});

test("money that arrived comes off the headline", async () => {
  await show(async (native) => pay(native, (await numbered(native, 1040)).id, 94_000));
  expect(headline()).toBe("You are owed $1,567.50.");
});

test("with nothing owed the headline says so, and there is no line of days", async () => {
  await show(undefined, true);
  expect(headline()).toBe("Nobody owes you anything right now.");
  expect(screen.queryByRole("group", { name: "When it is due" })).toBeNull();
});

test("every unpaid invoice stands on its due day, in its client's colour, and opens", async () => {
  const { native } = await show();
  const [marsh, northline] = [await numbered(native, 1040), await numbered(native, 1041)];
  const links = within(picture()).getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual([`#/money/${marsh.id}`, `#/money/${northline.id}`]);
  expect(links[0]!.textContent).toBe("Marsh Bakery$9409 days late");
  expect(links[1]!.textContent).toBe("Northline Freight$1,567.50Due Dec 28");

  const { stacks } = dueLine(
    [marsh, northline].map((invoice) => ({ ...invoice, dueDate: invoice.dueDate! })),
    SAMPLE_TODAY,
    13,
  );
  const lefts = links.map((link) => link.closest<HTMLElement>("[data-stack]")!.style.getPropertyValue("--left"));
  expect(lefts).toEqual(stacks.map((stack) => `${stack.left}%`));

  const bars = links.map((link) => link.querySelector("i")!);
  expect(bars[0]!.style.background).toBe(`var(--${marsh.client.color})`);
  expect(sizeOf(links[0]!) / sizeOf(links[1]!)).toBeCloseTo(94_000 / 156_750);
});

test("a part payment makes the block only as tall as what is left", async () => {
  await show(async (native) => pay(native, (await numbered(native, 1040)).id, 47_000));
  const [marsh, northline] = within(picture()).getAllByRole("link");
  expect(marsh!.textContent).toContain("$470");
  expect(sizeOf(marsh!) / sizeOf(northline!)).toBeCloseTo(47_000 / 156_750);
});

test("each client with hours to bill has a row with hours, amount and their colour", async () => {
  const { native } = await show();
  const harbor = await clientNamed(native, "Harbor Dental");
  const row = rowOf("Ready to bill", "Harbor Dental");
  expect(row.getByText(/hours/).textContent).toMatch(/^\d+:\d\d hours, \$[\d,.]+$/);
  expect(part("Ready to bill").getAllByRole("button", { name: "Draft invoice" }).length).toBeGreaterThan(1);
  const bars = part("Ready to bill")
    .getAllByRole("listitem")
    .map((item) => item.querySelector("i")!.style.background);
  expect(bars).toContain(`var(--${harbor.color})`);
});

test("expenses a client pays back are counted beside the hours", async () => {
  await show();
  expect(rowOf("Ready to bill", "Northline Freight").getByText(/hours/).textContent).toMatch(
    /^\d+:\d\d hours and 2 expenses, \$[\d,.]+$/,
  );
});

test("Draft invoice makes the client's draft and opens it", async () => {
  const { native, user } = await show();
  await user.click(rowOf("Ready to bill", "Harbor Dental").getByRole("button", { name: "Draft invoice" }));
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/money\/.+/));
  const draft = (await invoicesOf(native)).find((invoice) => invoice.state === "draft")!;
  expect(window.location.hash).toBe(`#/money/${draft.id}`);
  expect(draft.client.name).toBe("Harbor Dental");
  expect(draft.totalCents).toBeGreaterThan(0);
});

test("a client who has a draft says Open the draft, which opens that one", async () => {
  let id = "";
  const { native, user } = await show(async (native) => {
    const harbor = await clientNamed(native, "Harbor Dental");
    id = await native.store.write(async (tx) => draftInvoice(tx, await meOf(tx), harbor.id));
  });
  await user.click(rowOf("Ready to bill", "Harbor Dental").getByRole("button", { name: "Open the draft" }));
  await waitFor(() => expect(window.location.hash).toBe(`#/money/${id}`));
  expect((await invoicesOf(native)).filter((invoice) => invoice.state === "draft")).toHaveLength(1);
});

test("a fixed price has its own row, and drafting it puts the price on an invoice", async () => {
  const { native, user } = await show((native) => addFixedPrice(native, "Marsh Bakery"));
  const row = rowOf("Ready to bill", "Shop sign");
  expect(row.getByText(/Shop sign/).textContent).toBe("Fixed price for Shop sign, $1,800");
  await user.click(row.getByRole("button", { name: "Draft invoice" }));
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/money\/.+/));
  const lines = await native.store.read((tx) =>
    tx
      .select()
      .from(invoiceLines)
      .where(eq(invoiceLines.invoiceId, window.location.hash.split("/")[2]!)),
  );
  expect(lines.map((line) => line.amountCents)).toEqual([180_000]);
});

test("a draft that can't be made says why", async () => {
  const { native, user } = await show((native) => addFixedPrice(native, "Marsh Bakery"));
  await native.store.write((tx) => tx.delete(projects).where(eq(projects.name, "Shop sign")));
  await user.click(rowOf("Ready to bill", "Shop sign").getByRole("button", { name: "Draft invoice" }));
  expect((await screen.findByRole("alert")).textContent).toBe("That project has no price to bill.");
});

test("every invoice is a row with its number, client, where it stands and amount, and opens", async () => {
  const { native } = await show(async (native) => {
    await cancelled(native, 1041);
    const harbor = await clientNamed(native, "Harbor Dental");
    await native.store.write(async (tx) => draftInvoice(tx, await meOf(tx), harbor.id));
  });
  const all = await invoicesOf(native);
  expect(rows("Invoices")).toEqual([
    expect.stringMatching(/^DraftHarbor DentalNot sent yet\$[\d,.]+$/),
    "1041Northline FreightCanceled$1,567.50",
    "1040Marsh Bakery9 days late$940",
    "1039Harbor DentalPaid Dec 3$2,220",
  ]);
  const hrefs = part("Invoices")
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"));
  expect(hrefs).toEqual(all.map((invoice) => `#/money/${invoice.id}`));
});

const cancelled = async (native: Native, number: number) => {
  const { id } = await numbered(native, number);
  await native.store.write((tx) => cancelInvoice(tx, id, SAMPLE_NOW));
};

test("with no invoices and nothing to bill, each list says so with the next step", async () => {
  await show(undefined, true);
  expect(part("Ready to bill").getByText("Finished time you charge for is added up here.")).toBeTruthy();
  expect(part("Invoices").getByText("Your first invoice starts with the time you log.")).toBeTruthy();
  expect(part("Invoices").getByRole("link", { name: "Log time" }).getAttribute("href")).toBe("#/today");
});
