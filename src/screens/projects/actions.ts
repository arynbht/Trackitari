import { z } from "zod";
import * as copies from "@/data/project-copy";
import * as projects from "@/data/projects";
import * as tasks from "@/data/tasks";
import { action } from "@/ui/app";

const id = z.uuid();

export const saveProject = action(projects.projectForm, (tx, _me, input) => projects.saveProject(tx, input));
export const copyProject = action(copies.copyForm, (tx, _me, input) => copies.copyProject(tx, input));

export const setArchived = action(z.object({ id, archived: z.boolean() }), (tx, _me, input, now) =>
  projects.setProjectArchived(tx, input.id, input.archived, now),
);

export const saveTask = action(tasks.taskForm, (tx, _me, input) => tasks.saveTask(tx, input));
export const deleteTask = action(id, (tx, _me, taskId) => tasks.deleteTask(tx, taskId));

export const finishTask = action(z.object({ id, done: z.boolean() }), (tx, _me, input, now) =>
  tasks.finishTask(tx, input.id, input.done, now),
);

export const moveTask = action(z.object({ id, by: z.union([z.literal(-1), z.literal(1)]) }), (tx, _me, input) =>
  tasks.moveTask(tx, input.id, input.by),
);
