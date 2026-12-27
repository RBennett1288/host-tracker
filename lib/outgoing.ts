import { addDays } from "./dates.ts";

// The calendar files Host Tracker gives out, for booking sites to read.

export type Block = { id: string; checkin: string; checkout: string };
export const LINK_FILE = /^([0-9a-f]{64})\.ics$/;
const OURS = "@host-tracker";
const TITLE = "Blocked by Host Tracker";

/** True for a date we blocked ourselves that a site has sent back to us. */
export const isOurs = (uid: string, title: string) => uid.endsWith(OURS) || title.includes(TITLE);

export function makeCalendar(blocks: Block[], today: string, now = new Date()): string {
  const day = (d: string) => d.replaceAll("-", "");
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  // Some sites turn away a calendar with nothing in it, so an empty one blocks last night.
  const list = blocks.length ? blocks : [{ id: "empty", checkin: addDays(today, -1), checkout: today }];
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Host Tracker//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    ...list.flatMap((b) => [
      "BEGIN:VEVENT", `UID:${b.id}${OURS}`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(b.checkin)}`, `DTEND;VALUE=DATE:${day(b.checkout)}`,
      `SUMMARY:${TITLE}`, "TRANSP:OPAQUE", "END:VEVENT",
    ]),
    "END:VCALENDAR", "",
  ].join("\r\n");
}
