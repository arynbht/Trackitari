// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test } from "vitest";
import { openForTest } from "@test/open";
import { App } from "./app";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

test("someone new is welcomed once, and then sees their day", async () => {
  await openForTest({ empty: true });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Start my day" }));
  expect(await screen.findByRole("navigation", { name: "Main" })).toBeTruthy();
});

test("the tools and the copies are reached from Settings", async () => {
  await openForTest();
  window.location.hash = "#/settings";
  render(<App />);
  const link = await screen.findByRole("link", { name: "Connect your tools" });
  expect(link.getAttribute("href")).toBe("#/settings/tools");
  expect(screen.getByRole("link", { name: "See your copies" }).getAttribute("href")).toBe("#/settings/backups");
});
