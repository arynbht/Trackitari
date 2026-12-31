import "server-only";
import { Worker } from "node:worker_threads";
import type { Meeting } from "@/domain/calendar";

const LONGEST = 10_000;
const MOST_AT_ONCE = 2;

type Asked = { ics: string; from: Date; to: Date; timezone: string };

let reading = 0;
const waiting: (() => void)[] = [];

/** Waits its turn, so a few slow calendars can't take every processor. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (reading < MOST_AT_ONCE) reading++;
  // Whoever finishes hands their place on, so the count stays as it is.
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else reading--;
  }
}

/**
 * `meetingsIn`, in a thread of its own that is stopped after ten seconds. A calendar comes from outside, and
 * a single rule that never matches, such as every February 30, would otherwise hold up everyone for good.
 */
export const readCalendar = (asked: Asked, longest = LONGEST): Promise<Meeting[]> =>
  inTurn(() => readApart(asked, longest));

function readApart(asked: Asked, longest: number): Promise<Meeting[]> {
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
