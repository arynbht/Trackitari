import "server-only";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { asService, type Db } from "@/db/client";
import { repos } from "@/db/schema";
import { recordEvents, suggestDays } from "../activity";
import { peopleOf } from "../people";
import { commitsSince, type PushedCommit, type Reachable } from "./api";
import { logFailure } from "../log";

const TWO_WEEKS = 14 * 24 * 60 * 60_000;
const AN_HOUR = 60 * 60_000;

type Repo = typeof repos.$inferSelect;

const lower = (names: string[]) => names.map((name) => name.toLowerCase());

/**
 * Marks which linked repositories the app may read. `reachable` comes from GitHub, for the person
 * who is connecting. Returns the linked ones it can't reach.
 */
export async function connectRepos(service: Db, workspaceId: string, reachable: Reachable[]): Promise<string[]> {
  const linked = await service.select().from(repos).where(eq(repos.workspaceId, workspaceId));
  const missing: string[] = [];
  for (const repo of linked) {
    const found = reachable.find(({ fullName }) => fullName.toLowerCase() === repo.fullName.toLowerCase());
    if (found) {
      await service.update(repos).set({ installationId: found.installationId }).where(eq(repos.id, repo.id));
    } else if (repo.installationId === null) {
      missing.push(repo.fullName);
    }
  }
  return missing;
}

/** Stops reading repositories the app was taken off. What they already brought stays. */
export async function disconnectRepos(service: Db, installationId: number, names: string[] | null): Promise<void> {
  if (names && !names.length) return;
  await service
    .update(repos)
    .set({ installationId: null })
    .where(
      and(
        eq(repos.installationId, installationId),
        names ? inArray(sql`lower(${repos.fullName})`, lower(names)) : undefined,
      ),
    );
}

/** Saves a push for every workspace that has the repository connected through the same installation. */
export async function takePush(service: Db, from: Reachable, commits: PushedCommit[], now: Date): Promise<void> {
  const linked = await service
    .select()
    .from(repos)
    .where(
      and(
        eq(repos.installationId, from.installationId),
        eq(sql`lower(${repos.fullName})`, from.fullName.toLowerCase()),
      ),
    );
  for (const repo of linked) await saveCommits(service, repo, commits, now);
}

/**
 * Turns commits into activity for whoever wrote them, then drafts their days again. A commit by
 * someone who isn't in the workspace, or whose GitHub name nobody has set, is left out.
 */
async function saveCommits(service: Db, repo: Repo, commits: PushedCommit[], now: Date): Promise<void> {
  const people = await peopleOf(service, repo.workspaceId);
  for (const person of people) {
    if (!person.githubLogin) continue;
    const theirs = commits.filter(
      ({ login, at }) =>
        login.toLowerCase() === person.githubLogin.toLowerCase() && at.getTime() <= now.getTime() + AN_HOUR,
    );
    const isNew = await recordEvents(
      service,
      theirs.map(({ sha, title, at, url }) => ({
        workspaceId: repo.workspaceId,
        userId: person.userId,
        projectId: repo.projectId,
        source: "github" as const,
        externalId: sha,
        happenedAt: at,
        title,
        url,
      })),
    );
    await suggestDays(service, person, isNew, now);
  }
}

/** Reads what a workspace's repositories have had since the last look. For the nightly job and "Check now". */
export async function catchUp(workspaceId: string, now: Date): Promise<{ checked: number; failed: string[] }> {
  const linked = await asService((tx) =>
    tx
      .select()
      .from(repos)
      .where(and(eq(repos.workspaceId, workspaceId), isNotNull(repos.installationId))),
  );
  const failed: string[] = [];
  for (const repo of linked) {
    const { fullName, installationId, lastSyncedAt } = repo;
    if (installationId === null) continue;
    try {
      // An hour of overlap: a commit is dated when it was written, not when it was pushed.
      const since = new Date(lastSyncedAt ? lastSyncedAt.getTime() - AN_HOUR : now.getTime() - TWO_WEEKS);
      const commits = await commitsSince({ fullName, installationId }, since, now);
      await asService(async (tx) => {
        await saveCommits(tx, repo, commits, now);
        await tx.update(repos).set({ lastSyncedAt: now }).where(eq(repos.id, repo.id));
      });
    } catch (error) {
      logFailure(`Reading ${fullName} failed`, error);
      failed.push(fullName);
    }
  }
  return { checked: linked.length - failed.length, failed };
}
