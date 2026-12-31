"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import { now } from "@/server/clock";
import * as close from "@/server/close";

const ticked = z.array(z.uuid()).min(1, "Tick at least one client.").max(500, "Draft 500 or fewer at a time.");

export const draftAll = memberAction(ticked, (tx, member, clientIds) => close.draftAll(tx, member, clientIds, now()));
