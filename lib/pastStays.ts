import { addDays, daysBetween, isDate } from "./dates.ts";
import type { Platform } from "./setup.ts";

// Reads the bookings out of a file downloaded from Airbnb, Booking.com or Stayz, or our own template.
// The sites change their files and don't say how they're laid out, so columns are found by their
// headings, and the host can point to the right one when that doesn't work.

export type Site = Platform | "manual";
export const ROLES = [
  ["checkin", "Check-in"], ["checkout", "Check-out"], ["nights", "Nights"], ["name", "Guest name"], ["payout", "What you were paid"], ["price", "Price before fees"],
  ["commission", "Site's fee"], ["fee", "Payment fee"], ["paid", "Date paid"], ["ref", "Booking number"], ["listing", "Home"], ["status", "Status"],
  ["type", "Type of payment"], ["guests", "Number of guests"], ["children", "Children"], ["currency", "Currency"], ["site", "Booked through"],
] as const;
export type Role = (typeof ROLES)[number][0];
export type Columns = Partial<Record<Role, number>>;

// Best match first.
const HEADINGS: Record<Role, string[]> = {
  checkin: ["check in", "checkin", "check in date", "checkin date", "arrival", "arrival date", "start date", "stay start date", "from"],
  checkout: ["check out", "checkout", "check out date", "checkout date", "departure", "departure date", "end date", "stay end date", "to"],
  nights: ["nights", "of nights", "number of nights", "room nights", "duration nights", "length of stay"],
  name: ["guest name", "guest names", "guest name s", "guest", "traveler name", "traveller name", "traveler", "traveller", "booker name", "booked by", "name"],
  payout: ["what you were paid", "net payout", "payout amount", "your payout", "host payout", "total payout", "net amount", "net", "earnings", "your earnings", "amount", "payout", "paid out"],
  price: ["final amount", "gross booking amount", "gross earnings", "gross amount", "gross", "total price", "price", "original amount", "booking amount", "total amount"],
  commission: ["commission amount", "commission", "commission and fees", "host service fee", "service fee", "host fee", "deductions"],
  fee: ["payments service fee", "payment service fee", "payment charge", "payment processing fee", "payment fee"],
  paid: ["date paid", "paid on", "payout date", "payment date", "disbursement date", "date"],
  ref: ["confirmation code", "book number", "booking number", "reservation number", "reservation id", "reference number", "booking id", "confirmation number"],
  listing: ["home", "listing", "listing name", "listing s nickname", "property name", "property", "accommodation name", "unit type", "property id"],
  status: ["status", "reservation status", "booking status"],
  type: ["type", "transaction type"],
  guests: ["guests", "persons", "people", "number of guests", "of adults", "adults"],
  children: ["of children", "children"],
  currency: ["currency", "payout currency", "currency code"],
  site: ["booked through", "source", "channel", "platform"],
};
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function guessColumns(headings: string[]): Columns {
  const have = headings.map(plain), cols: Columns = {};
  for (const [role] of ROLES) {
    const hit = HEADINGS[role].map((h) => have.indexOf(h)).find((i) => i >= 0);
    if (hit !== undefined) cols[role] = hit;
  }
  // "Amount" beside a commission is what the guest paid, not what reached the host.
  if (cols.payout !== undefined && have[cols.payout] === "amount" && have.some((h) => h.startsWith("commission"))) {
    cols.price ??= cols.payout;
    delete cols.payout;
  }
  if (cols.children !== undefined && cols.guests !== undefined && !have[cols.guests].endsWith("adults")) delete cols.children;
  return cols;
}
export const ready = (c: Columns) => c.checkin !== undefined && (c.checkout !== undefined || c.nights !== undefined);

/** The headings and the rows under them. Some files start with a title or a date range. */
export function splitTable(rows: string[][]): { headings: string[]; rows: string[][] } {
  const full = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
  let best = 0, most = 0;
  full.slice(0, 25).forEach((r, i) => { const n = Object.keys(guessColumns(r)).length; if (n > most) { most = n; best = i; } });
  return { headings: full[best] ?? [], rows: full.slice(best + 1) };
}

/** Comma, semicolon or tab separated text. */
export function readCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, ""), top = t.slice(0, 4000);
  const by = [",", ";", "\t"].map((c) => [c, top.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (t[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === by) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      rows.push([...row, cell]); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** "$1,234.50", "1.234,50 AUD" or "(20.00)". Null when there's no number. */
export function readAmount(t: string): number | null {
  let n = t.replace(/[^\d.,()\-−]/g, "").replace("−", "-");
  const minus = /^\(.*\)$/.test(n) || n.includes("-");
  n = n.replace(/[()\-]/g, "").replace(/[.,]+$/, "");
  if (!/\d/.test(n)) return null;
  const cut = Math.max(n.lastIndexOf("."), n.lastIndexOf(","));
  // One mark with three digits after it is a thousand, not a fraction.
  const only = cut >= 0 && !/[.,]/.test(n.slice(0, cut)), many = cut >= 0 && n.split(n[cut]).length > 2;
  const whole = cut < 0 || (n.length - cut === 4 && (only || many) && !n.startsWith("0"));
  const value = Number(whole ? n.replace(/[.,]/g, "") : `${n.slice(0, cut).replace(/[.,]/g, "")}.${n.slice(cut + 1)}`);
  return Number.isFinite(value) ? (minus ? -value : value) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SLASHED = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b/;
export type Order = "dmy" | "mdy";
export function readDate(text: string, order: Order): string {
  const t = text.trim(), pad = (n: string | number) => String(n).padStart(2, "0"), year = (y: string) => (y.length === 2 ? "20" + y : y);
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/), d = "";
  if (m) d = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  else if ((m = t.match(SLASHED))) d = `${year(m[3])}-${order === "dmy" ? `${pad(m[2])}-${pad(m[1])}` : `${pad(m[1])}-${pad(m[2])}`}`;
  else {
    const day = t.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,? +/i, "");
    const a = day.match(/^(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3})[a-z]*\.?,?[ -](\d{4}|\d{2})\b/i), b = day.match(/^([a-z]{3})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/i);
    const [dd, mon, y] = a ? [a[1], a[2], a[3]] : b ? [b[2], b[1], b[3]] : ["", "", ""];
    const n = MONTHS.indexOf(mon.toLowerCase()) + 1;
    if (n) d = `${year(y)}-${pad(n)}-${pad(dd)}`;
  }
  return isDate(d) && d >= "2000-01-01" && d < "2100-01-01" ? d : "";
}

/** Is 3/4 the 3rd of April or March 4th? "sure" when the file settles it, "none" when it never comes up. */
export function dateOrder(rows: string[][], c: Columns, fallback: Order): { order: Order; sure: boolean; none: boolean } {
  let first = false, second = false, any = false;
  const fits: Record<Order, number> = { dmy: 0, mdy: 0 };
  for (const r of rows) {
    for (const i of [c.checkin, c.checkout, c.paid]) {
      const m = i === undefined ? null : (r[i] ?? "").match(SLASHED);
      if (!m) continue;
      any = true;
      if (+m[1] > 12) first = true;
      if (+m[2] > 12) second = true;
    }
    if (c.checkin === undefined || c.checkout === undefined) continue;
    const nights = c.nights === undefined ? 0 : Number(r[c.nights]);
    for (const o of ["dmy", "mdy"] as const) {
      const a = readDate(r[c.checkin] ?? "", o), b = readDate(r[c.checkout] ?? "", o), n = a && b ? daysBetween(a, b) : 0;
      if (n > 0 && (nights ? n === nights : n < 60)) fits[o]++;
    }
  }
  if (!any) return { order: fallback, sure: true, none: true };
  if (first !== second) return { order: first ? "dmy" : "mdy", sure: true, none: false };
  if (fits.dmy !== fits.mdy) return { order: fits.dmy > fits.mdy ? "dmy" : "mdy", sure: false, none: false };
  return { order: fallback, sure: false, none: false };
}

export function guessSite(headings: string[], rows: string[][], c: Columns): Site | "" {
  const have = headings.map(plain), refs = c.ref === undefined ? [] : rows.map((r) => r[c.ref!] ?? "");
  if (c.site !== undefined) return "manual"; // our template says it line by line
  if (refs.some((x) => /^HM[A-Z0-9]{6,10}$/.test(x)) || have.includes("confirmation code")) return "airbnb";
  if (refs.some((x) => /^HA-/i.test(x)) || have.some((h) => /^travell?er/.test(h)) || have.includes("gross booking amount")) return "stayz";
  if (have.includes("book number") || refs.some((x) => /^\d{10}$/.test(x))) return "booking";
  return "";
}
const siteOf = (t: string): Site => { const s = plain(t); return s.includes("airbnb") ? "airbnb" : s.includes("booking com") ? "booking" : /stayz|vrbo|homeaway/.test(s) ? "stayz" : "manual"; };

export type FileStay = { ref: string; name: string; checkin: string; checkout: string; guests: number | null; payout: number | null; paidOn: string | null; listing: string; source: Site };
export type LeftOut = { what: string; why: string };
export type Read = { stays: FileStay[]; left: LeftOut[]; beforeFees: boolean };

/** One line per stay. Sites split some stays over several payments, so those are added up. */
export function readStays(rows: string[][], c: Columns, o: { order: Order; site: Site; currency: string }): Read {
  const left: LeftOut[] = [], groups = new Map<string, FileStay & { gone: boolean }>(), seen = new Set<string>();
  let beforeFees = false;
  for (const r of rows) {
    const at = (role: Role) => (c[role] === undefined ? "" : (r[c[role]!] ?? "").trim());
    const line = JSON.stringify(r);
    if (seen.has(line)) continue; // the same line twice
    seen.add(line);
    if (/^(payout|total)\b/i.test(at("type")) && !at("ref")) continue; // money moved to the bank, not a stay
    const name = at("name").slice(0, 120), ref = at("ref").slice(0, 40), listing = at("listing").slice(0, 200);
    const what = [name || ref, at("checkin")].filter(Boolean).join(", ");
    if (!at("checkin") && !at("checkout")) { if (name || ref) left.push({ what, why: "No dates" }); continue; }
    const checkin = readDate(at("checkin"), o.order), nights = Number(at("nights"));
    const checkout = readDate(at("checkout"), o.order) || (checkin && Number.isInteger(nights) && nights > 0 ? addDays(checkin, nights) : "");
    if (!checkin || !checkout || checkout <= checkin || daysBetween(checkin, checkout) > 400) { left.push({ what, why: "The dates don't make sense" }); continue; }

    const code = (at("currency") || (at("payout") || at("price")).match(/\b[A-Z]{3}\b/)?.[0] || "").toUpperCase();
    if (/^[A-Z]{3}$/.test(code) && code !== o.currency) { left.push({ what, why: `In ${code}, and your app uses ${o.currency}` }); continue; }
    let payout = readAmount(at("payout"));
    if (payout == null) {
      const price = readAmount(at("price")), cut = readAmount(at("commission"));
      if (price != null) {
        payout = price - Math.abs(cut ?? 0) - Math.abs(readAmount(at("fee")) ?? 0);
        if (cut == null && !/cancel/i.test(at("status"))) beforeFees = true;
      }
    }
    const people = Math.round(readAmount(at("guests")) ?? 0) + Math.round(readAmount(at("children")) ?? 0);
    const gone = /cancel|no.?show|declin|denied|expired/i.test(at("status"));
    const source = c.site === undefined ? o.site : siteOf(at("site"));
    const key = ref ? `${source} ${ref}` : `${source} ${checkin} ${checkout} ${name} ${listing}`, old = groups.get(key), paidOn = readDate(at("paid"), o.order) || null;
    if (!old) groups.set(key, { ref, name, checkin, checkout, guests: people >= 1 && people <= 99 ? people : null, payout, paidOn, listing, source, gone });
    else {
      if (payout != null) old.payout = (old.payout ?? 0) + payout;
      if (checkin < old.checkin) old.checkin = checkin;
      if (checkout > old.checkout) old.checkout = checkout;
      if (paidOn && (!old.paidOn || paidOn < old.paidOn)) old.paidOn = paidOn;
      old.name ||= name;
      old.gone = old.gone && gone;
    }
  }
  const stays: FileStay[] = [];
  for (const { gone, ...s } of groups.values()) {
    const what = [s.name || s.ref, s.checkin].filter(Boolean).join(", ");
    if (gone) { left.push({ what, why: "Cancelled" }); continue; }
    if (s.payout != null) {
      s.payout = Math.round(s.payout * 100) / 100;
      if (s.payout < 0) { left.push({ what, why: "The payout comes to less than zero" }); continue; }
      if (s.payout > 9999999) s.payout = null;
    }
    if (!s.payout) s.paidOn = null;
    stays.push(s);
  }
  return { stays: stays.sort((a, b) => a.checkin.localeCompare(b.checkin)), left, beforeFees };
}

// ---- comparing with what's already here

export type Known = { id: string; property_id: string; source: Site; ref: string; guest_name: string; checkin: string; checkout: string; guests: number | null; payout: number | null; paid_on: string | null; cancelled_at: string | null; hidden: boolean };
export type Row = Omit<FileStay, "listing"> & { home: string };
export type Fill = Partial<{ guest_name: string; guests: number; payout: number; paid_on: string; ref: string }>;
export type Plan = { add: Row[]; fill: { id: string; row: Row; set: Fill }[]; same: Row[]; left: { row: Row; why: string }[] };

/** What to add, what to fill in, and what to leave. Nothing already typed in is ever changed. */
export function planImport(rows: Row[], known: Known[], o: { from: string; today: string; assumePaid: boolean }): Plan {
  const plan: Plan = { add: [], fill: [], same: [], left: [] }, used = new Set<string>();
  for (const r of rows) {
    const row = { ...r, paidOn: r.paidOn && r.paidOn <= o.today ? r.paidOn : null };
    if (row.checkout <= o.from && !(row.paidOn && row.paidOn >= o.from)) { plan.left.push({ row, why: "Before your start date" }); continue; }
    const here = known.filter((k) => k.property_id === row.home && !used.has(k.id));
    const match = here.find((k) => row.ref && k.ref === row.ref)
      ?? here.filter((k) => k.checkin === row.checkin && k.checkout === row.checkout && (!k.ref || !row.ref) && (k.source === row.source || k.source === "manual" || row.source === "manual"))
        .sort((a, b) => Number(!!a.cancelled_at || a.hidden) - Number(!!b.cancelled_at || b.hidden))[0];
    if (match) {
      used.add(match.id);
      if (match.cancelled_at || match.hidden) { plan.left.push({ row, why: match.hidden ? "You've hidden this one" : "Marked as cancelled in the app" }); continue; }
      const set: Fill = {};
      if (!match.guest_name && row.name) set.guest_name = row.name;
      if (match.guests == null && row.guests) set.guests = row.guests;
      if (!match.ref && row.ref) set.ref = row.ref;
      if (match.payout == null && row.payout) set.payout = row.payout;
      if (!match.paid_on && row.paidOn) set.paid_on = row.paidOn;
      if (Object.keys(set).length) plan.fill.push({ id: match.id, row, set });
      else plan.same.push(row);
      continue;
    }
    if (row.checkout >= o.today) { plan.left.push({ row, why: "Not finished yet, so your calendar link brings it in" }); continue; }
    const over = (a: string, b: string) => a < row.checkout && b > row.checkin;
    const clash = known.find((k) => k.property_id === row.home && !k.cancelled_at && !k.hidden && over(k.checkin, k.checkout));
    if (clash || plan.add.some((x) => x.home === row.home && over(x.checkin, x.checkout))) {
      plan.left.push({ row, why: `Shares nights with ${clash ? `${clash.guest_name || "a stay"} already in the app` : "another stay in this file"}` });
      continue;
    }
    plan.add.push({ ...row, paidOn: row.paidOn ?? (row.payout && o.assumePaid ? addDays(row.checkin, 1) : null) });
  }
  return plan;
}

/** The home a name in the file belongs to, when it's clear. */
export function matchHome(listing: string, homes: { id: string; name: string }[]): string {
  const want = plain(listing), hit = homes.filter((h) => { const n = plain(h.name); return n && want && (want.includes(n) || n.includes(want)); });
  return hit.length === 1 ? hit[0].id : "";
}

export const TEMPLATE = "\uFEFFCheck-in,Check-out,Guest name,Number of guests,What you were paid,Date paid,Booked through,Home\r\n2026-07-03,2026-07-06,Example (delete this line),2,650.00,2026-07-04,Direct,\r\n";
