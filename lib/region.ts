// Country, currency and tax. Kept free of server-only code so pages and tests can share it.

export type Country = { code: string; name: string; currency: string; tax: string; zones: string[]; lang?: string };
const c = (code: string, name: string, currency: string, tax: string, zones: string[], lang?: string): Country => ({ code, name, currency, tax, zones, lang });

export const COUNTRIES: Country[] = [
  c("AU", "Australia", "AUD", "GST", ["Australia/Sydney", "Australia/Melbourne", "Australia/Brisbane", "Australia/Adelaide", "Australia/Darwin", "Australia/Perth", "Australia/Hobart", "Australia/Lord_Howe"]),
  c("NZ", "New Zealand", "NZD", "GST", ["Pacific/Auckland", "Pacific/Chatham"]),
  c("GB", "United Kingdom", "GBP", "VAT", ["Europe/London"]),
  c("IE", "Ireland", "EUR", "VAT", ["Europe/Dublin"]),
  c("US", "United States", "USD", "Sales tax", ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"]),
  c("CA", "Canada", "CAD", "GST/HST", ["America/Toronto", "America/Winnipeg", "America/Edmonton", "America/Vancouver", "America/Halifax", "America/St_Johns"]),
  c("FJ", "Fiji", "FJD", "VAT", ["Pacific/Fiji"]),
  c("FR", "France", "EUR", "VAT", ["Europe/Paris"]),
  c("DE", "Germany", "EUR", "VAT", ["Europe/Berlin"]),
  c("GR", "Greece", "EUR", "VAT", ["Europe/Athens"]),
  c("IN", "India", "INR", "GST", ["Asia/Kolkata"]),
  c("ID", "Indonesia", "IDR", "VAT", ["Asia/Makassar", "Asia/Jakarta", "Asia/Jayapura"], "en"),
  c("IT", "Italy", "EUR", "VAT", ["Europe/Rome"]),
  c("JP", "Japan", "JPY", "Consumption tax", ["Asia/Tokyo"]),
  c("NL", "Netherlands", "EUR", "VAT", ["Europe/Amsterdam"]),
  c("PT", "Portugal", "EUR", "VAT", ["Europe/Lisbon", "Atlantic/Madeira", "Atlantic/Azores"]),
  c("SA", "Saudi Arabia", "SAR", "VAT", ["Asia/Riyadh"]),
  c("SG", "Singapore", "SGD", "GST", ["Asia/Singapore"]),
  c("ZA", "South Africa", "ZAR", "VAT", ["Africa/Johannesburg"]),
  c("ES", "Spain", "EUR", "VAT", ["Europe/Madrid", "Atlantic/Canary"]),
  c("TH", "Thailand", "THB", "VAT", ["Asia/Bangkok"]),
  c("AE", "United Arab Emirates", "AED", "VAT", ["Asia/Dubai"]),
];
export const CURRENCIES = [...new Set(COUNTRIES.map((x) => x.currency))].sort();
export const zoneName = (z: string) => z.split("/").at(-1)!.replaceAll("_", " ");

export type Region = { country: string; currency: string; zone: string };

/** How this host's money is written, e.g. $1,250.00 or £1,250.00. */
export function moneyFormat({ country, currency }: Pick<Region, "country" | "currency">) {
  // English wording everywhere; only the symbol and grouping follow the country.
  const make = (digits?: number) => new Intl.NumberFormat(`en-${country}`, { style: "currency", currency, currencyDisplay: "narrowSymbol", ...(digits === undefined ? {} : { minimumFractionDigits: digits, maximumFractionDigits: digits }) });
  const full = make(), whole = make(0);
  return {
    dollars: (n: number) => full.format(n).replace("-", "−"),
    wholeDollars: (n: number) => whole.format(Math.round(n) || 0).replace("-", "−"),
    symbol: full.formatToParts(0).find((p) => p.type === "currency")!.value,
  };
}

export type SettingsForm = { name: string; country: string; currency: string; zone: string; taxName: string; taxRate: string };

/** Checks what was typed on the Settings page. */
export function readSettings(f: SettingsForm): { error: string } | { row: Record<string, string | number | null> } {
  const country = COUNTRIES.find((x) => x.code === f.country);
  if (!country) return { error: "Pick your country." };
  if (!CURRENCIES.includes(f.currency)) return { error: "Pick your currency." };
  if (!country.zones.includes(f.zone)) return { error: "Pick your time zone." };
  const typed = String(f.taxRate ?? "").trim().replace(/%$/, "").replace(",", "."), rate = typed ? Number(typed) : null;
  if (rate !== null && !(rate >= 0 && rate <= 50)) return { error: "The tax rate should be a number like 10." };
  return { row: {
    host_name: String(f.name ?? "").trim().slice(0, 80), country: f.country, currency: f.currency, time_zone: f.zone,
    tax_name: String(f.taxName ?? "").trim().slice(0, 20), tax_rate: rate,
  } };
}

export const greeting = (minutes: number) => (minutes < 720 ? "Good morning" : minutes < 1020 ? "Good afternoon" : "Good evening");
