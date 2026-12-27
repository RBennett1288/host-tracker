import { addDays, daysBetween, fromDayNumber, isDate, niceDate, whenText } from "./dates.ts";
import type { Stay } from "./stays.ts";

// Maintenance that comes round, and extra jobs that a guest might owe for.

export type Task = {
  id: string; property_id: string; title: string; every_months: number; due_on: string;
  who: string; phone: string; notes: string; remind: boolean;
  upkeep_log: { id: string; done_on: string; was_due: string | null; created_at: string }[];
};
export type Claim = "none" | "todo" | "asked" | "paid" | "refused";
export type Job = {
  id: string; property_id: string; booking_id: string | null; title: string; notes: string; logged_on: string; done_on: string | null;
  cost: number | null; claim: Claim; claim_amount: number | null; claim_got: number | null; claim_on: string | null;
};
export type TaskForm = { id?: string; propertyId: string; title: string; every: string; last: string; due: string; who: string; phone: string; notes: string; remind: boolean };
export type JobForm = { id?: string; propertyId: string; bookingId: string; title: string; notes: string; done: boolean; cost: string; claim: boolean; amount: string };

/** Usual gaps to start from; the host changes them to suit. */
export const IDEAS: [string, number][] = [
  ["Clean air con filters", 3], ["Pest spray", 6], ["Clean gutters", 6], ["Check smoke alarms", 12], ["Service air con", 12], ["Clean carpets", 12], ["Service hot water", 12],
];

/** The same day some months on, or the month's last day if it's shorter. Matches the database. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return fromDayNumber(Math.round(Date.UTC(y, m - 1 + n, Math.min(d, last)) / 864e5));
}

export const everyText = (n: number) => (n === 1 ? "Every month" : n === 12 ? "Every year" : n % 12 === 0 ? `Every ${n / 12} years` : `Every ${n} months`);
export const lastDone = (t: Task) => t.upkeep_log.map((l) => l.done_on).sort().at(-1) ?? "";

export function dueText(due: string, today: string): string {
  const n = daysBetween(today, due);
  if (n < 0) return `Overdue by ${-n} day${n === -1 ? "" : "s"}`;
  return n < 60 ? `Due ${whenText(n)}` : `Due in ${Math.round(n / 30.4)} months`;
}

export const SOON = 30;
export function schedule(tasks: Task[], today: string) {
  const all = [...tasks].sort((a, b) => a.due_on.localeCompare(b.due_on) || a.title.localeCompare(b.title));
  const edge = addDays(today, SOON);
  return { soon: all.filter((t) => t.due_on <= edge), later: all.filter((t) => t.due_on > edge) };
}

/** Still something to do: the job itself, or getting the money back. */
export const isOpen = (j: Job) => !j.done_on || j.claim === "todo" || j.claim === "asked";
/** Days left to ask through Airbnb, which allows 14 after check-out. Null when there's no set limit. */
export const claimDays = (j: Job, stay: Pick<Stay, "source" | "checkout"> | undefined, today: string) =>
  j.claim === "todo" && stay?.source === "airbnb" ? 14 - daysBetween(stay.checkout, today) : null;

export function claimWords(o: { name: string; home: string; title: string; amount: string; host: string }) {
  return [`Hi ${o.name},`, `Thanks for staying at ${o.home}. After your stay we found something that needs putting right: ${o.title.replace(/[.\s]+$/, "")}.`,
    `${o.amount ? `The cost is ${o.amount}, and I'd like to ask you to cover it.` : "I'd like to ask you to cover the cost, and I'll confirm the amount."} I can send more details if that helps.`,
    "If you have any questions, just message me here.", o.host].filter(Boolean).join("\n\n");
}

// ---- checking what was typed. Returns a problem to show, or the row to save.

const words = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
function amount(x: unknown): number | null | undefined {
  const t = words(x, 20);
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 1e6 ? Math.round(n * 100) / 100 : undefined;
}

export function readTask(f: TaskForm, today: string) {
  const title = words(f.title, 80), every = Number(f.every);
  if (!title) return "Type what needs doing.";
  if (!Number.isInteger(every) || every < 1 || every > 120) return "How often should be 1 to 120 months.";
  if (f.last && (!isDate(f.last) || f.last > today)) return "Last done should be today or earlier.";
  if (!isDate(f.due)) return "Pick when it's next due.";
  return { title, every_months: every, due_on: f.due, who: words(f.who, 80), phone: words(f.phone, 30), notes: words(f.notes, 1000), remind: f.remind === true };
}

export function readJob(f: JobForm) {
  const title = words(f.title, 120), cost = amount(f.cost), claim = f.claim === true, ask = claim ? amount(f.amount) : null;
  if (!title) return "Type what the job is.";
  if (cost === undefined || ask === undefined) return "Check the amounts are numbers.";
  if (claim && !f.bookingId) return "Pick the guest you're claiming from.";
  return { title, notes: words(f.notes, 1000), cost, claim_amount: claim ? ask ?? cost : null };
}

// ---- the reminder email

export type Reminder = { email: string; name: string; today: string; tasks: { id: string; title: string; home: string; due: string; who: string; phone: string }[] };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

export function reminderWords(r: Reminder, link: string) {
  const line = (t: Reminder["tasks"][number]) => ({ top: `${flat(t.title)}, ${flat(t.home)}`, sub: [`${dueText(t.due, r.today)}, ${niceDate(t.due)}`, [t.who, t.phone].map(flat).filter(Boolean).join(", ")].filter(Boolean).join(". ") });
  const list = r.tasks.map(line), hi = `Hi ${flat(r.name) || "there"},`;
  const subject = list.length === 1 ? `Maintenance due: ${list[0].top}` : `${list.length} maintenance jobs due soon`;
  const foot = "Tap Mark as done in Host Tracker once it's finished and the next date sets itself. To stop these emails, edit the job and untick the reminder.";
  const text = [hi, "This is coming up:", ...list.map((l) => `${l.top}\n${l.sub}`), `Open maintenance: ${link}`, foot].join("\n\n");
  const html = `<div style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#12343b;max-width:480px;margin:0 auto;padding:16px">
<p>${esc(hi)}</p><p>This is coming up:</p>${list.map((l) => `
<div style="border:1px solid #d9e4e4;border-radius:14px;padding:14px 16px;margin:12px 0"><b>${esc(l.top)}</b><br>${esc(l.sub)}</div>`).join("")}
<p><a href="${esc(link)}" style="display:inline-block;background:#0d6470;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:99px">Open maintenance</a></p>
<p style="color:#4d676c;font-size:14px">${esc(foot)}</p></div>`;
  return { subject, text, html };
}
