// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { draftPrice } from "./actions";
import { PriceRows } from "./price-rows";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), unstable_rethrow: () => {} }));
vi.mock("./actions", () => ({ draftPrice: vi.fn(async () => ({ ok: true, data: "i9" })) }));

afterEach(cleanup);

test("a fixed price is put on the client's draft when someone says so", async () => {
  const price = {
    projectId: "p1",
    projectName: "Booking page",
    clientId: "c1",
    clientName: "Fern Yoga",
    cents: 90_000,
  };
  render(<PriceRows prices={[price]} currency="USD" />);
  expect(screen.getByText("$900")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Bill the price of Booking page for Fern Yoga" }));
  await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/money/i9"));
  expect(draftPrice).toHaveBeenCalledWith("p1");
});
