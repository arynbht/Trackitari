import { createHmac, generateKeyPairSync } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { first, ownerOf, refusal, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { activityEvents, memberships, profiles, repos, suggestions } from "@/db/schema";
import { feedAddress, meetingsAround, takeMeetings } from "./calendar";
import { addDevice, removeDevice, takeSigns } from "./devices";
import { appToken, commitsSince, isFromGitHub, readGone, readPush } from "./github/api";
import { connectRepos, disconnectRepos, takePush } from "./github/sync";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const NOW = new Date("2026-12-09T18:00:00Z");
const at = (time: string) => new Date(`2026-12-09T${time}:00Z`);
let installations = 0;

/** A workspace whose owner is "robin" on GitHub, with one repository connected. */
async function setUp({ connect = true } = {}) {
  const ws = await d.workspace("Harbor Dental");
  const member = ownerOf(ws);
  const installationId = ++installations;
  const fullName = `pike/repo-${installationId}`;
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  await run((tx) => tx.update(profiles).set({ githubLogin: "Robin" }).where(eq(profiles.id, ws.owner)));
  await run((tx) => tx.insert(repos).values({ workspaceId: ws.id, projectId: ws.projectId, fullName }));
  const repo = { fullName, installationId };
  if (connect) await d.asServer((tx) => connectRepos(tx, ws.id, [repo]));
  const mine = <T extends { workspaceId: string }>(rows: T[]) => rows.filter((row) => row.workspaceId === ws.id);
  const events = async () => mine(await run((tx) => tx.select().from(activityEvents)));
  const drafts = async () => mine(await run((tx) => tx.select().from(suggestions)));
  const linked = async () => first(mine(await run((tx) => tx.select().from(repos))));
  return { ws, member, repo, run, events, drafts, linked };
}

const commit = (sha: string, time: string, login = "robin") => ({
  sha,
  title: `Did ${sha}`,
  at: at(time),
  login,
  url: `https://github.com/pike/x/commit/${sha}`,
});

describe("commits from GitHub", () => {
  test("a push becomes a draft on the writer's day, once, and nobody else's commits do", async () => {
    const { repo, events, drafts } = await setUp();
    const commits = [commit("a", "10:00"), commit("b", "10:40"), commit("c", "11:00", "stranger")];
    const from = { ...repo, fullName: repo.fullName.toUpperCase() };
    await d.asServer((tx) => takePush(tx, from, commits, NOW));
    await d.asServer((tx) => takePush(tx, from, commits, NOW));
    expect(await events()).toHaveLength(2);
    expect(await drafts()).toMatchObject([{ note: "Did a, Did b", source: "github", decision: null }]);
  });

  test("a push through someone else's installation reaches nobody", async () => {
    const { repo, events } = await setUp();
    const pretender = { ...repo, installationId: 9_999 };
    await d.asServer((tx) => takePush(tx, pretender, [commit("a", "10:00")], NOW));
    expect(await events()).toEqual([]);
  });

  test("a person can't say for themselves which installation a repository is on", async () => {
    const { ws, run, linked } = await setUp({ connect: false });
    const claim = (values: Partial<typeof repos.$inferInsert>) =>
      refusal(run((tx) => tx.update(repos).set(values).where(eq(repos.workspaceId, ws.id))));
    expect(await claim({ installationId: 7 })).toBe("Connect the repository through GitHub.");
    expect(await claim({ fullName: "big/secret" })).toBe("Connect the repository through GitHub.");
    const added = { workspaceId: ws.id, projectId: ws.projectId, fullName: "big/secret", installationId: 7 };
    expect(await refusal(run((tx) => tx.insert(repos).values(added)))).toBe("Connect the repository through GitHub.");
    expect((await linked()).installationId).toBeNull();
  });

  test("only repositories GitHub lists are connected, and the others are named", async () => {
    const { ws, repo, linked } = await setUp({ connect: false });
    const missing = await d.asServer((tx) => connectRepos(tx, ws.id, [{ fullName: "a/b", installationId: 1 }]));
    expect(missing).toEqual([repo.fullName]);
    expect((await linked()).installationId).toBeNull();
  });

  test("taking the app off a repository stops reading it", async () => {
    const { repo, linked } = await setUp();
    await d.asServer((tx) => disconnectRepos(tx, repo.installationId, []));
    expect((await linked()).installationId).toBe(repo.installationId);
    await d.asServer((tx) => disconnectRepos(tx, repo.installationId, [repo.fullName]));
    expect((await linked()).installationId).toBeNull();
  });
});

describe("talking to GitHub", () => {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  beforeEach(() => {
    vi.stubEnv("GITHUB_APP_ID", "1");
    vi.stubEnv("GITHUB_APP_SLUG", "trackitari");
    vi.stubEnv("GITHUB_APP_CLIENT_ID", "client");
    vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "secret");
    vi.stubEnv("GITHUB_APP_PRIVATE_KEY", privateKey.replaceAll("\n", "\\n"));
    vi.stubEnv("GITHUB_APP_WEBHOOK_SECRET", "hush");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test("only a message signed with the secret is GitHub's", () => {
    const sign = (secret: string) => `sha256=${createHmac("sha256", secret).update("{}").digest("hex")}`;
    expect(isFromGitHub("{}", sign("hush"))).toBe(true);
    expect(isFromGitHub("{ }", sign("hush"))).toBe(false);
    expect(isFromGitHub("{}", sign("other"))).toBe(false);
    expect(isFromGitHub("{}", null)).toBe(false);
  });

  test("a push is read, and one to a tag is not", () => {
    const body = {
      ref: "refs/heads/main",
      installation: { id: 5 },
      repository: { full_name: "pike/web" },
      commits: [
        {
          id: "a",
          message: "Fix it\n\nMore",
          timestamp: "2026-12-09T05:00:00-05:00",
          url: "u",
          author: { username: "robin" },
        },
        { id: "b", message: "No account", timestamp: "2026-12-09T05:00:00-05:00", url: "u", author: {} },
      ],
    };
    expect(readPush(body)).toEqual({
      repo: { fullName: "pike/web", installationId: 5 },
      commits: [{ sha: "a", title: "Fix it", at: at("10:00"), login: "robin", url: "u" }],
    });
    expect(readPush({ ...body, ref: "refs/tags/v1" })).toBeNull();
  });

  test("being removed is understood, and being added changes nothing", () => {
    const installation = { id: 5 };
    expect(readGone("installation", { action: "deleted", installation })).toEqual({ installationId: 5, names: null });
    const removed = { action: "removed", installation, repositories_removed: [{ full_name: "a/b" }] };
    expect(readGone("installation_repositories", removed)).toEqual({ installationId: 5, names: ["a/b"] });
    expect(readGone("installation", { action: "created", installation })).toBeNull();
  });

  test("reads commits page by page, as the app", async () => {
    expect(appToken(NOW).split(".")).toHaveLength(3);
    const row = (sha: number) => ({
      sha: String(sha),
      html_url: "u",
      author: { login: "robin" },
      commit: { message: "Work", author: { date: "2026-12-09T10:00:00Z" } },
    });
    const pages = [Array.from({ length: 100 }, (_, i) => row(i)), [row(100), { ...row(101), author: null }]];
    const get = vi.fn(async (url: string, _init: RequestInit) =>
      Response.json(url.includes("access_tokens") ? { token: "for-one-hour" } : pages.shift()),
    );
    vi.stubGlobal("fetch", get);
    const commits = await commitsSince({ fullName: "pike/web", installationId: 5 }, at("09:00"), NOW);
    expect(commits).toHaveLength(101);
    expect(get).toHaveBeenCalledTimes(3);
    expect(get.mock.calls[2]?.[0]).toContain("since=2026-12-09T09:00:00.000Z&per_page=100&page=2");
    expect(get.mock.calls[2]?.[1].headers).toMatchObject({ Authorization: "Bearer for-one-hour" });
  });
});

describe("a calendar", () => {
  test("only known services are ever read", () => {
    expect(feedAddress(" webcal://p12-caldav.icloud.com/published/2/abc ")).toBe(
      "https://p12-caldav.icloud.com/published/2/abc",
    );
    expect(feedAddress("https://calendar.google.com/calendar/ical/x/basic.ics")).toContain("google");
    for (const bad of [
      "http://calendar.google.com/x.ics",
      "https://169.254.169.254/latest",
      "https://calendar.google.com.evil.example/x.ics",
      "https://calendar.google.com:8443/x.ics",
      "https://calendar.google.com@evil.example/x.ics",
      "https://evilicloud.com/x.ics",
      "not an address",
    ]) {
      expect(() => feedAddress(bad), bad).toThrow();
    }
  });

  const meeting = (uid: string, title: string, start: string, end: string) =>
    `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${title}\r\nDTSTART:20261209T${start}00Z\r\nDTEND:20261209T${end}00Z\r\nEND:VEVENT\r\n`;
  const calendar = (...events: string[]) =>
    `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\n${events.join("")}END:VCALENDAR\r\n`;

  test("meetings that name a client are kept, and the rest are never saved", async () => {
    const { member, run, events, drafts } = await setUp();
    const take = async (...all: string[]) => {
      const found = await meetingsAround(NOW, calendar(...all), member);
      await run((tx) => takeMeetings(tx, member, found, NOW));
    };
    const dentist = meeting("b", "Dentist", "1300", "1330");
    const later = meeting("c", "Harbor demo", "2000", "2030");
    await take(meeting("a", "Call with Harbor", "1000", "1045"), dentist, later);
    expect((await events()).map((event) => event.title).sort()).toEqual(["Call with Harbor", "Harbor demo"]);
    expect(await drafts()).toMatchObject([
      { note: "Call with Harbor", source: "calendar", sourceLabel: "From your calendar", startedAt: at("10:00") },
    ]);

    await take(meeting("a", "Call with Harbor", "1100", "1145"), dentist);
    expect(await events()).toHaveLength(1);
    expect(await drafts()).toMatchObject([{ startedAt: at("11:00"), endedAt: at("11:45") }]);
  });

  test("commits fill in around a meeting", async () => {
    const { member, repo, run, drafts } = await setUp();
    await d.asServer((tx) =>
      takePush(tx, repo, [commit("a", "10:00"), commit("b", "10:30"), commit("c", "11:10")], NOW),
    );
    const found = await meetingsAround(NOW, calendar(meeting("m", "Harbor call", "1020", "1050")), member);
    await run((tx) => takeMeetings(tx, member, found, NOW));
    const spans = (await drafts()).map((draft) => [draft.source, draft.startedAt, draft.endedAt]);
    expect(spans.sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([
      ["github", at("09:30"), at("10:20")],
      ["calendar", at("10:20"), at("10:50")],
      ["github", at("10:50"), at("11:10")],
    ]);
  });
});

describe("Claude Code on someone's computer", () => {
  test("work in a linked repository is kept, and any other repository is not", async () => {
    const { member, repo, run, events, drafts } = await setUp();
    const key = await run((tx) => addDevice(tx, member, "Laptop"));
    const signs = [
      { repo: repo.fullName, at: at("10:00") },
      { repo: repo.fullName, at: at("10:02") },
      { repo: repo.fullName, at: at("10:30") },
      { repo: "someone/private", at: at("10:30") },
      { repo: repo.fullName, at: new Date("2026-11-01T10:00:00Z") },
      { repo: repo.fullName, at: new Date("2027-01-01T10:00:00Z") },
    ];
    expect(await d.asServer((tx) => takeSigns(tx, key, signs, NOW))).toBe(2);
    expect(await d.asServer((tx) => takeSigns(tx, key, signs, NOW))).toBe(0);
    expect(await events()).toMatchObject([{ title: "" }, { title: "" }]);
    const name = repo.fullName.split("/")[1];
    expect(await drafts()).toMatchObject([{ note: "", source: "claude_code", sourceLabel: `Claude Code in ${name}` }]);
  });

  test("a key stops working when it is turned off, or when its person leaves", async () => {
    const { ws, member, repo, run } = await setUp();
    const send = (key: string) =>
      d.asServer((tx) => takeSigns(tx, key, [{ repo: repo.fullName, at: at("10:00") }], NOW));
    expect(await send("made-up")).toBeNull();
    const key = await run((tx) => addDevice(tx, member, "Laptop"));
    expect(await send(key)).toBe(1);
    const row = first(await run((tx) => tx.query.deviceTokens.findMany()));
    expect(row.tokenHash).not.toContain(key);
    await run((tx) => removeDevice(tx, member, row.id, NOW));
    expect(await send(key)).toBeNull();

    const guest = await d.join(ws.id, "member");
    const theirs = await d.as(guest, (tx) => addDevice(tx, { ...member, userId: guest }, "Desk"));
    await run((tx) => tx.delete(memberships).where(eq(memberships.userId, guest)));
    expect(await send(theirs)).toBeNull();
  });
});
