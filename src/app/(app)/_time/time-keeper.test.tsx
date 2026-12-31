// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { saveEntry, sendKept } from "./actions";
import { useAddTime } from "./add-time";
import { keep, keptFor, type KeptTime } from "./kept-time";
import { TimeKeeper } from "./time-keeper";

vi.mock("./actions", () => ({
  projectChoices: vi.fn(async () => []),
  saveEntry: vi.fn(),
  sendKept: vi.fn(),
  removeEntry: vi.fn(),
  start: vi.fn(),
}));

const ME = { userId: "me", workspaceId: "here", workspaceName: "Pike Software" };
const ENTRY = { projectId: "p", date: "2026-12-09", start: null, minutes: 45, note: "Train", taskId: null };
const kept = (over: Partial<KeptTime> = {}): KeptTime => ({
  ...ME,
  id: "one",
  clientName: "Harbor Dental",
  entry: ENTRY,
  problem: null,
  ...over,
});

let online = true;
beforeEach(() => {
  online = true;
  localStorage.clear();
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.mocked(sendKept).mockResolvedValue({ ok: true, data: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function AddButton() {
  const { addTime } = useAddTime();
  return (
    <button type="button" onClick={() => void addTime({ id: "one", clientName: "Harbor Dental", entry: ENTRY })}>
      Add
    </button>
  );
}

const show = (owner = ME) => {
  render(
    <TimeKeeper owner={owner} projects={[]}>
      <AddButton />
      <form method="post" action="/sign-out">
        <button type="submit">Sign out</button>
        <button type="submit" name="where" value="elsewhere">
          Sign out my other devices
        </button>
      </form>
    </TimeKeeper>,
  );
  return userEvent.setup();
};
const strip = () => screen.getByRole("status").textContent;

test("time added with no connection is kept, says so, and is sent once when it is back", async () => {
  online = false;
  vi.mocked(saveEntry).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const user = show();
  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(strip()).toContain("0:45 for Harbor Dental on Dec 9 is kept on this device"));
  expect(sendKept).not.toHaveBeenCalled();
  expect(vi.mocked(saveEntry).mock.calls[0]?.[0]).toMatchObject({ owner: { userId: "me", workspaceId: "here" } });

  online = true;
  act(() => void window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(strip()).toContain("The 0:45 kept on this device is logged now."));
  expect(sendKept).toHaveBeenCalledTimes(1);
  expect(sendKept).toHaveBeenCalledWith({ ...ENTRY, newId: "one", userId: "me", workspaceId: "here" });
  expect(keptFor("me")).toEqual([]);
});

test("what the server refuses is shown with its reason, and stays until the person decides", async () => {
  keep(kept());
  vi.mocked(sendKept).mockResolvedValue({ ok: false, error: "You already have Northline from 9:00 to 10:00." });
  const user = show();
  await waitFor(() => expect(strip()).toContain("wasn't logged. You already have Northline"));
  expect(keptFor("me")).toHaveLength(1);

  await user.click(screen.getByRole("button", { name: "Change it" }));
  expect(screen.getByLabelText("What you did")).toHaveProperty("value", "Train");
  await user.click(screen.getByRole("button", { name: "Throw it away" }));
  expect(keptFor("me")).toEqual([]);
});

test("someone else's time is neither shown nor sent", async () => {
  keep(kept({ userId: "someone-else" }));
  show();
  await act(() => new Promise((done) => setTimeout(done, 30)));
  expect(strip()).toBe("");
  expect(sendKept).not.toHaveBeenCalled();
  expect(keptFor("someone-else")).toHaveLength(1);
});

test("time for another workspace waits until that one is open", async () => {
  keep(kept({ workspaceId: "there", workspaceName: "Side work" }));
  show();
  await act(() => new Promise((done) => setTimeout(done, 30)));
  expect(strip()).toContain("It is sent when you open Side work.");
  expect(sendKept).not.toHaveBeenCalled();
});

test("time the server says isn't theirs stays kept", async () => {
  keep(kept());
  vi.mocked(sendKept).mockResolvedValue({ ok: true, data: false });
  show();
  await waitFor(() => expect(sendKept).toHaveBeenCalled());
  expect(keptFor("me")).toHaveLength(1);
});

test("signing out other devices leaves what this one keeps", async () => {
  online = false;
  keep(kept());
  const user = show();
  const sent = vi.fn((event: Event) => event.preventDefault());
  document.addEventListener("submit", sent);
  await user.click(screen.getByRole("button", { name: "Sign out my other devices" }));
  document.removeEventListener("submit", sent);
  expect(sent).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Some time isn't logged yet")).toBeNull();
  expect(keptFor("me")).toHaveLength(1);
});

test("signing out asks first, then clears what is kept", async () => {
  online = false;
  keep(kept());
  const user = show();
  const left = vi.fn((event: Event) => event.preventDefault());
  document.addEventListener("submit", left);
  await user.click(screen.getByRole("button", { name: "Sign out" }));
  expect(screen.getByRole("dialog", { name: "Some time isn't logged yet" })).toBeTruthy();
  expect(keptFor("me")).toHaveLength(1);

  left.mockClear();
  await user.click(screen.getByRole("button", { name: "Delete it and sign out" }));
  expect(keptFor("me")).toEqual([]);
  expect(left).toHaveBeenCalledTimes(1);
  document.removeEventListener("submit", left);
});
