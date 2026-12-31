"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import * as files from "@/server/files";
import * as notes from "@/server/notes";

export const writeNote = memberAction(notes.noteForm, notes.writeNote);
export const deleteNote = memberAction(z.uuid(), notes.deleteNote);

const newFile = z.object({
  file: z.instanceof(File, { message: "Choose a file." }),
  clientId: z.uuid(),
  projectId: z.uuid().optional(),
});

export const addFile = memberAction(newFile, (tx, member, { file, ...owner }) =>
  files.keepFile(tx, member, file, owner),
);
export const deleteFile = memberAction(z.uuid(), files.deleteFile);
