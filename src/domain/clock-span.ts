const hour = (minute: number) => {
  const clock = minute % 1440;
  const past = clock % 60;
  return `${Math.floor(clock / 60) % 12 || 12}${past ? `:${String(past).padStart(2, "0")}` : ""}`;
};

/** When something was done, as short as it can be said: "9:30 to 11 am". */
export function clockSpan(start: number, minutes: number): string {
  const end = start + minutes;
  return `${hour(start)} to ${hour(end)} ${end % 1440 < 720 ? "am" : "pm"}`;
}
