// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { asc } from "drizzle-orm";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { activity, business, calendars, clients, folders, projects } from "@/data/schema";
import { addCalendar, addFolder, assignFolder } from "@/data/tools";
import type { Meeting } from "@/domain/calendar";
import type { Native } from "@/native/native";
import { SAMPLE_NOW } from "@/sample/fill";
import { ME, only } from "@test/at-work";
import { openForTest } from "@test/open";
import { App } from "../app";
import { fillDay } from "./fill-day";
import { readMeetings } from "./read-calendar";

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ADDRESS = "https://calendar.example/private-k3y/basic.ics";
const daysFromNow = (days: number) => new Date(SAMPLE_NOW.getTime() + days * 86_400_000);
const commit = (hash: string) => ({ hash, at: daysFromNow(-1).getTime(), title: "Hold a slot" });
const call: Meeting = {
  id: "one",
  title: "Call with Harbor",
  start: daysFromNow(-2),
  end: new Date(daysFromNow(-2).getTime() + 30 * 60_000),
};
const oneCall = async () => [call];
const nothing = async () => [];

/** A business with one client, Harbor, a folder of its work, one nobody has said about, one that is private. */
async function installed(own: Partial<Native> = {}, claudeCode = true) {
  const native = await openForTest({ empty: true, ...own });
  await native.store.write(async (tx) => {
    await tx.update(business).set({ started: true, claudeCode });
    const client = only(await tx.insert(clients).values({ name: "Harbor", rateCents: 10_000 }).returning());
    const project = only(await tx.insert(projects).values({ clientId: client.id, name: "Booking" }).returning());
    const booking = await addFolder(tx, { path: "/work/booking", name: "booking" });
    await assignFolder(tx, ME, booking, { projectId: project.id }, SAMPLE_NOW);
    await addFolder(tx, { path: "/work/new", name: "new" });
    const own = await addFolder(tx, { path: "/work/own", name: "own" });
    await assignFolder(tx, ME, own, "none", SAMPLE_NOW);
    await addCalendar(tx, { name: "Work", address: ADDRESS });
  });
  return native;
}

const seen = (native: Native) =>
  native.store.read((tx) => tx.select().from(activity).orderBy(asc(activity.externalId)));

const folderNamed = async (native: Native, name: string) =>
  (await native.store.read((tx) => tx.select().from(folders))).find((folder) => folder.name === name);

const theCalendar = async (native: Native) => only(await native.store.read((tx) => tx.select().from(calendars)));

const claudeCodeProblem = async (native: Native) =>
  only(await native.store.read((tx) => tx.select().from(business))).claudeCodeProblem;

describe("reading the tools", () => {
  test("every folder, Claude Code and each calendar are read from two weeks back, and kept", async () => {
    const native = await installed({
      commits: vi.fn(async (path: string) => [commit(path)]),
      sessions: vi.fn(async () => [{ folder: "/work/booking", at: daysFromNow(-1).getTime() }]),
    });
    const meetings = vi.fn(oneCall);
    expect(await fillDay(native, meetings)).toBe(true);
    const since = daysFromNow(-14);
    expect(vi.mocked(native.commits).mock.calls).toEqual([
      ["/work/booking", since],
      ["/work/new", since],
    ]);
    expect(native.sessions).toHaveBeenCalledWith(since);
    expect(native.calendar).toHaveBeenCalledWith(ADDRESS);
    expect(meetings).toHaveBeenCalledWith(expect.any(String), since, daysFromNow(7), "UTC");
    expect((await seen(native)).map((row) => row.source).sort()).toEqual([
      "calendar",
      "claude_code",
      "commits",
      "commits",
    ]);
    expect((await folderNamed(native, "booking"))?.readAt).toEqual(SAMPLE_NOW);
    expect((await theCalendar(native)).readAt).toEqual(SAMPLE_NOW);
    expect(await fillDay(native, meetings)).toBe(false);
  });

  test("Claude Code is left alone when it is off", async () => {
    const native = await installed({}, false);
    await fillDay(native, nothing);
    expect(native.sessions).not.toHaveBeenCalled();
  });

  test("a second call while one runs waits for it and reads nothing twice", async () => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => (finish = resolve));
    const native = await installed({ commits: vi.fn(async (path: string) => held.then(() => [commit(path)])) });
    const first = fillDay(native, nothing);
    const second = fillDay(native, nothing);
    let done = false;
    void second.then(() => (done = true));
    await vi.waitFor(() => expect(native.commits).toHaveBeenCalled());
    expect(done).toBe(false);
    finish();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(native.commits).toHaveBeenCalledTimes(2);
    expect(native.calendar).toHaveBeenCalledTimes(1);
  });

  test("the screens can save while git, the sessions and the calendar are being read", async () => {
    const native = await installed();
    const save = () => native.store.write(async () => undefined);
    native.commits = async () => save().then(() => []);
    native.sessions = async () => save().then(() => []);
    native.calendar = async () => save().then(() => "");
    await fillDay(native, async () => save().then(() => []));
    expect((await theCalendar(native)).problem).toBe("");
  });
});

describe("when one can't be read", () => {
  test("the rest are still read, and it says why until it works again", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    const native = await installed({
      commits: vi.fn(async (path: string) => {
        if (broken && path === "/work/booking") throw new Error("That folder has moved.");
        return [commit(path)];
      }),
      sessions: vi.fn(async () => {
        if (broken) throw new Error("no such directory");
        return [];
      }),
    });
    expect(await fillDay(native, oneCall)).toBe(true);
    expect(await folderNamed(native, "booking")).toMatchObject({ problem: "That folder has moved.", readAt: null });
    expect(await folderNamed(native, "new")).toMatchObject({ problem: "", readAt: SAMPLE_NOW });
    expect((await theCalendar(native)).readAt).toEqual(SAMPLE_NOW);
    expect(log).toHaveBeenCalledWith(new Error("no such directory"));
    expect(await claudeCodeProblem(native)).toBe("Claude Code's sessions couldn't be read.");
    expect(await fillDay(native, oneCall)).toBe(false);
    broken = false;
    expect(await fillDay(native, oneCall)).toBe(true);
    expect(await claudeCodeProblem(native)).toBe("");
    expect(await folderNamed(native, "booking")).toMatchObject({ problem: "", readAt: SAMPLE_NOW });
  });

  test("a folder that fails for an unknown reason still says so in a sentence", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const native = await installed({ commits: vi.fn(async () => Promise.reject(new Error("os error 5"))) });
    await fillDay(native, nothing);
    expect((await folderNamed(native, "new"))?.problem).toBe("This folder couldn't be read.");
  });

  test("a calendar's address is never in its problem or the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const said of [
      `Couldn't fetch ${ADDRESS}.`,
      "Nothing is at /private-k3y/basic.ics.",
      `bad line in ${ADDRESS}`,
    ]) {
      const native = await installed({ calendar: vi.fn(async () => Promise.reject(new Error(said))) });
      await fillDay(native, nothing);
      expect((await theCalendar(native)).problem).toBe("This calendar couldn't be read.");
    }
    expect(log).toHaveBeenCalled();
    expect(log.mock.calls.join(" ")).not.toContain("private-k3y");
  });

  test("the screens read again when one stops working and when it works again, with nothing new kept", async () => {
    const native = await installed({ sessions: vi.fn(async () => Promise.reject(new Error("It took too long."))) });
    await fillDay(native, nothing);
    expect(await claudeCodeProblem(native)).toBe("It took too long.");
    expect(await fillDay(native, nothing)).toBe(false);
    native.sessions = async () => [];
    expect(await fillDay(native, nothing)).toBe(true);
    native.commits = async () => Promise.reject(new Error("That folder didn't answer."));
    expect(await fillDay(native, nothing)).toBe(true);
    expect(await fillDay(native, nothing)).toBe(false);
  });

  test("a calendar keeps its reason and the time it last worked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const native = await installed();
    await fillDay(native, oneCall);
    native.now = () => daysFromNow(1);
    native.calendar = async () => Promise.reject(new Error("The calendar service didn't answer."));
    await fillDay(native, oneCall);
    expect(await theCalendar(native)).toMatchObject({
      problem: "The calendar service didn't answer.",
      readAt: SAMPLE_NOW,
    });
    expect(await seen(native)).toHaveLength(1);
  });
});

describe("working out a calendar", () => {
  test("one that never finishes is stopped after ten seconds", async () => {
    const stopped = vi.fn();
    vi.stubGlobal(
      "Worker",
      class {
        postMessage() {}
        terminate = stopped;
      },
    );
    vi.useFakeTimers();
    const answer = expect(readMeetings("", daysFromNow(-14), daysFromNow(7), "UTC")).rejects.toThrow("too long");
    await vi.advanceTimersByTimeAsync(9_999);
    expect(stopped).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await answer;
    expect(stopped).toHaveBeenCalled();
  });
});

describe("in the app", () => {
  /** A window open on the clients, and a way to send the tick the installed app sends. */
  async function watching(own: Partial<Native> = {}) {
    let tick = () => {};
    let hashes = ["a1"];
    const native = await installed(
      {
        commits: vi.fn(async (path: string) => (path === "/work/new" ? hashes.map(commit) : [])),
        onTick: (work) => {
          tick = work;
          return () => {};
        },
        ...own,
      },
      false,
    );
    window.location.hash = "#/clients";
    // A calendar needs a worker, which the test's window hasn't got.
    await native.store.write((tx) => tx.delete(calendars));
    render(createElement(App));
    return {
      native,
      tick: () => tick(),
      commitAgain: () => (hashes = [...hashes, "b2"]),
    };
  }

  const rename = (native: Native, name: string) => native.store.write((tx) => tx.update(clients).set({ name }));

  test("the tools are read as it starts and on every tick, and screens read again for something new", async () => {
    const { native, tick, commitAgain } = await watching();
    await vi.waitFor(async () => expect(await seen(native)).toHaveLength(1));
    await screen.findAllByText(/Harbor/);
    // Saved behind the screen's back, so it shows only if the screen reads again.
    await rename(native, "Renamed");
    tick();
    await vi.waitFor(() => expect(native.commits).toHaveBeenCalledTimes(4));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText(/Renamed/)).toBeNull();
    commitAgain();
    tick();
    expect((await screen.findAllByText(/Renamed/)).length).toBeGreaterThan(0);
  });

  test("the sample's tools are never read", async () => {
    const { native, tick } = await watching({ sample: true });
    await screen.findByRole("navigation", { name: "Main" });
    tick();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(native.commits).not.toHaveBeenCalled();
  });
});
