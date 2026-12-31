// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { ReportRow } from "@/server/reports";
import { headline, ReportTable } from "./report-table";

afterEach(cleanup);

const harbor: ReportRow = {
  id: "a",
  name: "Harbor Dental",
  detail: "",
  color: "sun",
  minutes: 1800,
  billableMinutes: 1500,
  earnedCents: 300000,
  invoicedCents: 120000,
  hourCents: 10000,
};
const northline: ReportRow = {
  ...harbor,
  id: "b",
  name: "Northline Freight",
  color: "coral",
  minutes: 1042,
  billableMinutes: 1042,
  earnedCents: 112000,
  invoicedCents: 0,
  hourCents: 6449,
};

const show = (props: Partial<Parameters<typeof ReportTable>[0]> = {}) =>
  render(
    <ReportTable rows={[harbor, northline]} period="this-month" by="client" currency="USD" canManage {...props} />,
  );

const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");

describe("the headline", () => {
  test("answers the period with the money and what an hour earned", () => {
    expect(headline([harbor, northline], "this-month", "USD", true)).toBe(
      "$4,120 earned this month, $87 for every hour worked.",
    );
    expect(headline([harbor], "last-week", "USD", true)).toBe("$3,000 earned last week, $100 for every hour worked.");
  });

  test("says hours when they earned nothing, and says so when there are none", () => {
    const unpaid = { ...harbor, earnedCents: 0, hourCents: 0 };
    expect(headline([unpaid], "this-year", "USD", true)).toBe("30:00 logged this year, and none of it earned money.");
    expect(headline([], "this-quarter", "USD", true)).toBe("No time logged this quarter.");
  });
});

describe("the rows", () => {
  test("each says its hours, what an hour earned, what is invoiced and what it earned", () => {
    show();
    const [first, second] = screen.getAllByRole("listitem");
    expect(first?.textContent).toContain("Harbor Dental");
    expect(first?.textContent).toContain("30:00, 25:00 billable");
    expect(first?.textContent).toContain("$100 an hour");
    expect(first?.textContent).toContain("$1,200 invoiced");
    expect(first?.textContent).toContain("$3,000 earned");
    expect(second?.textContent).toContain("$64 an hour");
  });

  test("a bar is as long as the money, in the client's colour", () => {
    show({ rows: [harbor, { ...northline, earnedCents: 150000 }] });
    const bars = screen.getAllByRole("listitem").map((row) => row.querySelector("i")?.getAttribute("style"));
    expect(bars[0]).toContain("width: 100%");
    expect(bars[0]).toContain("var(--sun)");
    expect(bars[1]).toContain("width: 50%");
    expect(bars[1]).toContain("var(--coral)");
  });

  test("with no money anywhere, no bar has a length", () => {
    show({ rows: [{ ...harbor, earnedCents: 0 }] });
    expect(screen.getByRole("listitem").querySelector("i")?.getAttribute("style")).toContain("width: 0%");
  });

  test("a project's row names its client, and a person's bar has no client colour", () => {
    show({ rows: [{ ...harbor, name: "Booking", detail: "Harbor Dental" }], by: "project" });
    expect(within(screen.getByRole("listitem")).getByText("Harbor Dental")).toBeTruthy();
    cleanup();
    show({ rows: [{ ...harbor, name: "Sam", color: null }], by: "person" });
    expect(screen.getByRole("listitem").querySelector("i")?.getAttribute("style")).toContain("var(--rule)");
  });

  test("a member sees hours and no money, and the bars show the hours", () => {
    show({ canManage: false });
    const [first, second] = screen.getAllByRole("listitem");
    expect(screen.getByRole("list").textContent).not.toMatch(/\$|earned|invoiced|an hour/);
    expect(first?.querySelector("i")?.getAttribute("style")).toContain("width: 100%");
    expect(second?.querySelector("i")?.getAttribute("style")).toContain("width: 57.8");
    expect(headline([harbor, northline], "this-month", "USD", false)).toBe("47:22 logged this month.");
  });
});

describe("choosing what to see", () => {
  test("the links keep the period and the grouping in the address", () => {
    show({ period: "last-month", by: "project" });
    expect(href("This week")).toBe("/reports?period=this-week&by=project");
    expect(href("By person")).toBe("/reports?period=last-month&by=person");
    expect(screen.getByRole("link", { name: "Last month" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("link", { name: "By project" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("link", { name: "This month" }).getAttribute("aria-current")).toBeNull();
  });

  test("the download is for the same period and grouping", () => {
    show({ period: "last-month", by: "project" });
    expect(href("Download as CSV")).toBe("/reports/export?period=last-month&by=project");
  });

  test("an empty period says so, offers the next step and no download", () => {
    show({ rows: [] });
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("Finished time shows up here.")).toBeTruthy();
    expect(href("Log time")).toBe("/today");
    expect(screen.queryByRole("link", { name: "Download as CSV" })).toBeNull();
    expect(screen.getByRole("link", { name: "Last month" })).toBeTruthy();
  });
});
