import { expect, test } from "vitest";
import { meetingsSaid, sessionsSaid } from "./today-words";

test.each([
  [[], "No sessions today."],
  [["web"], "One session today, in web."],
  [["web", "web"], "Two sessions today, both in web."],
  [["web", "web", "web"], "Three sessions today, all in web."],
  [["web", "api", "web"], "Three sessions today, in web and api."],
  [[""], "One session today."],
  [Array.from({ length: 12 }, () => "web"), "12 sessions today, all in web."],
])("sessions in %j", (places, said) => {
  expect(sessionsSaid(places)).toBe(said);
});

test.each([
  [0, "No meetings with clients left today."],
  [1, "One meeting with a client left today."],
  [2, "Two meetings with clients left today."],
])("%i meetings left", (left, said) => {
  expect(meetingsSaid(left)).toBe(said);
});
