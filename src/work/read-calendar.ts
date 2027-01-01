import { Refusal } from "@/data/refusal";
import type { Meeting } from "@/domain/calendar";
import type { CalendarJob } from "./calendar-worker";
import type { ReadMeetings } from "./fill-day";

const LONGEST_MS = 10_000;

/** `meetingsIn` in a worker: a rule that never matches would otherwise freeze the window. */
export const readMeetings: ReadMeetings = (ics, from, to, timezone) =>
  new Promise<Meeting[]>((resolve, reject) => {
    const worker = new Worker(new URL("./calendar-worker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    const timer = setTimeout(() => {
      stop();
      reject(new Refusal("This calendar took too long to work out, so it was stopped."));
    }, LONGEST_MS);
    worker.onmessage = ({ data }: MessageEvent<Meeting[]>) => {
      stop();
      resolve(data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      stop();
      reject(new Refusal("This calendar's meetings couldn't be worked out."));
    };
    worker.postMessage({ ics, from, to, timezone } satisfies CalendarJob);
  });
