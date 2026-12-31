// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { Sheet } from "@/domain/sheet";
import type { Slot } from "@/server/reports/people";
import { SheetTable } from "./sheet-table";
import { Skyline } from "./skyline";

afterEach(cleanup);

test("a table has its headings, its rows, a link to the client and a total", () => {
  const sheet: Sheet = {
    title: "Not billed yet",
    about: [],
    days: [],
    currency: "USD",
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      { name: "Can be billed", kind: "money" },
    ],
    sections: [{ group: [], rows: [{ key: "a", href: "/clients/a", color: "sun", cells: ["Harbor Dental", 238500] }] }],
    total: ["Everyone", 238500],
  };
  render(<SheetTable sheet={sheet} />);
  const table = screen.getByRole("table", { name: "Not billed yet" });
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent),
  ).toEqual(["Client", "Can be billed"]);
  expect(screen.getByRole("link", { name: "Harbor Dental" }).getAttribute("href")).toBe("/clients/a");
  expect(within(table).getAllByText("$2,385")).toHaveLength(2);
});

describe("the picture of hours", () => {
  const block = { id: "b", name: "Harbor Dental", color: "sun", minutes: 60, hourCents: 12000 };
  const slot: Slot = {
    id: "s",
    name: "Jordan Pike",
    detail: "4:00",
    blocks: [block, { ...block, id: "c", minutes: 180, hourCents: 6000 }],
  };
  const show = (slots: Slot[]) => {
    const { container } = render(<Skyline slots={slots} currency="USD" label="Hours by person" />);
    return [...container.querySelectorAll<HTMLElement>("i")].map((i) => [i.style.flexGrow, i.style.height]);
  };

  test("is as wide as the hours and as tall as the rate, and says both in words", () => {
    expect(show([slot])).toEqual([
      ["60", "100%"],
      ["180", "50%"],
    ]);
    expect(screen.getByText("Harbor Dental: 1:00, $120 an hour")).toBeTruthy();
  });

  test("with no money to show, every block is as tall as the next and no money is said", () => {
    const heights = show([{ ...slot, blocks: slot.blocks.map((one) => ({ ...one, hourCents: null })) }]);
    expect(new Set(heights.map(([, height]) => height)).size).toBe(1);
    expect(document.body.textContent).not.toContain("$");
  });

  test("with no hours there is no picture", () => {
    expect(show([{ ...slot, blocks: [] }])).toEqual([]);
  });
});
