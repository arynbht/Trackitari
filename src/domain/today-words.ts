/** What the tools have seen today, in a sentence each. */

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

const number = (count: number) => NUMBERS[count] ?? String(count);

export const inARow = (names: string[]): string =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");

/** "Two sessions today, both in harbor-booking." `places` has the folder of each session. */
export function sessionsSaid(places: string[]): string {
  const sessions = `${number(places.length)} ${places.length === 1 ? "session" : "sessions"} today`;
  const named = [...new Set(places)].filter(Boolean);
  if (!named.length) return `${sessions}.`;
  const all = named.length > 1 || places.length === 1 ? "" : places.length === 2 ? "both " : "all ";
  return `${sessions}, ${all}in ${inARow(named)}.`;
}

/** Only meetings that name a client are kept, so that is what is counted. */
export function meetingsSaid(left: number): string {
  if (left === 1) return "One meeting with a client left today.";
  return left ? `${number(left)} meetings with clients left today.` : "No meetings with clients left today.";
}
