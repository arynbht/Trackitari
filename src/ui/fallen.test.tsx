// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Fallen } from "./fallen";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let broken = true;
function Page() {
  if (broken) throw new RangeError("invalid language tag: C");
  return <p>Here it is</p>;
}

test("a page that can't be drawn says so, keeps the way to the others, and can be tried again", async () => {
  broken = true;
  render(
    <Fallen page="/settings">
      <Page />
    </Fallen>,
  );
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("This page couldn’t be shown.");
  expect(screen.getByRole("link", { name: "Money" })).toBeTruthy();
  broken = false;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByText("Here it is")).toBeTruthy();
});

test("another page starts afresh", () => {
  broken = true;
  const { rerender } = render(
    <Fallen page="/settings">
      <Page />
    </Fallen>,
  );
  rerender(
    <Fallen page="/money">
      <p>Money</p>
    </Fallen>,
  );
  expect(screen.getByText("Money", { selector: "p" })).toBeTruthy();
});
