/** Works out one calendar's meetings away from the window, which can then stop one that never ends. */
import { meetingsIn } from "@/domain/calendar";

export type CalendarJob = { ics: string; from: Date; to: Date; timezone: string };

self.onmessage = ({ data }: MessageEvent<CalendarJob>) => {
  self.postMessage(meetingsIn(data.ics, data.from, data.to, data.timezone));
};
