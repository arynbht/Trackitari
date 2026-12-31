"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import { reportForm, saveReport, sortBlocker } from "@/server/daily-reports";

export const save = memberAction(reportForm, saveReport);

export const sort = memberAction(z.object({ userId: z.uuid(), day: z.iso.date(), sorted: z.boolean() }), sortBlocker);
