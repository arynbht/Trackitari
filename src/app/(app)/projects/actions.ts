"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import * as copies from "@/server/project-copy";
import * as projects from "@/server/projects";
import * as rates from "@/server/rates";
import * as tasks from "@/server/tasks";

const id = z.uuid();
const repo = z.object({ projectId: id, fullName: z.string().max(300, "That address is too long.") });

export const saveProject = memberAction(projects.projectForm, projects.saveProject);
export const copyProject = memberAction(copies.copyForm, copies.copyProject);

export const setArchived = memberAction(z.object({ id, archived: z.boolean() }), (tx, member, input) =>
  projects.setProjectArchived(tx, member, input.id, input.archived),
);

export const linkRepo = memberAction(repo, (tx, member, input) =>
  projects.linkRepo(tx, member, input.projectId, input.fullName),
);

export const unlinkRepo = memberAction(repo, (tx, member, input) =>
  projects.unlinkRepo(tx, member, input.projectId, input.fullName),
);

export const saveTask = memberAction(tasks.taskForm, tasks.saveTask);
export const deleteTask = memberAction(id, tasks.deleteTask);

export const finishTask = memberAction(z.object({ id, done: z.boolean() }), (tx, member, input) =>
  tasks.finishTask(tx, member, input.id, input.done),
);

export const moveTask = memberAction(
  z.object({ id, by: z.union([z.literal(-1), z.literal(1)]) }),
  (tx, member, input) => tasks.moveTask(tx, member, input.id, input.by),
);

const people = z.array(z.object({ userId: id, rate: rates.typedRate })).max(500);

export const saveRates = memberAction(z.object({ projectId: id, people }), (tx, member, input) =>
  rates.savePersonRates(
    tx,
    member,
    input.projectId,
    input.people.map(({ userId, rate }) => ({ userId, rateCents: rate })),
  ),
);
