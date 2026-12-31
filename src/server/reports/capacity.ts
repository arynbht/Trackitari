import "server-only";
import { and, asc, eq, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, memberships, profiles, projects, tasks, timeEntries } from "@/db/schema";
import { layOut, type Laid } from "@/domain/capacity";
import { sumOf, type Row, type Sheet } from "@/domain/sheet";
import { addDays, formatDate, formatMinutes, weekStart } from "@/domain/time";
import type { Member } from "../member";
import { termsOf, USUAL_WEEK } from "../people";
import { personName } from "./earnings";
import { refuseMember } from "./managers";

/** This week and the three after it. */
const WEEKS = 4;

export type Plan = Laid & { userId: string; name: string; weekMinutes: number };

type OpenTask = Awaited<ReturnType<typeof openTasks>>[number];

/** Unfinished tasks of projects still going, with the time anyone has logged on each. */
async function openTasks(tx: Db, member: Member) {
  const logged = sql<number>`coalesce((select sum(e.minutes) from public.time_entries e where e.task_id = ${tasks.id}), 0)`;
  return tx
    .select({
      id: tasks.id,
      name: tasks.name,
      assignedTo: tasks.assignedTo,
      personName,
      projectName: projects.name,
      clientName: clients.name,
      color: clients.color,
      estimateMinutes: tasks.estimateMinutes,
      loggedMinutes: logged.mapWith(Number),
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(profiles, eq(profiles.id, tasks.assignedTo))
    .where(
      and(
        eq(tasks.workspaceId, member.workspaceId),
        isNull(tasks.doneAt),
        isNull(projects.archivedAt),
        isNull(clients.archivedAt),
      ),
    )
    .orderBy(sql`${tasks.assignedTo} is null`, asc(personName), asc(projects.name), asc(tasks.position));
}

async function team(tx: Db, member: Member, monday: string) {
  return tx
    .select({
      userId: memberships.userId,
      name: personName,
      workedMinutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`.mapWith(Number),
    })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.id, memberships.userId))
    .leftJoin(
      timeEntries,
      and(
        eq(timeEntries.userId, memberships.userId),
        eq(timeEntries.workspaceId, memberships.workspaceId),
        isNotNull(timeEntries.minutes),
        gte(timeEntries.workDate, monday),
        lte(timeEntries.workDate, addDays(monday, 6)),
      ),
    )
    .where(eq(memberships.workspaceId, member.workspaceId))
    .groupBy(memberships.userId, memberships.createdAt, profiles.id)
    .orderBy(asc(memberships.createdAt), asc(personName));
}

const needed = ({ estimateMinutes, loggedMinutes }: OpenTask) => Math.max(0, (estimateMinutes ?? 0) - loggedMinutes);
const add = (minutes: number[]) => minutes.reduce((sum, some) => sum + some, 0);

/** The hours each person has worked of their week, and the room there is for what their tasks still need. */
export async function capacityReport(tx: Db, member: Member, today: string) {
  refuseMember(member);
  const monday = weekStart(today);
  const open = await openTasks(tx, member);
  const terms = await termsOf(tx, member);
  const plans = (await team(tx, member, monday)).map(({ userId, name, workedMinutes }): Plan => {
    const weekMinutes = terms.get(userId)?.weekMinutes ?? USUAL_WEEK;
    const neededMinutes = add(open.filter((task) => task.assignedTo === userId).map(needed));
    return { userId, name, weekMinutes, ...layOut({ weekMinutes, workedMinutes, neededMinutes }, monday, WEEKS) };
  });
  const unset = plans.filter((plan) => !terms.has(plan.userId)).map((plan) => plan.name);
  const nobodys = add(open.filter((task) => !task.assignedTo).map(needed));
  return {
    ...say(plans, nobodys),
    plans,
    sheet: peopleSheet(plans, member, today, monday, unset),
    tasks: tasksSheet(open, member, today),
  };
}

function peopleSheet(plans: Plan[], member: Member, today: string, monday: string, unset: string[]): Sheet {
  const rows = plans.map(({ userId, name, weekMinutes, weeks, laterMinutes }): Row => ({
    key: userId,
    cells: [
      name,
      weekMinutes,
      weeks[0]?.workedMinutes ?? 0,
      weeks[0]?.roomMinutes ?? 0,
      add(weeks.map((week) => week.taskMinutes)) + laterMinutes,
      ...weeks.map((week) => week.taskMinutes),
      laterMinutes,
    ],
  }));
  const weekNames = Array.from({ length: WEEKS }, (_, i) =>
    i ? `Tasks, ${formatDate(addDays(monday, i * 7))}` : "Tasks this week",
  );
  const columns = [
    "Their week",
    "Worked this week",
    "Room this week",
    "Tasks still need",
    ...weekNames,
    "Tasks after that",
  ];
  return {
    title: `Capacity, from the week of ${formatDate(monday, "full")}`,
    about: [
      "Tasks have no dates. What each still needs, its estimate less the time logged on it, is laid end to end into the room each person has, as if nothing else came up.",
      ...(unset.length ? [`Nobody has set the week of ${unset.join(" or ")}, so it counts as 40 hours.`] : []),
    ],
    days: [today],
    currency: member.currency,
    groups: [],
    columns: [{ name: "Person", kind: "text" }, ...columns.map((name) => ({ name, kind: "hours" as const }))],
    sections: [{ group: [], rows }],
    total: ["Everyone", ...columns.map((_, i) => sumOf(rows, i + 1))],
  };
}

function tasksSheet(open: OpenTask[], member: Member, today: string): Sheet {
  return {
    title: "Tasks still open",
    about: ["A task with no estimate adds nothing above."],
    days: [today],
    currency: member.currency,
    groups: ["Person"],
    columns: [
      { name: "Task", kind: "text" },
      { name: "Project", kind: "text" },
      { name: "Estimate", kind: "hours" },
      { name: "Logged", kind: "hours" },
      { name: "Still needs", kind: "hours" },
    ],
    sections: [...Map.groupBy(open, (task) => task.assignedTo)].map(([person, mine]) => ({
      group: [person ? (mine[0]?.personName ?? "") : "Nobody yet"],
      rows: mine.map((task) => ({
        key: task.id,
        color: task.color,
        cells: [
          task.name,
          `${task.projectName}, ${task.clientName}`,
          task.estimateMinutes,
          task.loggedMinutes,
          task.estimateMinutes === null ? null : needed(task),
        ],
      })),
      total: ["", null, null, null, add(mine.map(needed))],
    })),
  };
}

function say(plans: Plan[], nobodys: number) {
  const room = add(plans.map((plan) => plan.weeks[0]?.roomMinutes ?? 0));
  const full = plans.filter((plan) => plan.laterMinutes).map((plan) => plan.name);
  const tasked = add(plans.map((plan) => plan.weeks[0]?.taskMinutes ?? 0));
  const title = room
    ? `Your team has ${formatMinutes(room)} left this week${tasked ? `, and tasks for ${formatMinutes(tasked)} of it` : ""}.`
    : "Nobody has room left this week.";
  if (full.length)
    return {
      title,
      attention: `${full.join(" and ")} ${full.length > 1 ? "have" : "has"} tasks for more than four weeks.`,
    };
  return { title, attention: nobodys ? `${formatMinutes(nobodys)} of tasks are nobody's yet.` : undefined };
}
