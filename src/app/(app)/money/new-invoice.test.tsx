// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { start } from "./actions";
import { NewInvoice } from "./new-invoice";

const push = vi.fn();
const address = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/money",
  useSearchParams: () => new URLSearchParams(address.search),
  unstable_rethrow: () => {},
}));
vi.mock("./actions", () => ({ start: vi.fn(async () => ({ ok: true, data: "i9" })) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
beforeEach(() => {
  address.search = "";
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const clients = [
  { id: "c1", name: "Harbor Dental", cents: 12_000 },
  { id: "c2", name: "Fern Yoga", cents: 0 },
];
const show = (list = clients) => render(<NewInvoice clients={list} currency="USD" />);
const choose = (value: string) => fireEvent.change(screen.getByLabelText("Client"), { target: { value } });

test("choosing a client says what goes on it, and opens the draft", async () => {
  show();
  expect(screen.queryByLabelText("Client")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "New invoice" }));
  choose("c1");
  expect(screen.getByText("$120 of finished work goes on it.")).toBeTruthy();
  choose("c2");
  expect(screen.getByText("Fern Yoga has nothing waiting, so you write the lines yourself.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Draft invoice" }));
  await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/money/i9"));
  expect(start).toHaveBeenCalledWith("c2");
});

test("the address opens it, and closing it clears the address", () => {
  const replaced = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
  address.search = "new=invoice";
  show();
  expect(screen.getByLabelText("Client")).toBeTruthy();
  fireEvent(screen.getByRole("dialog"), new Event("close"));
  expect(replaced).toHaveBeenCalledWith(null, "", "/money");
});

test("an address for something else leaves it closed", () => {
  address.search = "new=expense";
  show();
  expect(screen.queryByLabelText("Client")).toBeNull();
});

test("without a client it says where to add one", () => {
  address.search = "new=invoice";
  show([]);
  expect(screen.getByRole("link", { name: "Add a client" }).getAttribute("href")).toBe("/clients");
});
