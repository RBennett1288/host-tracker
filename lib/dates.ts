// Dates are plain "YYYY-MM-DD" strings so time zones can't shift them.

const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today in a time zone, wherever the server happens to be. */
export function todayIn(zone: string, at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Whole days since 1 Jan 1970 (a Thursday). */
export const dayNumber = (iso: string) => Math.round(Date.parse(iso + "T00:00:00Z") / 864e5);
export const fromDayNumber = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10);
export const weekday = (iso: string) => new Date(iso + "T00:00:00Z").getUTCDay();

export function niceDate(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  return `${DN[d.getUTCDay()]} ${d.getUTCDate()} ${MN[d.getUTCMonth()]}`;
}

/** "3pm", "3:30 PM", "15:00" → "15:00". Returns null if it isn't a time. */
export function parseTime(text: string): string | null {
  const m = text.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = +m[1];
  const min = +(m[2] ?? 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === "pm" ? 12 : 0);
  } else if (!m[2] || h > 23) {
    return null; // a bare "3" could mean am or pm, so ask
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** "15:00" or "15:00:00" → "3pm" */
export function formatTime(t: string): string {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? ":" + String(m).padStart(2, "0") : ""}${h >= 12 ? "pm" : "am"}`;
}

/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);
export const addDays = (iso: string, n: number) => fromDayNumber(dayNumber(iso) + n);
export const dayOfMonth = (iso: string) => +iso.slice(8);
export const weekdayLetter = (iso: string) => "SMTWTFS"[weekday(iso)];
export const monthName = (iso: string) => MN[+iso.slice(5, 7) - 1];

/** Minutes since midnight in a time zone. */
export function minutesIn(zone: string): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" })
    .format(new Date()).split(":").map(Number);
  return h * 60 + m;
}

/** "15:00:00" → 900 */
export const toMinutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
export const fromMinutes = (n: number) => formatTime(`${Math.floor(n / 60) % 24}:${n % 60}`);

/** "Dec 2026 – Jan 2027", for the top of a calendar. */
export function monthSpan(from: string, to: string): string {
  const a = `${monthName(from)} ${from.slice(0, 4)}`, z = `${monthName(to)} ${to.slice(0, 4)}`;
  if (a === z) return a;
  return `${from.slice(0, 4) === to.slice(0, 4) ? monthName(from) : a} – ${z}`;
}

/** "Sun, 27 Dec, 3:05 pm", for "last checked" notes. */
export const stamp = (at: string, zone: string) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: zone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(at));
/** The date an exact moment falls on. */
export const dateOf = (at: string, zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date(at));
export const longDate = (iso: string) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(iso + "T00:00:00Z")).replace(",", "");
export const longMonth = (iso: string) => new Intl.DateTimeFormat("en-AU", { timeZone: "UTC", month: "long" }).format(new Date(iso.slice(0, 7) + "-01T00:00:00Z"));

export const isDate = (t: unknown): t is string =>
  typeof t === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t + "T00:00:00Z")) && fromDayNumber(dayNumber(t)) === t;

export function whenText(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} ago`;
  return `in ${days} days`;
}
