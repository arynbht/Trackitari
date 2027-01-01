// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { readView } from "@/domain/log-view";
import { downloadLog } from "./actions";
import { LogTabs } from "./log-tabs";

vi.mock("./actions", () => ({ downloadLog: vi.fn(), saveView: vi.fn(), deleteView: vi.fn() }));
afterEach(cleanup);

const COUNTS = { all: 4, typed: 1, billable: 3, unbillable: 1, billed: 0, unbilled: 3 };
const tabs = (params = {}) => <LogTabs view={readView(params, "2026-12-09")} counts={COUNTS} saved={[]} />;
const download = () => userEvent.click(screen.getByRole("button", { name: "Download" }));

test("a download says where the file went, until something else is shown", async () => {
  vi.mocked(downloadLog).mockResolvedValue({ ok: true, data: "/home/jordan/Downloads/time-2026-12-09.csv" });
  const { rerender } = render(tabs());
  await download();
  expect(screen.getByRole("status").textContent).toBe("Saved as /home/jordan/Downloads/time-2026-12-09.csv");
  rerender(tabs({ days: "all" }));
  expect(screen.queryByRole("status")).toBeNull();
});

test("a file that doesn't save says why", async () => {
  vi.mocked(downloadLog).mockResolvedValue({ ok: false, error: "The file didn't save: the disk is full" });
  render(tabs());
  await download();
  expect(screen.getByRole("alert").textContent).toContain("the disk is full");
  expect(screen.queryByRole("status")).toBeNull();
});
