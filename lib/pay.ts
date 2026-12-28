// Cleaners' payment details and invoices. Free of server code, so pages and tests can share it.
import { isDate } from "./dates.ts";

export type Details = { pay_name: string; tax_id: string; phone: string; account_name: string; bank_code: string; account_number: string };
export const NO_DETAILS: Details = { pay_name: "", tax_id: "", phone: "", account_name: "", bank_code: "", account_number: "" };

export type SentInvoice = { id: string; number: string; amount: number; date: string; note: string; file: string | null; cleans: number; paid_on: string | null; returned: boolean; returned_note: string };
/** One host this person cleans for. */
export type PayHost = {
  id: string; name: string; host: string; folder: string; country: string; currency: string; today: string;
  details: Details | null; cleans: { id: string; property: string; date: string }[]; invoices: SentInvoice[];
};
/** What the database hands back, with amounts as numbers. */
export const payHosts = (data: unknown): PayHost[] => (data as PayHost[]).map((h) => ({ ...h, invoices: h.invoices.map((i) => ({ ...i, amount: Number(i.amount) })) }));

type Words = { tax: string; code: string; number: string };
const EURO: Words = { tax: "VAT or tax number", code: "BIC (SWIFT code)", number: "IBAN" };
const WORDS: Record<string, Words> = {
  AU: { tax: "ABN", code: "BSB", number: "Account number" },
  NZ: { tax: "GST number", code: "Bank and branch code", number: "Account number" },
  GB: { tax: "VAT or company number", code: "Sort code", number: "Account number" },
  US: { tax: "EIN (business tax number)", code: "Routing number", number: "Account number" },
  CA: { tax: "Business number", code: "Transit and institution number", number: "Account number" },
  IN: { tax: "GSTIN", code: "IFSC code", number: "Account number" },
  ...Object.fromEntries(["IE", "FR", "DE", "GR", "IT", "NL", "PT", "ES"].map((c) => [c, EURO])),
};
/** What this country calls the tax number and the bank details. */
export const payWords = (country: string): Words => WORDS[country] ?? { tax: "Tax number", code: "Bank or SWIFT code", number: "Account number or IBAN" };

const LIMITS: [keyof Details, number][] = [["pay_name", 120], ["tax_id", 30], ["phone", 30], ["account_name", 120], ["bank_code", 20], ["account_number", 40]];
/** Checks what a cleaner typed. Everything can be left out except how to pay them. */
export function readDetails(f: Partial<Record<keyof Details, unknown>>, country: string): Details | string {
  const d = { ...NO_DETAILS }, w = payWords(country);
  for (const [k, max] of LIMITS) {
    d[k] = typeof f?.[k] === "string" ? (f[k] as string).replace(/\s+/g, " ").trim() : "";
    if (d[k].length > max) return "One of those is too long. Check it and try again.";
  }
  if (!d.account_name) return "Type the name on the account.";
  if (!d.account_number) return `Type your ${w.number === "IBAN" ? "IBAN" : w.number.toLowerCase()}.`;
  if (country === "AU") {
    const bsb = d.bank_code.replace(/\D/g, ""), abn = d.tax_id.replace(/\s/g, "");
    if (bsb.length !== 6) return "A BSB has 6 numbers, like 062-000.";
    d.bank_code = `${bsb.slice(0, 3)}-${bsb.slice(3)}`;
    if (!/^\d{4,10}$/.test(d.account_number.replace(/[ -]/g, ""))) return "The account number should be 4 to 10 numbers.";
    if (abn && !validAbn(abn)) return "That ABN doesn't look right. Check it, or leave it empty.";
    if (abn) d.tax_id = `${abn.slice(0, 2)} ${abn.slice(2, 5)} ${abn.slice(5, 8)} ${abn.slice(8)}`;
  }
  return d;
}
/** The check built into every ABN catches a mistyped number. */
export function validAbn(abn: string): boolean {
  if (!/^[1-9]\d{10}$/.test(abn)) return false;
  return [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19].reduce((n, by, i) => n + by * (Number(abn[i]) - (i === 0 ? 1 : 0)), 0) % 89 === 0;
}

export type InvoiceForm = { number: string; amount: string; date: string; note: string; cleans: string[] };
export function readInvoice(f: InvoiceForm, today: string, hasFile: boolean) {
  const amount = Math.round(Number(String(f?.amount ?? "").trim().replaceAll(",", "") || NaN) * 100) / 100;
  if (!(amount > 0 && amount <= 9999999)) return "Type the total, like 180 or 180.50.";
  if (!isDate(f.date) || f.date < "2000-01-01" || f.date > today) return "Pick the date on the invoice. It can't be in the future.";
  const cleans = [...new Set(Array.isArray(f.cleans) ? f.cleans.filter((x) => /^[0-9a-f-]{36}$/i.test(String(x))) : [])];
  const note = String(f.note ?? "").trim().slice(0, 500);
  if (!cleans.length && !hasFile && !note) return "Tick the cleans it's for, add the invoice, or say what it's for.";
  return { amount, on_date: f.date, number: String(f.number ?? "").trim().slice(0, 40), note, cleans };
}
