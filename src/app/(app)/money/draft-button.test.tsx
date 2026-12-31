// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { draft, draftPrice } from "./actions";
import { DraftButton } from "./draft-button";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), unstable_rethrow: () => {} }));
vi.mock("./actions", () => ({
  draft: vi.fn(async () => ({ ok: true, data: "hours" })),
  draftPrice: vi.fn(async () => ({ ok: true, data: "price" })),
}));

afterEach(cleanup);

test("a project with a price to bill puts the price on the draft, not the client's hours", async () => {
  render(<DraftButton clientId="c1" clientName="Fern Yoga" priceOf="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Draft an invoice for Fern Yoga" }));
  await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/money/price"));
  expect(draftPrice).toHaveBeenCalledWith("p1");
  expect(draft).not.toHaveBeenCalled();
});
