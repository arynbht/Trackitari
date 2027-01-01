// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { activity, calendars } from "@/data/schema";
import { meetingsIn } from "@/domain/calendar";
import type { Native } from "@/native/native";
import type { CalendarJob } from "@/work/calendar-worker";
import { fillDay } from "@/work/fill-day";
import { readMeetings } from "@/work/read-calendar";
import { CalendarPart } from "./calendar-part";

/** The test's window has no workers, so the same work is done in the window. */
class InlineWorker {
  onmessage: (message: { data: unknown }) => void = () => {};
  onerror: (event: Event) => void = () => {};
  postMessage({ ics, from, to, timezone }: CalendarJob) {
    queueMicrotask(() => {
      try {
        this.onmessage({ data: meetingsIn(ics, from, to, timezone) });
      } catch {
        this.onerror(new Event("error", { cancelable: true }));
      }
    });
  }
  terminate() {}
}

beforeEach(() => void vi.stubGlobal("Worker", InlineWorker));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ADDRESS = "https://calendar.example/private-k3y/basic.ics";
const CALL = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:call",
  "DTSTART:20261208T150000Z",
  "DTEND:20261208T153000Z",
  "SUMMARY:Call with Harbor",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

async function show(own: Partial<Native> = {}) {
  const native = await openForTest(own);
  render(<CalendarPart />);
  await screen.findByText("Work calendar");
  return { native, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

const press = (user: User, name: string) => user.click(screen.getByRole("button", { name }));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const kept = (native: Native) => native.store.read((tx) => tx.select().from(calendars));
const names = async (native: Native) => (await kept(native)).map((calendar) => calendar.name).sort();
const rowOf = (name: string) => screen.getByText(name).closest("li")!;

async function add(user: User, name: string, address: string) {
  await press(user, "Add another calendar");
  if (name) await user.type(field("Name"), name);
  if (address) await user.type(field("Address"), address);
  await press(user, "Add calendar");
}

const problem = async () => (await within(screen.getByRole("dialog")).findByRole("alert")).textContent;

test("a row says when the calendar was last read, and never its address", async () => {
  await show();
  expect(rowOf("Work calendar").textContent).toContain("Read 4 minutes ago.");
  expect(document.body.innerHTML).not.toContain("made-up");
});

test("a row says what went wrong instead", async () => {
  const native = await openForTest();
  await native.store.write((tx) => tx.update(calendars).set({ problem: "The calendar service didn't answer." }));
  render(<CalendarPart />);
  await screen.findByText("The calendar service didn't answer.");
  expect(rowOf("Work calendar").textContent).not.toContain("ago");
});

test("the window says where each service shows the address", async () => {
  const { user } = await show();
  await press(user, "Add another calendar");
  const said = screen.getByRole("dialog", { name: "Add a calendar" }).textContent;
  for (const service of ["Google", "Outlook", "Apple"]) expect(said).toContain(service);
});

test("a calendar that can be read is kept, and fills in the day at once", async () => {
  const { native, user } = await show({ calendar: vi.fn(async () => CALL) });
  await add(user, "Home", ADDRESS.replace("https", "webcal"));
  await screen.findByText("Home");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(native.calendar).toHaveBeenNthCalledWith(1, ADDRESS);
  await vi.waitFor(() => expect(rowOf("Home").textContent).toContain("Read just now."));
  const seen = await native.store.read((tx) => tx.select().from(activity));
  expect(seen.map((row) => row.title)).toContain("Call with Harbor");
  // Once to see that it can be read, and once to fill in the day. Services turn away one who asks too often.
  expect(vi.mocked(native.calendar).mock.calls.filter(([address]) => address === ADDRESS)).toHaveLength(2);
});

test("it is read at once even when the day was already being filled in", async () => {
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  const { native, user } = await show({ commits: vi.fn(async () => held.then(() => [])) });
  const earlier = fillDay(native, readMeetings);
  await vi.waitFor(() => expect(native.commits).toHaveBeenCalled());
  await add(user, "Home", ADDRESS);
  await screen.findByText("Home");
  finish();
  await earlier;
  await vi.waitFor(() => expect(rowOf("Home").textContent).toContain("Read just now."));
});

test("one that can't be fetched is not kept, says why, and what was typed stays", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const calendar = vi.fn().mockRejectedValue("The calendar service didn't answer.");
  const { native, user } = await show({ calendar });
  await add(user, "Home", ADDRESS);
  expect(await problem()).toBe("The calendar service didn't answer.");
  expect(field("Name").value).toBe("Home");
  expect(field("Address").value).toBe(ADDRESS);
  expect(await names(native)).toEqual(["Work calendar"]);
});

test("the address is never in a message or the log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const calendar = vi.fn<Native["calendar"]>();
  const { user } = await show({ calendar });
  await press(user, "Add another calendar");
  await user.type(field("Name"), "Home");
  await user.type(field("Address"), ADDRESS);
  for (const said of [`Couldn't fetch ${ADDRESS}.`, "Nothing is at /private-k3y/basic.ics.", "No private-k3y here."]) {
    calendar.mockRejectedValueOnce(said);
    await press(user, "Add calendar");
    expect(await problem()).toBe("This calendar couldn't be read. Check that you copied the whole address.");
  }
  expect(log.mock.calls.join(" ")).not.toContain("private-k3y");
});

test("a save that fails doesn't put the address in a message or the log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { native, user } = await show();
  await native.store.write(async (tx) => {
    await tx.run(sql`create trigger no_room before insert on calendars begin select raise(abort, 'no room'); end`);
  });
  await add(user, "Home", ADDRESS);
  expect(await problem()).not.toContain("private-k3y");
  expect(log).toHaveBeenCalled();
  expect(log.mock.calls.map((call) => call.map(String).join(" ")).join(" ")).not.toContain("private-k3y");
});

test("something that isn't a calendar is not kept", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { native, user } = await show({ calendar: vi.fn(async () => "<html>Sign in</html>") });
  await add(user, "Home", ADDRESS);
  expect(await problem()).toBe("This calendar's meetings couldn't be worked out.");
  expect(await names(native)).toEqual(["Work calendar"]);
});

test.each([
  ["", ADDRESS, "Give the calendar a name."],
  ["Home", "calendar.example", "Paste the whole address, starting with https:// or webcal://."],
  ["Again", "https://calendar.google.com/calendar/ical/made-up/basic.ics", "You already added that calendar."],
])("what can't be kept is said before anything is fetched: %s %s", async (name, address, said) => {
  const { native, user } = await show();
  await add(user, name, address);
  expect(await problem()).toBe(said);
  expect(native.calendar).not.toHaveBeenCalled();
});

test("closing the window while it is being read keeps nothing", async () => {
  let answer: (ics: string) => void = () => {};
  const calendar = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)));
  const { native, user } = await show({ calendar });
  await add(user, "Home", ADDRESS);
  await vi.waitFor(() => expect(calendar).toHaveBeenCalled());
  await press(user, "Close");
  answer(CALL);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await names(native)).toEqual(["Work calendar"]);
});

test("removing asks once more", async () => {
  const { native, user } = await show();
  await press(user, "Remove Work calendar");
  await press(user, "Keep it");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await names(native)).toEqual(["Work calendar"]);
  await press(user, "Remove Work calendar");
  expect(screen.getByRole("dialog").textContent).toContain("Work calendar");
  await press(user, "Remove calendar");
  await screen.findByText("No calendar yet");
  expect(await names(native)).toEqual([]);
  expect(screen.getByRole("button", { name: "Add a calendar" })).toBeTruthy();
});
