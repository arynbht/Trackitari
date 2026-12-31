// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { setTerms } from "./actions";
import { sayTerms, TermsForm } from "./terms-form";

vi.mock("./actions", () => ({ setTerms: vi.fn(async () => ({ ok: true, data: undefined })) }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const terms = { contractor: true, payCents: 5500, weekMinutes: 1200 };

test("someone's terms are said in a few words, and a pay nobody set is not zero", () => {
  expect(sayTerms(terms, "USD")).toBe("Contractor, $55 an hour, 20 hours a week");
  expect(sayTerms({ contractor: false, payCents: null, weekMinutes: 2250 }, "USD")).toBe(
    "On the team, no pay set, 37.5 hours a week",
  );
  expect(sayTerms(undefined, "USD")).toBe("Pay and hours not set");
});

test("starts from what is set, sends what was typed, and closes", async () => {
  const onDone = vi.fn();
  render(<TermsForm userId="u2" terms={terms} onDone={onDone} />);
  expect((screen.getByLabelText("Paid for an hour") as HTMLInputElement).value).toBe("55");
  fireEvent.change(screen.getByLabelText("Paid for an hour"), { target: { value: "60.50" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Save pay and hours" }));
  await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(setTerms).toHaveBeenCalledWith({ userId: "u2", contractor: false, pay: "60.50", weekHours: "20" });
});

test("a refusal is shown and the window stays open", async () => {
  vi.mocked(setTerms).mockResolvedValueOnce({ ok: false, error: "Enter the pay for an hour as an amount." });
  const onDone = vi.fn();
  render(<TermsForm userId="u2" terms={undefined} onDone={onDone} />);
  fireEvent.click(screen.getByRole("button", { name: "Save pay and hours" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Enter the pay");
  expect(onDone).not.toHaveBeenCalled();
});
