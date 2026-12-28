import { addDays, daysBetween } from "./dates.ts";
import { periodDates, total } from "./money.ts";
import { liveStays, type Stay } from "./stays.ts";
import { addMonths } from "./upkeep.ts";

// How the homes are doing, counted by the nights guests stay (the Money page goes by the day money arrives).

export type ReportHome = { id: string; name: string; since: string; stays: Stay[] };
/** A home counts from when it was added here, or from its first stay if that's earlier. */
export const startOf = (added: string, stays: Stay[]) => [added, ...liveStays(stays).map((s) => s.checkin)].sort()[0];

export const RANGES = ["month", "last", "next3", "past3", "year", "prev"] as const;
export type Range = (typeof RANGES)[number];
export function rangeDates(r: Range, today: string, country: string): [string, string] {
  const month = today.slice(0, 7) + "-01";
  if (r === "next3") return [month, addDays(addMonths(month, 3), -1)];
  if (r === "past3") return [addMonths(month, -3), addDays(month, -1)];
  const [from, to] = periodDates(r, today, country);
  return [from, r === "year" ? today : to]; // the year so far, or the empty months ahead would drag it down
}

const SITES = [["airbnb", "Airbnb"], ["booking", "Booking.com"], ["stayz", "Stayz"], ["manual", ""]] as const;
export type SiteLine = { source: Stay["source"]; from: string; stays: number; nights: number; earned: number; rate: number | null };
export type Summary = { booked: number; open: number; filled: number | null; earned: number; rate: number | null; stays: number; length: number | null; ahead: number | null; unpriced: number; sites: SiteLine[] };

/** The figures for these homes over these dates, both ends included. */
export function summary(homes: ReportHome[], [from, to]: [string, string]): Summary {
  const after = addDays(to, 1), sites = new Map<string, { stays: number; nights: number; priced: number; earned: number[] }>();
  let booked = 0, open = 0, unpriced = 0;
  const lengths: number[] = [], leads: number[] = [];
  for (const h of homes) {
    const start = h.since > from ? h.since : from;
    open += Math.max(0, daysBetween(start, after));
    const taken = new Set<string>(); // a double-booked night is still one night
    for (const s of liveStays(h.stays)) {
      const a = s.checkin > from ? s.checkin : from, b = s.checkout < after ? s.checkout : after, nights = daysBetween(a, b);
      if (nights <= 0) continue;
      for (let i = 0; i < nights; i++) taken.add(addDays(a, i));
      const x = sites.get(s.source) ?? { stays: 0, nights: 0, priced: 0, earned: [] };
      sites.set(s.source, x);
      x.stays++;
      x.nights += nights;
      if (s.payout == null) unpriced++;
      else { x.priced += nights; x.earned.push((s.payout * nights) / s.nights); }
      lengths.push(s.nights);
      if (s.source !== "manual" && !s.firstImport && s.bookedOn && s.bookedOn <= s.checkin) leads.push(daysBetween(s.bookedOn, s.checkin));
    }
    booked += taken.size;
  }
  const all = [...sites.values()], sum = (list: number[]) => list.reduce((n, x) => n + x, 0), mean = (list: number[]) => (list.length ? sum(list) / list.length : null);
  const earned = total([sum(all.flatMap((x) => x.earned))]), priced = sum(all.map((x) => x.priced));
  return {
    booked, open, filled: open ? Math.min(1, booked / open) : null, earned, rate: priced ? earned / priced : null, stays: lengths.length, length: mean(lengths), ahead: mean(leads), unpriced,
    sites: SITES.flatMap(([source, name]) => { const x = sites.get(source); return x ? [{ source, from: name, stays: x.stays, nights: x.nights, earned: total([sum(x.earned)]), rate: x.priced ? sum(x.earned) / x.priced : null }] : []; })
      .sort((a, b) => b.earned - a.earned || b.nights - a.nights),
  };
}

/** Five months back, this one, and six ahead. */
export function byMonth(homes: ReportHome[], today: string) {
  const now = today.slice(0, 7) + "-01";
  return Array.from({ length: 12 }, (_, i) => {
    const month = addMonths(now, i - 5);
    return { month, ...summary(homes, [month, addDays(addMonths(month, 1), -1)]) };
  });
}
/** A round number at or above the biggest, for the top of the chart. */
export function niceTop(max: number): number {
  if (max <= 0) return 100;
  const unit = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 10].map((x) => x * unit).find((x) => x >= max)!;
}
