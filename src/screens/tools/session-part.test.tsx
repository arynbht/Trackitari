// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { afterEach, expect, test, vi } from "vitest";
import { calendars } from "@/data/schema";
import { loadSettings, saveSettings } from "@/data/settings";
import type { Native } from "@/native/native";
import { fillDay } from "@/work/fill-day";
import { readMeetings } from "@/work/read-calendar";
import { SessionPart } from "./session-part";

afterEach(cleanup);

async function show({ on = true, ...own }: { on?: boolean } & Partial<Native> = {}) {
  const native = await openForTest(own);
  await native.store.write(async (tx) => {
    await saveSettings(tx, { claudeCode: on });
    // Reading one needs a worker, which the test's window hasn't got.
    await tx.delete(calendars);
  });
  render(<SessionPart />);
  return { native, user: userEvent.setup() };
}

const isOn = (native: Native) => native.store.read(async (tx) => (await loadSettings(tx)).claudeCode);
const saveClaudeCodeOn = (native: Native) => native.store.write((tx) => saveSettings(tx, { claudeCode: true }));
const button = (name: string) => screen.findByRole("button", { name });

test("it says that only times and folders are read", async () => {
  await show();
  await button("Turn off");
  expect(screen.getByRole("region", { name: "Claude Code" }).textContent).toContain(
    "Reads when each session ran and in which folder. Never what was said in it.",
  );
});

test("it can be turned off", async () => {
  const { native, user } = await show();
  await user.click(await button("Turn off"));
  await button("Turn on");
  expect(screen.getByText("Off")).toBeTruthy();
  expect(await isOn(native)).toBe(false);
  expect(native.sessions).not.toHaveBeenCalled();
});

test("turning it on fills in the day at once", async () => {
  const { native, user } = await show({ on: false });
  await user.click(await button("Turn on"));
  await button("Turn off");
  expect(screen.getByText("On")).toBeTruthy();
  expect(await isOn(native)).toBe(true);
  await vi.waitFor(() => expect(native.sessions).toHaveBeenCalled());
});

test("it is read at once even when the day was already being filled in", async () => {
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  const { native, user } = await show({ on: false, commits: vi.fn(async () => held.then(() => [])) });
  const earlier = fillDay(native, readMeetings);
  await vi.waitFor(() => expect(native.commits).toHaveBeenCalled());
  await user.click(await button("Turn on"));
  await button("Turn off");
  finish();
  await earlier;
  await vi.waitFor(() => expect(native.sessions).toHaveBeenCalled());
});

test("when it isn't on this computer the row says so and offers no button", async () => {
  await show({ on: false, tools: vi.fn(async () => ({ git: true, claudeCode: false })) });
  expect(await screen.findByText("Not on this computer")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

test("when the computer can't be asked it says so", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await show({ tools: vi.fn(async () => Promise.reject(new Error("os error 5"))) });
  expect((await screen.findByRole("alert")).textContent).toBe("Claude Code couldn't be looked for. Try again.");
});

test("when the sessions couldn't be read the row says why, until it is turned off", async () => {
  const { native, user } = await show();
  await native.store.write((tx) => saveSettings(tx, { claudeCodeProblem: "Claude Code's sessions couldn't be read." }));
  await user.click(await button("Turn off"));
  await button("Turn on");
  expect(screen.queryByText("Claude Code's sessions couldn't be read.")).toBeNull();
  await saveClaudeCodeOn(native);
  cleanup();
  render(<SessionPart />);
  expect(await screen.findByText("Claude Code's sessions couldn't be read.")).toBeTruthy();
});
