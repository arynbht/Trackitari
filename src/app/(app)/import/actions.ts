"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import * as imports from "@/server/imports";

export const previewRows = memberAction(imports.importRows, (tx, member, rows) =>
  imports.previewImport(tx, member, rows),
);

const file = z.object({ fileName: z.string().trim().min(1).max(255), rows: imports.importRows });

export const bringIn = memberAction(file, (tx, member, { fileName, rows }) =>
  imports.runImport(tx, member, fileName, rows),
);

export const undo = memberAction(z.uuid(), (tx, member, id) => imports.undoImport(tx, member, id));
