// Dates are plain "YYYY-MM-DD" strings so time zones can't shift them.

const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today on the Australian east coast, wherever the server happens to be. */
export function todayAU(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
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
