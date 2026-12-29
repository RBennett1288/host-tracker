import { addDays, daysBetween, isDate } from "./dates.ts";
import { earns, nextDue, worth, type Stay } from "./stays.ts";
import { addMonths, type Job } from "./upkeep.ts";

// Costs, other income and the mortgage. Free of server code, so pages and tests can share it.

export const COSTS = ["Cleaning", "Linen and supplies", "Gas and utilities", "Repairs", "Furniture and setup", "Garden and pool", "Rubbish", "Insurance", "Rates and strata", "Phone and internet", "Booking fees", "Tax", "Other"];
export const INCOMES = ["Refund", "Paid back", "Direct booking", "Other"];

export type Item = {
  id: string; property_id: string | null; clean_id: string | null; kind: "cost" | "income"; what: string; category: string;
  amount: number; tax: number | null; on_date: string; receipt_path: string | null;
};
export type Payment = { id: string; property_id: string; month: string; amount: number; owed: number; paid_on: string };
export type JobMoney = Pick<Job, "id" | "property_id" | "title" | "done_on" | "cost" | "claim" | "claim_got" | "claim_on">;
export type LaundryMoney = { id: string; property_id: string; label: string; bags: number; sent_on: string; cost: number | null };
export type InvoiceMoney = { id: string; amount: number; clean_ids: string[]; paid_on: string | null; returned_at: string | null };
export type Books = { items: Item[]; payments: Payment[]; jobs: JobMoney[]; laundry: LaundryMoney[]; invoices?: InvoiceMoney[] };

/** Adds up without the stray fractions computers leave behind. */
export const total = (list: number[]) => list.reduce((n, x) => n + Math.round(x * 100), 0) / 100;

export type Line = {
  key: string; home: string | null; date: string; type: "payout" | "income" | "cost" | "mortgage";
  what: string; category: string; amount: number; tax: number | null; receipt: string | null;
  month?: string; // the month a mortgage payment is for
  item?: Item; href?: string; // where it was typed in, when that wasn't here
};

/** Every bit of money that has actually moved, newest first. */
export function moneyLines({ items, payments, jobs, laundry }: Books, stays: Stay[], today: string): Line[] {
  const plain = { tax: null, receipt: null };
  const list: Line[] = [
    ...stays.filter((s) => earns(s) && s.paidOn).map((s): Line => ({ ...plain, key: "s" + s.id, home: s.propertyId, date: s.paidOn!, type: "payout", what: s.name, category: s.cancelled ? "Cancellation fee" : "Guest payout", amount: worth(s) })),
    ...items.map((x): Line => ({ key: "i" + x.id, home: x.property_id, date: x.on_date, type: x.kind, what: x.what, category: x.category, amount: x.amount, tax: x.tax, receipt: x.receipt_path, item: x })),
    ...payments.map((x): Line => ({ ...plain, key: "p" + x.id, home: x.property_id, date: x.paid_on, type: "mortgage", what: "Mortgage or rent", category: "Mortgage or rent", amount: x.amount, month: x.month })),
    ...laundry.filter((x) => x.cost && x.sent_on <= today).map((x): Line => ({ ...plain, key: "l" + x.id, home: x.property_id, date: x.sent_on, type: "cost", what: `Laundry, ${x.label}'s clean`, category: "Linen and supplies", amount: x.cost!, href: `/cleaning/home/${x.property_id}` })),
    ...jobs.filter((x) => x.done_on && x.cost).map((x): Line => ({ ...plain, key: "j" + x.id, home: x.property_id, date: x.done_on!, type: "cost", what: x.title, category: "Repairs", amount: x.cost!, href: "/maintenance" })),
    ...jobs.filter((x) => x.claim === "paid" && x.claim_got && x.claim_on).map((x): Line => ({ ...plain, key: "c" + x.id, home: x.property_id, date: x.claim_on!, type: "income", what: `Guest paid back: ${x.title}`, category: "Paid back", amount: x.claim_got!, href: "/maintenance" })),
  ];
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

export function sums(lines: Line[]) {
  const of = (...types: Line["type"][]) => total(lines.filter((l) => types.includes(l.type)).map((l) => l.amount));
  const income = of("payout", "income"), costs = of("cost"), mortgage = of("mortgage");
  return { income, costs, mortgage, left: total([income, -costs, -mortgage]), tax: total(lines.filter((l) => l.type === "cost" && l.tax).map((l) => l.tax!)) };
}

/** What each kind of cost comes to, biggest first. */
export function byCategory(lines: Line[]): [string, number][] {
  const groups = new Map<string, number[]>();
  for (const l of lines) if (l.type === "cost") groups.set(l.category, [...(groups.get(l.category) ?? []), l.amount]);
  return [...groups].map(([k, v]): [string, number] => [k, total(v)]).sort((a, b) => b[1] - a[1]);
}

// ---- which dates to show

// When a person's tax year starts. Everywhere else it's 1 January.
const TAX_YEAR: Record<string, string> = { AU: "07-01", NZ: "04-01", GB: "04-06", IN: "04-01", ZA: "03-01" };
export const PERIODS = ["month", "last", "year", "prev", "all"] as const;
export type Period = (typeof PERIODS)[number];

/** First and last day of a period, both included. "all" has no ends. */
export function periodDates(p: Period, today: string, country: string): [string, string] {
  const month = today.slice(0, 7) + "-01";
  if (p === "all") return ["", "9999-12-31"];
  if (p === "month") return [month, addDays(addMonths(month, 1), -1)];
  if (p === "last") return [addMonths(month, -1), addDays(month, -1)];
  const starts = TAX_YEAR[country] ?? "01-01", y = +today.slice(0, 4);
  const from = `${today.slice(5) >= starts ? y : y - 1}-${starts}`;
  const first = p === "year" ? from : `${+from.slice(0, 4) - 1}-${starts}`;
  return [first, addDays(`${+first.slice(0, 4) + 1}-${starts}`, -1)];
}
/** Looking at one month, a mortgage payment counts in the month it's for, so paying early doesn't look like paying twice.
 *  Over a year it goes by the day it was paid, like everything else. */
export function within(lines: Line[], [from, to]: [string, string], oneMonth = false): Line[] {
  return lines.filter((l) => { const on = (oneMonth && l.month) || l.date; return on >= from && on <= to; });
}
/** Mortgage money sent in this month for a different one: [month, amount], earliest first. */
export function forOtherMonths(lines: Line[], [from, to]: [string, string]): [string, number][] {
  const groups = new Map<string, number[]>();
  for (const l of within(lines, [from, to])) if (l.month && (l.month < from || l.month > to)) groups.set(l.month, [...(groups.get(l.month) ?? []), l.amount]);
  return [...groups].map(([k, v]): [string, number] => [k, total(v)]).sort((a, b) => a[0].localeCompare(b[0]));
}

/** A spreadsheet for the accountant. */
export function csv(lines: Line[], homes: Record<string, string>, taxName: string): string {
  const cell = (x: string | number | null) => {
    if (typeof x === "number") return x.toFixed(2);
    // A leading = + - or @ would run as a formula in Excel.
    const t = (x ?? "").replace(/^([=+\-@\t\r])/, "'$1");
    return /[",\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  };
  const rows: (string | number | null)[][] = [["Date", "Home", "What", "Category", "Money in", "Money out", `${taxName || "Tax"} included`, "Receipt photo"]];
  for (const l of [...lines].reverse()) {
    const isIn = l.type === "payout" || l.type === "income";
    rows.push([l.date, l.home ? homes[l.home] ?? "" : "All homes", l.what, l.category, isIn ? l.amount : null, isIn ? null : l.amount, l.tax, l.receipt ? "Yes" : ""]);
  }
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// ---- the mortgage, month by month

export type MortgageMonth = { month: string; due: string; owed: number; paid: number; left: number; payments: Payment[] };
/** The day a monthly bill falls in one month. A 31st becomes the last day of a short month. */
const dueIn = (month: string, day: number) => { const end = addDays(addMonths(month, 1), -1); return +end.slice(8) < day ? end : month.slice(0, 8) + String(day).padStart(2, "0"); };

/** From the first month logged up to the first unpaid one that's still to come, oldest first. */
export function mortgageMonths(amount: number, day: number, payments: Payment[], today: string): MortgageMonth[] {
  const upcoming = nextDue(day, today).slice(0, 7) + "-01";
  let month = [upcoming, ...payments.map((p) => p.month)].sort()[0];
  const list: MortgageMonth[] = [];
  for (let i = 0; i < 600; i++, month = addMonths(month, 1)) {
    const mine = payments.filter((p) => p.month === month).sort((a, b) => a.paid_on.localeCompare(b.paid_on));
    const paid = total(mine.map((p) => p.amount)), then = mine.length ? Math.max(...mine.map((p) => p.owed)) : 0;
    // A month already paid in full stays paid if the monthly amount changes later.
    const owed = then && paid >= then ? then : amount, left = Math.max(0, total([owed, -paid]));
    list.push({ month, due: dueIn(month, day), owed, paid, left, payments: mine });
    if (month >= upcoming && left > 0) break;
  }
  return list;
}
export const nextMortgage = (months: MortgageMonth[]) => months.find((m) => m.left > 0) ?? months.at(-1)!;

// ---- paying cleaners

export type Rate = { rate: number | null; hours: Record<string, number> };
/** Finished cleans from the last two months that a cleaner hasn't been marked as paid for. */
export function cleansToPay(stays: Stay[], items: Item[], today: string, invoices: InvoiceMoney[] = []) {
  // One on an invoice is paid through the invoice.
  const paid = new Set([...items.map((x) => x.clean_id), ...invoices.flatMap((x) => x.clean_ids)]);
  return stays.filter((s) => s.cleanId && s.cleaned && !s.cancelled && !s.hidden && s.cleanerId && !paid.has(s.cleanId) && daysBetween(s.checkout, today) <= 60)
    .sort((a, b) => a.checkout.localeCompare(b.checkout));
}

// ---- checking what was typed

export type ItemForm = { id?: string; home: string; clean: string; kind: string; what: string; category: string; amount: string; date: string; hasTax: boolean };
const amountOf = (t: unknown) => { const n = Number(String(t ?? "").trim().replaceAll(",", "") || NaN); return n > 0 && n <= 9999999 ? Math.round(n * 100) / 100 : 0; };
const past = (d: string, today: string) => isDate(d) && d >= "2000-01-01" && d <= today;

export function readItem(f: ItemForm, today: string, rate: number | null) {
  const what = String(f.what ?? "").trim(), kind = f.kind === "income" ? "income" : "cost", amount = amountOf(f.amount);
  if (!amount) return "Type the amount, like 45 or 45.50.";
  if (!what) return "Type what it was for.";
  if (what.length > 120) return "What it was for is too long.";
  if (!(kind === "cost" ? COSTS : INCOMES).includes(f.category)) return "Pick a category.";
  if (!past(f.date, today)) return "Pick the day the money moved. It can't be in the future.";
  return { kind, what, category: f.category, amount, on_date: f.date, tax: f.hasTax && rate ? Math.round((amount * rate * 100) / (100 + rate)) / 100 : null };
}

export function readPayment(f: { amount: string; date: string; month: string }, today: string) {
  const amount = amountOf(f.amount);
  if (!amount) return "Type how much you sent, like 500.";
  if (!past(f.date, today)) return "Pick the day you sent it. It can't be in the future.";
  if (!isDate(f.month) || !f.month.endsWith("-01")) return "Pick which month it's for.";
  return { amount, paid_on: f.date, month: f.month };
}
