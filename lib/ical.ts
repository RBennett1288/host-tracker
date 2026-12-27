import { dayNumber } from "./dates.ts";
import { isOurs } from "./outgoing.ts";
import type { Platform } from "./setup.ts";

// Reads the calendar (iCal) links that Airbnb, Booking.com and Stayz give hosts.

export type CalendarStay = {
  uid: string;
  ref: string; // Airbnb's reservation code
  name: string;
  checkin: string;
  checkout: string;
  maybe: boolean; // the calendar doesn't say if it's a guest or a blocked date
};

const HOSTS: Record<Platform, RegExp> = {
  airbnb: /^([a-z0-9-]+\.)*airbnb\.(com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/,
  booking: /^([a-z0-9-]+\.)*booking\.com$/,
  stayz: /^([a-z0-9-]+\.)*(stayz\.com\.au|vrbo\.com|homeaway\.(com|com\.au)|bookabach\.co\.nz)$/,
};

/** Only ever fetch from the booking sites themselves, never an address someone made up. */
export function isCalendarHost(platform: Platform, link: string): boolean {
  try {
    const u = new URL(link);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && HOSTS[platform].test(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** The date a calendar time falls on where the host is. Whole-day dates are taken as they are. */
function toDate(value: string, zone: string): string | null {
  const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const at = new Date(`${iso}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== iso) return null;
  return m[7] ? new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at) : iso;
}

const unescape = (t: string) => t.replace(/\\([\\;,nN])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));

/** Every guest stay in a calendar file. Throws if it isn't a calendar file. */
export function parseCalendar(text: string, platform: Platform, zone = "Australia/Sydney"): CalendarStay[] {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  // A cut-off download would look like cancelled bookings, so insist on the end too.
  if (!lines.some((l) => /^BEGIN:VCALENDAR\s*$/i.test(l)) || !lines.some((l) => /^END:VCALENDAR\s*$/i.test(l))) {
    throw new Error("not a calendar");
  }
  const stays = new Map<string, CalendarStay>();
  let event: Record<string, string> | null = null;
  let depth = 0;
  for (const line of lines) {
    if (/^BEGIN:VEVENT\s*$/i.test(line)) { event = {}; depth = 0; continue; }
    if (!event) continue;
    if (/^BEGIN:/i.test(line)) { depth++; continue; }
    if (/^END:VEVENT\s*$/i.test(line)) {
      const stay = toStay(event, platform, zone);
      if (stay) stays.set(stay.uid || `${stay.checkin}/${stay.checkout}`, stay);
      event = null;
      continue;
    }
    if (/^END:/i.test(line)) { depth--; continue; }
    if (depth) continue;
    const m = line.match(/^([A-Za-z-]+)(?:;(?:"[^"]*"|[^":])*)?:(.*)$/);
    if (m) event[m[1].toUpperCase()] ??= m[2];
  }
  return [...stays.values()];
}

function toStay(e: Record<string, string>, platform: Platform, zone: string): CalendarStay | null {
  if (/^CANCELLED$/i.test((e.STATUS ?? "").trim())) return null;
  const checkin = toDate(e.DTSTART ?? "", zone);
  const checkout = toDate(e.DTEND ?? "", zone);
  if (!checkin || !checkout || checkout <= checkin || dayNumber(checkout) - dayNumber(checkin) > 400) return null;

  const title = unescape(e.SUMMARY ?? "").replace(/\s+/g, " ").trim();
  const about = unescape(e.DESCRIPTION ?? "");
  const stay = { uid: (e.UID ?? "").trim().slice(0, 300), ref: "", name: "", checkin, checkout, maybe: false };

  if (isOurs(stay.uid, title)) return null;
  if (platform === "airbnb") {
    // "Reserved" is a guest. "Airbnb (Not available)" is a date the host blocked.
    if (/not available|blocked|unavailable/i.test(title)) return null;
    stay.ref = about.match(/reservations\/details\/([A-Z0-9]{6,20})/i)?.[1].toUpperCase() ?? "";
    return stay;
  }
  if (platform === "stayz") {
    if (/^(blocked|not available|unavailable|closed)/i.test(title)) return null;
    const name = title.match(/^Reserved\s*[-–:]\s*(.+)$/i)?.[1] ?? "";
    return { ...stay, name: name.slice(0, 120) };
  }
  // Booking.com writes "CLOSED - Not available" for guests and blocked dates alike.
  return { ...stay, maybe: true };
}
