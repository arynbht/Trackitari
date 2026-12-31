"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import * as projects from "@/server/projects";

const projectId = z.uuid();
const repo = z.object({ projectId, fullName: z.string().max(300, "That address is too long.") });

export const saveProject = memberAction(projects.projectForm, (tx, member, input) =>
  projects.saveProject(tx, member, input),
);

export const setArchived = memberAction(z.object({ id: projectId, archived: z.boolean() }), (tx, member, input) =>
  projects.setProjectArchived(tx, member, input.id, input.archived),
);

export const linkRepo = memberAction(repo, (tx, member, input) =>
  projects.linkRepo(tx, member, input.projectId, input.fullName),
);

export const unlinkRepo = memberAction(repo, (tx, member, input) =>
  projects.unlinkRepo(tx, member, input.projectId, input.fullName),
);
