// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Teammate } from "@/server/team";
import { approve, createInvite, endInvite, remove, reopen, setRole } from "./actions";
import { TeamList } from "./team-list";

vi.mock("./actions", () => {
  const done = () => vi.fn(async () => ({ ok: true, data: undefined }));
  return {
    createInvite: vi.fn(async () => ({ ok: true, data: "https://app.example/join/abc123" })),
    endInvite: done(),
    setRole: done(),
    remove: done(),
    approve: done(),
    reopen: done(),
  };
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const jordan: Teammate = {
  userId: "u1",
  name: "Jordan Pike",
  role: "owner",
  minutes: 0,
  waitingMinutes: 0,
  approved: false,
  canReopen: false,
};
const sam: Teammate = {
  ...jordan,
  userId: "u2",
  name: "Sam Whitlow",
  role: "member",
  minutes: 2295,
  waitingMinutes: 2295,
};

type Props = Partial<Parameters<typeof TeamList>[0]>;
const show = (props: Props = {}) =>
  render(<TeamList people={[jordan, sam]} invites={[]} me="u1" myRole="owner" monday="2026-12-07" {...props} />);

const rowOf = (name: string) => within(screen.getByText(name).closest("li")!);

describe("the team page", () => {
  test("shows each person's name, role and hours this week", () => {
    show();
    const row = rowOf("Sam Whitlow");
    expect((row.getByLabelText("Role of Sam Whitlow") as HTMLSelectElement).value).toBe("member");
    expect(screen.getByText("Sam Whitlow").closest("li")!.textContent).toContain("38:15 this week");
  });

  test("offers approval only where there is something to approve", async () => {
    show();
    expect(rowOf("Jordan Pike").queryByRole("button", { name: /approve/i })).toBeNull();
    fireEvent.click(rowOf("Sam Whitlow").getByRole("button", { name: "Approve 38:15" }));
    await vi.waitFor(() => expect(approve).toHaveBeenCalledWith({ userId: "u2", monday: "2026-12-07" }));
  });

  test("an approved week says so and can be reopened", async () => {
    show({ people: [{ ...sam, waitingMinutes: 0, approved: true, canReopen: true }] });
    const row = rowOf("Sam Whitlow");
    expect(row.getByText("Approved")).toBeTruthy();
    expect(row.queryByRole("button", { name: /^Approve/ })).toBeNull();
    fireEvent.click(row.getByRole("button", { name: "Reopen week" }));
    await vi.waitFor(() => expect(reopen).toHaveBeenCalledWith({ userId: "u2", monday: "2026-12-07" }));
  });

  test("shows the invite link once, with a way to copy it", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Invite someone" }));
    fireEvent.change(screen.getByLabelText("Their email"), { target: { value: "lee@example.com" } });
    fireEvent.change(screen.getByLabelText("Their role"), { target: { value: "manager" } });
    fireEvent.click(screen.getByRole("button", { name: "Make invite link" }));

    expect(await screen.findByText("Send this to them. It works for 7 days.")).toBeTruthy();
    expect(createInvite).toHaveBeenCalledWith({ email: "lee@example.com", role: "manager" });
    const link = screen.getByLabelText("Invite link") as HTMLInputElement;
    expect(link.value).toBe("https://app.example/join/abc123");
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("https://app.example/join/abc123");
    expect(await screen.findByText("Copied")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Invite someone" }));
    expect(screen.queryByLabelText("Invite link")).toBeNull();
    vi.unstubAllGlobals();
  });

  test("says how to copy the link when the browser won't", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("no"))) } });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Invite someone" }));
    fireEvent.click(screen.getByRole("button", { name: "Make invite link" }));
    fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Select the link and copy it yourself.");
    vi.unstubAllGlobals();
  });

  test("lists who is invited, and an invite can be cancelled", async () => {
    show({ invites: [{ id: "i1", email: "lee@example.com", role: "member", expiresOn: "2026-12-16" }] });
    const row = rowOf("lee@example.com");
    expect(screen.getByText("lee@example.com").closest("li")!.textContent).toContain("Link works until Dec 16");
    fireEvent.click(row.getByRole("button", { name: "Cancel invite" }));
    await vi.waitFor(() => expect(endInvite).toHaveBeenCalledWith({ id: "i1" }));
  });

  test("an owner changes a role", async () => {
    show();
    fireEvent.change(screen.getByLabelText("Role of Sam Whitlow"), { target: { value: "manager" } });
    await vi.waitFor(() => expect(setRole).toHaveBeenCalledWith({ userId: "u2", role: "manager" }));
  });

  test("asks before removing someone", async () => {
    show();
    fireEvent.click(rowOf("Sam Whitlow").getByRole("button", { name: "Remove" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Sam Whitlow" }));
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith({ userId: "u2" }));
  });

  test("shows the database's words when the last owner is changed", async () => {
    vi.mocked(setRole).mockResolvedValueOnce({ ok: false, error: "A workspace needs at least one owner." });
    show();
    fireEvent.change(screen.getByLabelText("Role of Jordan Pike"), { target: { value: "member" } });
    expect((await screen.findByRole("alert")).textContent).toBe("A workspace needs at least one owner.");
  });

  test("a manager approves, but invites, changes and removes nobody", () => {
    show({ myRole: "manager", me: "u3" });
    expect(screen.getByRole("button", { name: "Approve 38:15" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /invite|remove/i })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  test("a member sees names and roles, their own hours, and nothing to press", () => {
    show({ myRole: "member", me: "u2", people: [{ ...jordan, minutes: null }, sam] });
    expect(screen.getByText("Jordan Pike").closest("li")!.textContent).not.toContain("this week");
    expect(screen.getByText("Sam Whitlow").closest("li")!.textContent).toContain("38:15 this week");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  test("pay and hours show only when the page was given them, which it is for owners and managers", () => {
    show({ terms: { u2: { contractor: true, payCents: 5500, weekMinutes: 1200 } } });
    expect(rowOf("Sam Whitlow").getByText("Contractor, $55 an hour, 20 hours a week")).toBeTruthy();
    expect(rowOf("Jordan Pike").getByText("Pay and hours not set")).toBeTruthy();
    fireEvent.click(rowOf("Sam Whitlow").getByRole("button", { name: "Pay and hours" }));
    expect(screen.getByRole("heading", { name: "Pay and hours of Sam Whitlow" })).toBeTruthy();

    cleanup();
    show({ myRole: "member" });
    expect(screen.queryByRole("button", { name: "Pay and hours" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/an hour|Pay and hours/);
  });
});
