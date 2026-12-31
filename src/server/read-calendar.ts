import "server-only";
import { Worker } from "node:worker_threads";
import type { Meeting } from "@/domain/calendar";

const LONGEST = 10_000;

/**
 * `meetingsIn`, in a thread of its own that is stopped after ten seconds. A calendar comes from outside, and
 * a single rule that never matches, such as every February 30, would otherwise hold up everyone for good.
 */
export function readCalendar(
  asked: { ics: string; from: Date; to: Date; timezone: string },
  longest = LONGEST,
): Promise<Meeting[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./calendar-worker.ts", import.meta.url), {
      workerData: asked,
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    });
    const timer = setTimeout(() => {
      reject(new Error("The calendar took too long to read"));
      void worker.terminate();
    }, longest);
    worker.once("message", resolve);
    worker.once("error", () => reject(new Error("The calendar couldn't be read")));
    worker.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("The calendar couldn't be read"));
    });
  });
}
