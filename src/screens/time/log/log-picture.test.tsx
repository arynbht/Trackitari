// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { chosenOn, pictureStart, pictureWeeks } from "@/domain/log-picture";
import { readView } from "@/domain/log-view";
import { go } from "@/ui/route";
import { LogPicture } from "./log-picture";

vi.mock("@/ui/route", () => ({ go: vi.fn() }));
const push = vi.mocked(go);

const TODAY = "2026-12-09";
const START = pictureStart(null, TODAY);

let width = 910;
beforeEach(() => {
  vi.useFakeTimers();
  width = 910;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, width, 100));
  HTMLElement.prototype.setPointerCapture = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  push.mockClear();
});

const show = (params = {}) => {
  const view = readView(params, TODAY);
  render(
    <LogPicture
      weeks={pictureWeeks([], START)}
      start={START}
      today={TODAY}
      view={view}
      chosen={chosenOn(view, START)}
    />,
  );
  return screen.getByRole("slider", { name: "First day shown" }).closest("div")?.parentElement as HTMLElement;
};
const drag = (area: HTMLElement, from: number, to: number) => {
  fireEvent.pointerDown(area, { clientX: from, button: 0, pointerId: 1 });
  fireEvent.pointerMove(area, { clientX: to, pointerId: 1 });
  fireEvent.pointerUp(area, { clientX: to, pointerId: 1 });
};
const asked = () => new URL(String(push.mock.calls[0]?.[0]), "http://x").searchParams;

test("a drag chooses the days it went over, and keeps the other filters", () => {
  drag(show({ find: "email" }), 5, 95);
  expect(Object.fromEntries(asked())).toEqual({ find: "email", from: "2026-09-14", to: "2026-09-23" });
});

test("on a narrow screen a drag chooses whole weeks", () => {
  width = 380;
  drag(show(), 2, 40);
  expect(Object.fromEntries(asked())).toEqual({ from: "2026-09-14", to: "2026-09-27" });
});

test("a press chooses the week under it", () => {
  drag(show(), 100, 100);
  expect(Object.fromEntries(asked())).toEqual({ from: "2026-09-21", to: "2026-09-27" });
});

test("the arrow keys move one edge, and the page waits until they rest", () => {
  show({ from: "2026-10-05", to: "2026-10-11" });
  const first = screen.getByRole("slider", { name: "First day shown" });
  fireEvent.keyDown(first, { key: "ArrowLeft" });
  fireEvent.keyDown(first, { key: "PageDown" });
  expect(first.getAttribute("aria-valuetext")).toBe("Sunday, September 27");
  expect(push).not.toHaveBeenCalled();
  vi.advanceTimersByTime(600);
  expect(push).toHaveBeenCalledTimes(1);
  expect(Object.fromEntries(asked())).toEqual({ from: "2026-09-27", to: "2026-10-11" });
});
