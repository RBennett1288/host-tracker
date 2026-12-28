import { daysBetween } from "./dates.ts";
import type { Stay } from "./stays.ts";

// Each host's own cancellation policy. Free of server code, so pages and tests can share it.
// It decides direct bookings only: Airbnb, Booking.com and Stayz each apply their own. The host can
// say which one they've picked on Airbnb, and then the app estimates what Airbnb will pay.

export type Rule = { days: number; refund: number }; // cancel this many days or more before check-in, get this % back
export type Policy = { rules: Rule[]; cleanBack: boolean; note: string; airbnb: Short | ""; airbnbLong: Long | "" };
export type PolicyForm = { rules: { days: string; refund: string }[]; cleanBack: boolean; note: string; airbnb: string; airbnbLong: string };

export const PRESETS: { name: string; rules: Rule[] }[] = [
  { name: "Flexible", rules: [{ days: 1, refund: 100 }] },
  { name: "Moderate", rules: [{ days: 5, refund: 100 }, { days: 0, refund: 50 }] },
  { name: "Limited", rules: [{ days: 14, refund: 100 }, { days: 7, refund: 50 }] },
  { name: "Firm", rules: [{ days: 30, refund: 100 }, { days: 7, refund: 50 }] },
];
// Airbnb's own, as its app words them. "Long" is 28 nights or more.
export const AIRBNB_SHORT = [
  { key: "flexible", name: "Flexible", free: 1 }, { key: "moderate", name: "Moderate", free: 5 },
  { key: "limited", name: "Limited", free: 14 }, { key: "firm", name: "Firm", free: 30 },
] as const;
export const AIRBNB_LONG = [{ key: "firm_long", name: "Firm long term" }, { key: "strict_long", name: "Strict long term" }] as const;
type Short = (typeof AIRBNB_SHORT)[number]["key"];
type Long = (typeof AIRBNB_LONG)[number]["key"];
const LONG = 28;
export const MOST_RULES = 6;

const sorted = (rules: Rule[]) => [...rules].sort((a, b) => b.days - a.days);
const whole = (x: unknown, max: number) => { const t = String(x ?? "").trim(), n = Number(t); return t && Number.isInteger(n) && n >= 0 && n <= max ? n : null; };

export function readPolicy(f: PolicyForm): { error: string } | { policy: Policy } {
  if (!Array.isArray(f?.rules) || !f.rules.length) return { error: "Add at least one rule." };
  if (f.rules.length > MOST_RULES) return { error: `${MOST_RULES} rules is the most you can have.` };
  const rules: Rule[] = [];
  for (const r of f.rules) {
    const days = whole(r?.days, 365), refund = whole(r?.refund, 100);
    if (days === null) return { error: "Use a whole number of days, from 0 to 365." };
    if (refund === null) return { error: "Refunds go from 0 to 100 percent." };
    if (rules.some((x) => x.days === days)) return { error: `You have two rules for ${days} days. Keep one.` };
    rules.push({ days, refund });
  }
  const list = sorted(rules), odd = list.findIndex((r, i) => i > 0 && r.refund > list[i - 1].refund);
  if (odd > 0) return { error: `Cancelling ${list[odd].days} days before gets more back than ${list[odd - 1].days} days before. Swap those refunds.` };
  const note = String(f.note ?? "").trim();
  if (note.length > 1000) return { error: "That note is too long. Shorten it a little." };
  const airbnb = AIRBNB_SHORT.find((x) => x.key === f.airbnb)?.key ?? "", airbnbLong = AIRBNB_LONG.find((x) => x.key === f.airbnbLong)?.key ?? "";
  return { policy: { rules: list, cleanBack: f.cleanBack === true, note, airbnb, airbnbLong } };
}

/** What a guest gets back, in percent. Later than every rule means nothing. */
export const refundFor = (p: Policy, daysBefore: number) => sorted(p.rules).find((r) => daysBefore >= r.days)?.refund ?? 0;

const back = (n: number) => (n === 100 ? "full refund" : n ? `${n}% refund` : "no refund");
const some = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
/** The policy in plain words, one line for each part. */
export function policyLines(p: Policy): string[] {
  const list = sorted(p.rules), last = list[list.length - 1];
  const lines = list.map((r, i) => {
    const top = i ? list[i - 1].days - 1 : null;
    const when = top === null ? (r.days ? `${some(r.days)} or more before check-in` : "Any time before check-in")
      : !r.days ? `Less than ${some(top + 1)} before check-in` : top === r.days ? `${some(r.days)} before check-in` : `${r.days} to ${some(top)} before check-in`;
    return `${when}: ${back(r.refund)}`;
  });
  if (last.days) lines.push(`Less than ${some(last.days)} before check-in: no refund`);
  if (p.cleanBack && (last.days || last.refund < 100)) lines.push("The cleaning fee is always refunded");
  return lines;
}
export const policyText = (p: Policy) => ["Cancellation policy", ...policyLines(p).map((l) => `- ${l}`), ...(p.note ? ["", p.note] : [])].join("\n");

/** What the host's own policy says they'd keep, for a direct booking with a known amount. */
export function suggestKept(p: Policy | null, s: Pick<Stay, "source" | "payout" | "checkin">, cleanFee: number | null, cancelledOn: string) {
  if (!p || s.source !== "manual" || !s.payout) return null;
  const days = daysBetween(cancelledOn, s.checkin), refund = refundFor(p, days);
  const base = Math.max(0, s.payout - (p.cleanBack ? cleanFee ?? 0 : 0));
  return { days, refund, cleanBack: p.cleanBack && !!cleanFee && refund < 100, kept: Math.round(base * (100 - refund)) / 100 };
}

/** About what Airbnb will pay for a stay cancelled before check-in, under the policy the host picked there.
 *  The cleaning fee always goes back. Airbnb goes by the hour, so its own figure is the one that counts. */
export function guessAirbnb(p: Policy | null, s: Pick<Stay, "source" | "payout" | "checkin" | "nights">, cleanFee: number | null, cancelledOn: string) {
  const long = s.nights >= LONG, key = long ? p?.airbnbLong : p?.airbnb;
  if (s.source !== "airbnb" || !s.payout || !key || s.nights < 1) return null;
  const days = daysBetween(cancelledOn, s.checkin), n = s.nights;
  const half = days >= 7 ? 0.5 : 1;
  const share = key === "firm_long" ? (days >= 30 ? 0 : Math.min(30, n) / n)
    : key === "strict_long" ? Math.min(30, n) / n
      : days >= AIRBNB_SHORT.find((x) => x.key === key)!.free ? 0
        : key === "flexible" ? 1 / n : key === "moderate" ? (1 + (n - 1) / 2) / n : half;
  return { days, name: [...AIRBNB_SHORT, ...AIRBNB_LONG].find((x) => x.key === key)!.name, kept: Math.round(Math.max(0, s.payout - (cleanFee ?? 0)) * share * 100) / 100 };
}

/** What's stored, turned back into a policy. */
export const rowToPolicy = (r: { rules: Rule[]; clean_back: boolean; note: string; airbnb: string; airbnb_long: string } | null): Policy | null =>
  r && { rules: sorted(r.rules), cleanBack: r.clean_back, note: r.note, airbnb: r.airbnb as Policy["airbnb"], airbnbLong: r.airbnb_long as Policy["airbnbLong"] };
