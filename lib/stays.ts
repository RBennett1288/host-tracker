import { addDays, dateOf, daysBetween, niceDate, toMinutes } from "./dates.ts";
import type { Comms, Condition } from "./review.ts";
import { one, PLATFORMS, type One, type Platform } from "./setup.ts";

// Everything the pages work out from the list of bookings.

export type BookingRow = {
  id: string;
  property_id: string;
  source: "manual" | Platform;
  ref?: string;
  created_at?: string;
  guest_name: string;
  checkin: string;
  checkout: string;
  guests: number | null;
  payout: number | null;
  paid_on: string | null;
  dog: boolean;
  notes: string;
  acked_at: string | null;
  cancelled_at: string | null;
  kept?: number | null;
  hidden: boolean;
  door_code?: string;
  door_set_at?: string | null;
  cleans: One<{ id: string; host_cleans: boolean; cleaner_id: string | null; done_at: string | null; confirmed_at?: string | null; report_off?: boolean; clean_availability?: { cleaner_id: string; free: boolean }[]; closeouts?: One<{ cleaner_name: string; damage: boolean; guest_condition: string; guest_ticks: string[]; guest_note: string }> }>;
  guest_reviews?: One<{ guest_condition: string; guest_ticks: string[]; communication: string; body: string; done_at: string | null }>;
};

export type Stay = {
  id: string;
  propertyId: string;
  source: "manual" | Platform;
  ref: string; // the booking site's own code, if known
  createdAt: string;
  bookedOn: string; // the day it first showed up here
  firstImport: boolean; // already in the calendar when it was linked
  from: string; // "Airbnb", or "" when typed in
  name: string; // what to call them
  typedName: string;
  checkin: string;
  checkout: string;
  nights: number;
  guests: number | null;
  payout: number | null;
  paidOn: string | null;
  dog: boolean;
  notes: string;
  isNew: boolean; // not yet ticked "Got it"
  cancelled: boolean;
  cancelledOn: string; // the day, or ""
  kept: number | null; // what the host keeps from a cancelled stay, once they've said
  hidden: boolean;
  doorCode: string; // what this guest uses to get in, or ""
  doorSet: boolean; // their own code is on the lock
  hostCleans: boolean;
  mail: "" | "sent" | "failed" | "soon" | "waiting"; // has the cleaner been emailed about this clean?
  confirmed: "" | "yes" | "waiting"; // has the cleaner said they'll be there?
  reportOff: boolean; // the host doesn't need a report for this one
  late: boolean; // a day has gone by with no report
  hostLabel: string; // "You", or the host's name when a manager is looking
  cleanerId: string | null;
  cleaned: boolean;
  cleanId: string;
  closedBy: string; // the cleaner who sent a close-out, or ""
  damage: boolean;
  // How the cleaner found it, and the host's own review so far.
  found: { condition: Condition; ticks: string[]; note: string } | null;
  review: { condition: Condition; ticks: string[]; comms: Comms; body: string; done: boolean } | null;
  free: Record<string, boolean>; // what each cleaner answered, if they have
};

export function rowToStay(r: BookingRow, hostLabel = "You", zone = "Australia/Sydney"): Stay {
  const clean = one(r.cleans), closed = one(clean?.closeouts ?? null), rev = one(r.guest_reviews ?? null);
  const from = PLATFORMS.find((p) => p.key === r.source)?.label ?? "";
  return {
    id: r.id,
    propertyId: r.property_id,
    source: r.source,
    ref: r.ref ?? "",
    createdAt: r.created_at ?? "",
    bookedOn: r.created_at ? dateOf(r.created_at, zone) : "",
    firstImport: r.source !== "manual" && !!r.acked_at && r.acked_at === r.created_at,
    from,
    name: r.guest_name || (from ? `${from} guest` : "Guest"),
    typedName: r.guest_name,
    checkin: r.checkin,
    checkout: r.checkout,
    nights: daysBetween(r.checkin, r.checkout),
    guests: r.guests,
    payout: r.payout == null ? null : Number(r.payout),
    paidOn: r.paid_on,
    dog: r.dog,
    notes: r.notes,
    isNew: !r.acked_at,
    cancelled: !!r.cancelled_at,
    cancelledOn: r.cancelled_at ? dateOf(r.cancelled_at, zone) : "",
    kept: r.kept == null ? null : Number(r.kept),
    hidden: r.hidden,
    doorCode: r.door_code ?? "",
    doorSet: !!r.door_set_at,
    hostCleans: !!clean?.host_cleans,
    hostLabel,
    mail: "",
    confirmed: clean?.confirmed_at ? "yes" : "",
    reportOff: !!clean?.report_off,
    late: false,
    cleanerId: clean?.cleaner_id ?? null,
    cleaned: !!clean?.done_at,
    cleanId: clean?.id ?? "",
    closedBy: closed?.cleaner_name ?? "",
    damage: !!closed?.damage,
    found: closed ? { condition: closed.guest_condition as Condition, ticks: closed.guest_ticks, note: closed.guest_note } : null,
    review: rev && { condition: rev.guest_condition as Condition, ticks: rev.guest_ticks, comms: rev.communication as Comms, body: rev.body, done: !!rev.done_at },
    free: Object.fromEntries((clean?.clean_availability ?? []).map((a) => [a.cleaner_id, a.free])),
  };
}

/** Real stays only, in order. */
export const liveStays = (stays: Stay[]) =>
  stays.filter((s) => !s.cancelled && !s.hidden).sort((a, b) => a.checkin.localeCompare(b.checkin) || a.checkout.localeCompare(b.checkout));

export const stayingNow = (live: Stay[], today: string) => live.find((s) => s.checkin <= today && s.checkout > today);
export const nextIn = (live: Stay[], today: string) => live.find((s) => s.checkin >= today && s !== stayingNow(live, today));
export const nextAfter = (live: Stay[], stay: Stay) => live.find((s) => s.id !== stay.id && s.checkin >= stay.checkout);
export const noCleaner = (s: Stay) => !s.hostCleans && !s.cleanerId && !s.cleaned;

/** The clean to deal with first: one left unfinished this past week, or the next check-out. */
export const nextClean = (live: Stay[], today: string) =>
  [...live].sort((a, b) => a.checkout.localeCompare(b.checkout)).find((s) => !s.cleaned && daysBetween(today, s.checkout) >= -7);

export type Times = { checkin: string; checkout: string; cleanHours: number }; // "15:00:00", "10:00:00", 3

/** The hours a cleaner has between one guest leaving and the next arriving. */
export const cleanWindow = (t: Times, stay: Stay, next: Stay | undefined) => jobWindow(t, next?.checkin === stay.checkout);
export function jobWindow(t: Times, same: boolean) {
  const out = toMinutes(t.checkout), arrive = toMinutes(t.checkin);
  const gap = Math.max(0, arrive - out) / 60;
  return { out, end: same ? arrive : out + t.cleanHours * 60, same, gap, tight: same && gap < t.cleanHours };
}

/** A day after the clean should have finished, with nothing from the cleaner. Reports can be sent for a week. */
export function reportLate(s: Stay, t: Times, today: string, minutes: number) {
  const days = daysBetween(s.checkout, today);
  return !!s.cleanerId && !s.closedBy && !s.reportOff && days <= 7 && days * 1440 + minutes >= toMinutes(t.checkout) + t.cleanHours * 60 + 1440;
}

/** Pairs of stays that share a night. */
export function clashes(live: Stay[]): [Stay, Stay][] {
  const found: [Stay, Stay][] = [];
  live.forEach((a, i) => live.slice(i + 1).forEach((b) => { if (b.checkin < a.checkout) found.push([a, b]); }));
  return found;
}

// Airbnb sends the money about a day after check-in. A direct guest's cancellation fee is owed straight away.
export const payoutDate = (s: Stay) => (s.cancelled && s.source === "manual" ? s.cancelledOn : addDays(s.checkin, 1));
/** What a stay brings in. Once it's cancelled that's whatever the host keeps; until they say, a payout they'd already ticked still counts. */
export const worth = (s: Stay) => (s.hidden ? 0 : !s.cancelled ? s.payout ?? 0 : s.kept ?? (s.paidOn ? s.payout ?? 0 : 0));
export const earns = (s: Stay) => worth(s) > 0;
export const paidInMonth = (stays: Stay[], month: string) =>
  stays.reduce((sum, s) => sum + (s.paidOn?.startsWith(month) ? worth(s) : 0), 0);

export type FeedRow = { property_id: string; platform: Platform; checked_at: string | null; ok_at: string | null; error: string; broken: boolean };
export const FEED_LABEL = Object.fromEntries(PLATFORMS.map((p) => [p.key, p.label])) as Record<Platform, string>;

/** A cleaner's close-out. */
export type Report = {
  clean_id: string; property_id: string; cleaner_name: string; clean_date: string; restock: string[];
  damage: boolean; damage_text: string; notes: string; photos: string[]; acked_at: string | null;
  guest_condition: Condition; guest_ticks: string[]; guest_note: string; photo_rooms?: string[]; // the room each photo is of, or ""
  answers?: { q: string; a: string }[]; // the host's own questions
  not_asked?: string[]; // "restock" or "damage", if the host had turned it off
};

export type Alert = { key: string; icon: string; title: string; text: string; date: string; tab: "today" | "bookings" | "clean" | "house" };

/** The "Needs attention" list for one property. */
export function alertsFor(o: {
  name: string; times: Times; stays: Stay[]; feeds: FeedRow[]; outOfStock: string[]; today: string; warningDays: number;
  reports?: Report[];
}): Alert[] {
  const live = liveStays(o.stays), list: Alert[] = [];
  const add = (a: Alert) => list.push(a);
  for (const [a, b] of clashes(live)) {
    if (b.checkout < o.today) continue;
    add({ date: b.checkin, key: `x${a.id}${b.id}`, icon: "🚨", title: "Double booking", text: ` at ${o.name}: ${a.name} (${niceDate(a.checkin)}) and ${b.name} (${niceDate(b.checkin)}) overlap`, tab: "bookings" });
  }
  for (const s of live) {
    const away = daysBetween(o.today, s.checkout);
    if (away >= 0 && away < o.warningDays && noCleaner(s)) {
      add({ date: s.checkout, key: `c${s.id}`, icon: "🧹", title: "No cleaner", text: ` for ${o.name} · ${niceDate(s.checkout)}, ${away ? `${away} day${away === 1 ? "" : "s"} away` : "today"} (${s.name} checks out)`, tab: "clean" });
    }
    if (s.confirmed === "waiting" && away >= 0 && away <= 2) {
      add({ date: s.checkout, key: `w${s.id}`, icon: "🧹", title: "Clean not confirmed", text: ` at ${o.name} · ${niceDate(s.checkout)}: your cleaner hasn't confirmed yet`, tab: "clean" });
    }
    if (s.late) add({ date: o.today, key: `r${s.id}`, icon: "📋", title: "No report from your cleaner", text: ` at ${o.name} · ${niceDate(s.checkout)}`, tab: "clean" });
    if (away >= 0 && away < Math.max(14, o.warningDays) && !s.cleaned) {
      const w = cleanWindow(o.times, s, nextAfter(live, s));
      if (w.tight) add({ date: s.checkout, key: `t${s.id}`, icon: "⏱️", title: "Tight changeover", text: ` at ${o.name} · ${niceDate(s.checkout)}: only ${w.gap}h between guests, a clean takes ${o.times.cleanHours}h`, tab: "clean" });
    }
    if (s.isNew && s.checkout >= o.today) add({ date: o.today, key: `n${s.id}`, icon: "🆕", title: "New booking", text: ` at ${o.name}: ${s.name}, ${niceDate(s.checkin)}`, tab: "today" });
  }
  for (const s of o.stays) {
    if (s.cancelled && !s.hidden && s.isNew && s.checkout >= o.today) add({ date: o.today, key: `z${s.id}`, icon: "❌", title: "Booking cancelled", text: ` at ${o.name}: ${s.name}, ${niceDate(s.checkin)}`, tab: "today" });
  }
  for (const r of o.reports ?? []) {
    if (r.damage && !r.acked_at) add({ date: o.today, key: `d${r.clean_id}`, icon: "🔨", title: "Damage reported", text: ` at ${o.name} · ${niceDate(r.clean_date)}: ${r.damage_text}`, tab: "clean" });
  }
  for (const f of o.feeds) {
    if (f.broken) add({ date: o.today, key: `f${f.platform}`, icon: "📅", title: `${FEED_LABEL[f.platform]} calendar`, text: ` for ${o.name}: ${f.error}`, tab: "bookings" });
  }
  if (o.outOfStock.length) add({ date: o.today, key: "s", icon: "🛒", title: "Out of stock", text: ` at ${o.name}: ${o.outOfStock.join(", ")}`, tab: "house" });
  return list;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Paid and expected payouts, grouped by month for the Money tab. */
export function payouts(stays: Stay[], today: string) {
  const all = stays.filter(earns);
  const paid = all.filter((s) => s.paidOn).sort((a, b) => b.paidOn!.localeCompare(a.paidOn!));
  const expected = all.filter((s) => !s.paidOn).sort((a, b) => a.checkin.localeCompare(b.checkin));
  const months = new Map<string, Stay[]>();
  for (const s of expected) {
    // Overdue ones stay in this month's list until they're ticked off.
    const month = [payoutDate(s).slice(0, 7), today.slice(0, 7)].sort()[1];
    months.set(month, [...(months.get(month) ?? []), s]);
  }
  const sum = (list: Stay[]) => list.reduce((t, s) => t + worth(s), 0);
  return { paid, expected, months: [...months].sort(([a], [b]) => a.localeCompare(b)), paidTotal: sum(paid), expectedTotal: sum(expected) };
}

/** The next time a monthly bill falls due. A 31st becomes the last day of a short month. */
export function nextDue(day: number, today: string): string {
  const [y, m] = today.split("-").map(Number);
  for (const add of [0, 1]) {
    const last = new Date(Date.UTC(y, m + add, 0)).getUTCDate();
    const due = new Date(Date.UTC(y, m - 1 + add, Math.min(day, last))).toISOString().slice(0, 10);
    if (due >= today) return due;
  }
  return today;
}

export const whoText = (s: Stay, cleaners: { id: string; name: string }[]) =>
  [s.hostCleans && s.hostLabel, cleaners.find((c) => c.id === s.cleanerId)?.name].filter(Boolean).join(" + ");

/** What laundry sent this month comes to. */
export const monthCost = (rows: { sent_on: string; cost: number | null }[], today: string) =>
  rows.reduce((sum, x) => sum + (x.sent_on.startsWith(today.slice(0, 7)) ? (x.cost ?? 0) : 0), 0);

/** How full a month is, as a percentage of every home's nights. */
export function filled(homes: Stay[][], month: string): number {
  const first = `${month}-01`, [y, m] = month.split("-").map(Number), nights = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = addDays(first, nights);
  const taken = homes.reduce((n, stays) => {
    const set = new Set<string>();
    for (const s of liveStays(stays)) for (let d = s.checkin > first ? s.checkin : first; d < s.checkout && d < end; d = addDays(d, 1)) set.add(d);
    return n + set.size;
  }, 0);
  return homes.length ? Math.round((taken / (nights * homes.length)) * 100) : 0;
}
