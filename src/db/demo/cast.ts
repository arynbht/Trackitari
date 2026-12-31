import { instantAt } from "@/domain/time";

/** The sample workspace: made-up people, clients and amounts, frozen on one Wednesday afternoon. */
export const DEMO_TODAY = "2026-12-09";
export const TZ = "America/New_York";
export const DEMO_NOW = instantAt(DEMO_TODAY, 13 * 60 + 47, TZ);
export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
export const TEAMMATE_ID = "00000000-0000-4000-8000-000000000002";
export const DEMO_WORKSPACE_ID = "00000000-0000-4000-8000-0000000000aa";
