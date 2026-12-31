import { parentPort, workerData } from "node:worker_threads";
import { meetingsIn } from "../domain/calendar.ts";

// Runs apart from everything else, so a calendar that takes forever to read can be stopped.
const { ics, from, to, timezone } = workerData as { ics: string; from: Date; to: Date; timezone: string };
parentPort?.postMessage(meetingsIn(ics, from, to, timezone));
