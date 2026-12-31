// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { ExportForm } from "./export-form";

afterEach(cleanup);

const periods = [
  { name: "Last month", from: "2026-11-01", to: "2026-11-30" },
  { name: "All of 2025", from: "2025-01-01", to: "2025-12-31" },
];
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const download = () => screen.getByRole("button", { name: "Download the file" }) as HTMLButtonElement;

test("starts with last month, and a quick choice fills in both days", () => {
  render(<ExportForm periods={periods} />);
  expect([field("First day").value, field("Last day").value]).toEqual(["2026-11-01", "2026-11-30"]);
  const year = screen.getByRole("button", { name: "All of 2025" });
  fireEvent.click(year);
  expect([field("First day").value, field("Last day").value]).toEqual(["2025-01-01", "2025-12-31"]);
  expect(year.getAttribute("aria-pressed")).toBe("true");
});

test("days the wrong way round can't be exported, and it says why", () => {
  render(<ExportForm periods={periods} />);
  fireEvent.change(field("Last day"), { target: { value: "2026-10-01" } });
  expect(download().disabled).toBe(true);
  expect(screen.getByRole("status").textContent).toBe("Choose a first and a last day, in that order.");
});
