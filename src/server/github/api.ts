import "server-only";
import { createHmac, createSign, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../env";

const API = "https://api.github.com";
const PAGE = 100;
/** Enough for a thousand repositories, or a thousand commits in one check. */
const MOST_PAGES = 10;

function settings() {
  if (!env.github) throw new Error("GitHub is not set up. See .env.example.");
  return env.github;
}

/** Whether GitHub sent this. Compared in constant time, so a wrong guess says nothing about the right one. */
export function isFromGitHub(body: string, signature: string | null): boolean {
  if (!env.github || !signature) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", env.github.webhookSecret).update(body).digest("hex")}`);
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Where someone goes to say Trackitari may look up which repositories they can reach. */
export function askUrl(state: string): string {
  const query = new URLSearchParams({
    client_id: settings().clientId,
    redirect_uri: `${env.appUrl}/api/github/callback`,
    state,
  });
  return `https://github.com/login/oauth/authorize?${query}`;
}

export const installUrl = (): string => `https://github.com/apps/${settings().slug}/installations/new`;

async function read<T extends z.ZodType>(
  path: string,
  token: string,
  shape: T,
  init?: RequestInit,
): Promise<z.infer<T>> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Trackitari",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path.split("?")[0]}`);
  return shape.parse(await response.json());
}

/** Every page of a list, up to the most this app will read. */
async function readAll<T>(path: (page: number) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MOST_PAGES; page++) {
    const rows = await path(page);
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return all;
}

/** Turns the code GitHub sent back into that person's token. It is used once, right away, and not kept. */
export async function tokenFor(code: string): Promise<string> {
  const { clientId, clientSecret } = settings();
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
    signal: AbortSignal.timeout(15_000),
  });
  const answer = z.object({ access_token: z.string() }).safeParse(await response.json());
  if (!answer.success) throw new Error("GitHub did not accept the code");
  return answer.data.access_token;
}

export type Reachable = { fullName: string; installationId: number };

/** The repositories this person can reach where the app is installed. GitHub decides, not the person. */
export async function reachableRepos(token: string): Promise<Reachable[]> {
  const installations = await readAll(async (page) => {
    const shape = z.object({ installations: z.array(z.object({ id: z.number() })) });
    return (await read(`/user/installations?per_page=${PAGE}&page=${page}`, token, shape)).installations;
  });
  const reachable: Reachable[] = [];
  for (const { id } of installations) {
    const found = await readAll(async (page) => {
      const shape = z.object({ repositories: z.array(z.object({ full_name: z.string() })) });
      const path = `/user/installations/${id}/repositories?per_page=${PAGE}&page=${page}`;
      return (await read(path, token, shape)).repositories;
    });
    reachable.push(...found.map((repo) => ({ fullName: repo.full_name, installationId: id })));
  }
  return reachable;
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** A note signed by the app that says who it is, good for nine minutes. */
export function appToken(now: Date): string {
  const { appId, privateKey } = settings();
  const seconds = Math.floor(now.getTime() / 1000);
  // A minute back, for a clock that runs ahead of GitHub's.
  const said = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: appId, iat: seconds - 60, exp: seconds + 540 })}`;
  return `${said}.${createSign("RSA-SHA256").update(said).sign(privateKey, "base64url")}`;
}

export type PushedCommit = { sha: string; title: string; at: Date; login: string; url: string };

const firstLine = (message: string) => message.split("\n", 1)[0]?.trim() ?? "";

const commitShape = z.array(
  z.object({
    sha: z.string(),
    html_url: z.string(),
    author: z.object({ login: z.string().optional() }).nullable(),
    commit: z.object({ message: z.string(), author: z.object({ date: z.coerce.date() }).nullable() }),
  }),
);

/** Commits on a repository's main branch since a moment, for what a webhook may have missed. */
export async function commitsSince(repo: Reachable, since: Date, now: Date): Promise<PushedCommit[]> {
  const path = `/app/installations/${repo.installationId}/access_tokens`;
  const { token } = await read(path, appToken(now), z.object({ token: z.string() }), { method: "POST" });
  const commits = await readAll((page) =>
    read(
      `/repos/${repo.fullName}/commits?since=${since.toISOString()}&per_page=${PAGE}&page=${page}`,
      token,
      commitShape,
    ),
  );
  return commits.flatMap(({ sha, html_url, author, commit }) =>
    author?.login && commit.author
      ? [{ sha, title: firstLine(commit.message), at: commit.author.date, login: author.login, url: html_url }]
      : [],
  );
}

const pushShape = z.object({
  ref: z.string(),
  installation: z.object({ id: z.number() }),
  repository: z.object({ full_name: z.string() }),
  commits: z.array(
    z.object({
      id: z.string(),
      message: z.string(),
      timestamp: z.coerce.date(),
      url: z.string(),
      author: z.object({ username: z.string().optional() }),
    }),
  ),
});

/** What a push brought, or null when it was to a tag. */
export function readPush(body: unknown): { repo: Reachable; commits: PushedCommit[] } | null {
  const push = pushShape.parse(body);
  if (!push.ref.startsWith("refs/heads/")) return null;
  return {
    repo: { fullName: push.repository.full_name, installationId: push.installation.id },
    commits: push.commits.flatMap(({ id, message, timestamp, url, author }) =>
      author.username ? [{ sha: id, title: firstLine(message), at: timestamp, login: author.username, url }] : [],
    ),
  };
}

const goneShape = z.object({
  action: z.string(),
  installation: z.object({ id: z.number() }),
  repositories_removed: z.array(z.object({ full_name: z.string() })).optional(),
});

/** Repositories the app can no longer read. `names` is null for all of an installation's. */
export function readGone(event: string, body: unknown): { installationId: number; names: string[] | null } | null {
  const { action, installation, repositories_removed } = goneShape.parse(body);
  if (event === "installation" && ["deleted", "suspend"].includes(action)) {
    return { installationId: installation.id, names: null };
  }
  if (event === "installation_repositories" && action === "removed") {
    return { installationId: installation.id, names: (repositories_removed ?? []).map((repo) => repo.full_name) };
  }
  return null;
}
