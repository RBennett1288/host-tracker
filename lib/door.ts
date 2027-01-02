import { longDate, formatTime } from "./dates.ts";
import { firstName } from "./messages.ts";
import type { Stay } from "./stays.ts";
import { addMonths } from "./upkeep.ts";

// Each home has one door code for everyone, or a new one for every stay. The app can't reach
// the lock itself: it makes up the codes, reminds the host, and has the words to send.

export type DoorRow = { property_id: string; every_stay: boolean; code: string; changed_on: string; remind_months: number; digits: number; cleaner_changes: boolean };
export type Door = { everyStay: boolean; code: string; changedOn: string; remindMonths: number; digits: number; cleanerChanges: boolean };
export const rowToDoor = (r: DoorRow): Door =>
  ({ everyStay: r.every_stay, code: r.code, changedOn: r.changed_on, remindMonths: r.remind_months, digits: r.digits, cleanerChanges: r.cleaner_changes });

export const REMIND: [number, string][] = [[0, "Don't remind me"], [3, "Every 3 months"], [6, "Every 6 months"], [12, "Once a year"]];

/** The day the one code is due for a change, or "" if the host doesn't want reminding. */
export function changeDue(d: Door | null): string {
  if (!d || d.everyStay || !d.code || !d.remindMonths) return "";
  return addMonths(d.changedOn, d.remindMonths);
}
/** A stay whose own code still has to go on the lock. */
export const codeToSet = (d: Door | null, s: Stay, today: string) =>
  !!d?.everyStay && !!s.doorCode && !s.doorSet && !s.cancelled && !s.hidden && s.checkout > today;

export const codeMessage = (s: Stay, home: string, checkin: string) =>
  `Hi ${firstName(s) || "there"}, your door code for ${home} is ${s.doorCode}. Check-in is from ${formatTime(checkin)} on ${longDate(s.checkin)}.`;
