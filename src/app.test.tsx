// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test } from "vitest";
import { openForTest } from "@test/open";
import { App } from "./app";
import { loadBank, saveBank } from "./data/bank";
import { saveSettings } from "./data/settings";
import { addFolder } from "./data/tools";

// Today waits for its fonts before it places captions, and happy-dom has no fonts to wait for.
beforeAll(() => void Object.defineProperty(document, "fonts", { value: { ready: Promise.resolve() } }));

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

test("the guide on Today asks how you get paid and for a tool, and not for what was just settled", async () => {
  await openForTest({ empty: true });
  render(<App />);
  await userEvent.type(await screen.findByLabelText("Usual rate an hour"), "110");
  await userEvent.type(screen.getByLabelText("Name"), "Harbor Dental");
  await userEvent.click(screen.getByRole("button", { name: "Start my day" }));
  expect(await screen.findByRole("link", { name: "Say how you get paid" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Connect a tool" }).getAttribute("href")).toBe("#/settings/tools");
  expect(screen.getByRole("link", { name: "Add your address" })).toBeTruthy();
  for (const settled of ["Set your rate and address", "Add a client", "Add a project"]) {
    expect(screen.queryByRole("link", { name: settled })).toBeNull();
  }
});

test("the guide ticks how you get paid and a tool once they are there", async () => {
  const { store } = await openForTest({ empty: true });
  await store.write(async (tx) => {
    await saveSettings(tx, { started: true });
    await saveBank(tx, { ...(await loadBank(tx)), country: "DE", accountNumber: "DE89370400440532013000" });
    await addFolder(tx, { path: "/work/orders-form", name: "orders-form" });
  });
  render(<App />);
  expect(await screen.findByRole("link", { name: "Set your rate and address" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Say how you get paid" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Connect a tool" })).toBeNull();
});

test("the tools and the copies are reached from Settings", async () => {
  await openForTest();
  window.location.hash = "#/settings";
  render(<App />);
  const link = await screen.findByRole("link", { name: "Connect your tools" });
  expect(link.getAttribute("href")).toBe("#/settings/tools");
  expect(screen.getByRole("link", { name: "See your copies" }).getAttribute("href")).toBe("#/settings/backups");
});
