import { addDays, daysBetween, formatTime, longDate } from "./dates.ts";
import { liveStays, plural, type Stay } from "./stays.ts";

// Messages to guests: filling in templates, and working out which are due.
// Nothing is sent from here. The host copies each one into the booking site.

export const EVENTS = [
  { key: "booked", label: "When they book" },
  { key: "checkin", label: "Around check-in" },
  { key: "checkout", label: "Around check-out" },
  { key: "ask", label: "Only when I pick it" },
] as const;
export type Event = (typeof EVENTS)[number]["key"];
/** How far each kind can be from its date. The database holds the same limits. */
export const LIMITS: Record<Event, [number, number]> = { booked: [0, 0], checkin: [-30, 14], checkout: [-14, 7], ask: [0, 0] };

export type Template = { id: string; title: string; body: string; event: Event; days: number; created_at: string };
export type Info = { address: string; getting_in: string; wifi_name: string; wifi_password: string; parking: string; good_to_know: string };
export const BLANK_INFO: Info = { address: "", getting_in: "", wifi_name: "", wifi_password: "", parking: "", good_to_know: "" };
export type Log = { booking_id: string; template_id: string; for_date: string; skipped: boolean; sent_at: string };
export type Place = { id: string; name: string; times: { checkin: string; checkout: string }; info: Info; guide?: string };

type Facts = { stay: Stay; place: Place; host: string };
const FILLS: { key: string; value: (f: Facts) => string; info?: true; guide?: true }[] = [
  { key: "first name", value: ({ stay }) => firstName(stay) || "there" },
  { key: "home", value: ({ place }) => place.name },
  { key: "check-in date", value: ({ stay }) => longDate(stay.checkin) },
  { key: "check-in time", value: ({ place }) => formatTime(place.times.checkin) },
  { key: "check-out date", value: ({ stay }) => longDate(stay.checkout) },
  { key: "check-out time", value: ({ place }) => formatTime(place.times.checkout) },
  { key: "nights", value: ({ stay }) => plural(stay.nights, "night") },
  { key: "your name", value: ({ host }) => host.trim() },
  { key: "address", value: ({ place }) => place.info.address, info: true },
  { key: "getting in", value: ({ place }) => place.info.getting_in, info: true },
  { key: "door code", value: ({ stay }) => stay.doorCode },
  { key: "wifi name", value: ({ place }) => place.info.wifi_name, info: true },
  { key: "wifi password", value: ({ place }) => place.info.wifi_password, info: true },
  { key: "parking", value: ({ place }) => place.info.parking, info: true },
  { key: "good to know", value: ({ place }) => place.info.good_to_know, info: true },
  { key: "guest guide", value: ({ place }) => place.guide ?? "", guide: true },
];
export const FILL_KEYS = FILLS.map((f) => f.key);
const SLOT = /\{([^{}\n]*)\}/g;
const find = (key: string) => FILLS.find((f) => f.key === key.trim().toLowerCase().replace(/\s+/g, " "));

export const firstName = (s: Stay) => s.typedName.trim().split(/\s+/)[0] ?? "";
/** Anything in {brackets} the app can't fill in. */
export const unknownFills = (body: string) => [...body.matchAll(SLOT)].filter((m) => !find(m[1])).map((m) => m[0]);

const gap = (key: string) => `[${key}]`;
/** The message for one guest. Blanks show as [address], so they can't slip through unnoticed. */
export const fill = (body: string, facts: Facts) =>
  body.replace(SLOT, (all, key: string) => { const f = find(key); return f ? f.value(facts) || gap(f.key) : all; });
/** Which blanks are still in the text. */
export const gaps = (text: string) => FILLS.filter((f) => text.includes(gap(f.key))).map((f) => ({ key: f.key, info: !!f.info, ...(f.guide && { guide: true }) }));

export const whenLabel = (t: Pick<Template, "event" | "days">) => {
  if (t.event === "ask") return "Only when you pick it";
  if (t.event === "booked") return "When they book";
  const on = t.event === "checkin" ? "check-in" : "check-out";
  return t.days ? `${plural(Math.abs(t.days), "day")} ${t.days < 0 ? "before" : "after"} ${on}` : `The day of ${on}`;
};

/** First and last day it makes sense to send this to this guest, and the date it hangs on. */
export function sendWindow(t: Template, s: Stay): { due: string; last: string; about: string } | null {
  if (t.event === "booked") {
    // Not for stays that were already in the calendar when it was first linked, or booked before this message existed.
    if (s.firstImport || !s.bookedOn || Date.parse(s.createdAt) < Date.parse(t.created_at) || s.bookedOn > s.checkin) return null;
    return { due: s.bookedOn, last: [addDays(s.bookedOn, 7), s.checkin].sort()[0], about: s.bookedOn };
  }
  if (t.event === "checkin") {
    const due = addDays(s.checkin, t.days);
    if (t.days < 0) return { due, last: s.checkin, about: s.checkin };
    if (due >= s.checkout) return null; // they've gone by then
    return { due, last: [addDays(due, 2), addDays(s.checkout, -1)].sort()[0], about: s.checkin };
  }
  if (t.event === "checkout") {
    if (t.days >= 0) return { due: addDays(s.checkout, t.days), last: addDays(s.checkout, t.days + 5), about: s.checkout };
    return { due: [addDays(s.checkout, t.days), s.checkin].sort()[1], last: s.checkout, about: s.checkout };
  }
  return null;
}

export type Due = { stay: Stay; template: Template; due: string; about: string; moved: boolean };
const SOON = 7;

/** What to send now, and what's coming in the next week. */
export function outbox(stays: Stay[], templates: Template[], log: Log[], today: string): { now: Due[]; soon: Due[] } {
  const sent = new Map(log.map((l) => [l.booking_id + l.template_id, l.for_date]));
  const now: Due[] = [], soon: Due[] = [];
  for (const stay of liveStays(stays)) for (const template of templates) {
    const w = sendWindow(template, stay), was = sent.get(stay.id + template.id);
    if (!w || w.last < today || was === w.about) continue;
    // A thank-you for booking isn't due twice, whatever happens to the dates.
    if (was && template.event === "booked") continue;
    const item = { stay, template, due: w.due, about: w.about, moved: !!was };
    if (w.due <= today) now.push(item);
    else if (daysBetween(today, w.due) <= SOON) soon.push(item);
  }
  const order = (a: Due, b: Due) => a.due.localeCompare(b.due) || a.stay.checkin.localeCompare(b.stay.checkin);
  return { now: now.sort(order), soon: soon.sort(order) };
}

/** Where to paste it. Airbnb's calendar gives each stay's code; the others only have a front door. */
export function siteLink(s: Stay): { label: string; url: string } | null {
  if (s.source === "airbnb") return { label: "Airbnb", url: /^[A-Z0-9]{6,20}$/.test(s.ref) ? `https://www.airbnb.com/hosting/reservations/details/${s.ref}` : "https://www.airbnb.com/hosting" };
  if (s.source === "booking") return { label: "Booking.com", url: "https://admin.booking.com/" };
  if (s.source === "stayz") return { label: "Stayz", url: "https://www.stayz.com.au/" };
  return null;
}

export type TemplateForm = { id?: string; title: string; body: string; event: string; days: string; side: "before" | "on" | "after" };
export function readTemplate(f: TemplateForm): { error: string } | { row: Pick<Template, "title" | "body" | "event" | "days"> } {
  const title = String(f.title ?? "").trim(), body = String(f.body ?? "").trim();
  const event = EVENTS.find((e) => e.key === f.event)?.key;
  if (!title) return { error: "Give it a name, like Check-in details." };
  if (!body) return { error: "Write the message first." };
  if (title.length > 60 || body.length > 3000) return { error: "That's too long. Shorten it a little." };
  if (!event) return { error: "Pick when to send it." };
  const odd = unknownFills(body)[0];
  if (odd) return { error: `${odd} isn't something the app can fill in. Pick one from the buttons under the message.` };
  let days = 0;
  if ((event === "checkin" || event === "checkout") && f.side !== "on") {
    const n = Number(f.days), [min, max] = LIMITS[event], most = f.side === "before" ? -min : max;
    if (!String(f.days ?? "").trim() || !Number.isInteger(n) || n < 1 || n > most) return { error: `Use a whole number of days, from 1 to ${most}.` };
    days = f.side === "before" ? -n : n;
  }
  return { row: { title, body, event, days } };
}
