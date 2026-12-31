import "server-only";
import { DEMO_NOW } from "@/db/demo/sample";
import { env } from "./env";

/** The time to use everywhere. The sample workspace stays on its own Wednesday afternoon. */
export const now = (): Date => (env.demo ? new Date(DEMO_NOW) : new Date());
