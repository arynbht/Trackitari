// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { changeReceiptAddress } from "./receipts-actions";
import { ReceiptsPart } from "./receipts-part";

vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("./receipts-actions", () => ({ changeReceiptAddress: vi.fn(async () => ({ ok: true, data: undefined })) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const show = (change: Partial<Parameters<typeof ReceiptsPart>[0]> = {}) =>
  render(<ReceiptsPart address={null} setUp waiting={0} canManage {...change} />);

test("says it is off when email isn't set up here, and offers nothing to press", () => {
  show({ setUp: false });
  expect(screen.getByText(/This is off/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

test("gives an address to someone who has none", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Get an address" }));
  await vi.waitFor(() => expect(changeReceiptAddress).toHaveBeenCalled());
});

test("shows the address, and says a new one stops it", () => {
  show({ address: "abc@receipts.example", waiting: 2 });
  expect((screen.getByLabelText("Your address for receipts") as HTMLInputElement).value).toBe("abc@receipts.example");
  expect(screen.getByText(/A new address stops this one at once/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Get a new address" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "See what is waiting" }).getAttribute("href")).toBe("/money/expenses");
});

test("tells a member who makes the expense, and doesn't send them to a page they can't open", () => {
  show({ address: "abc@receipts.example", waiting: 1, canManage: false });
  expect(screen.getByText(/where an owner or a manager adds the rest/)).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});
