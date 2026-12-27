import { dayNumber, fromDayNumber, weekday } from "./dates.ts";

export type BinKind = "general" | "recycle" | "green";

export const BINS: Record<BinKind, { label: string; colour: string }> = {
  general: { label: "General waste", colour: "#c9493b" },
  recycle: { label: "Recycling", colour: "#e0b53a" },
  green: { label: "Garden / FOGO", colour: "#5f8a4c" },
};
export const BIN_KINDS = Object.keys(BINS) as BinKind[];
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type BinRules = {
  day: number; // collection day, 0 = Sunday
  weekly: BinKind[];
  alt: BinKind[]; // up to two bins that swap week about
  altFirst: BinKind | "";
  altDate: string; // any date in a week when altFirst goes out
};

// Weeks run Monday to Sunday. 5 Jan 1970 (day 4) was a Monday.
const weekNumber = (iso: string) => Math.floor((dayNumber(iso) - 4) / 7);

/** Which bins are collected on a given collection date. */
export function binsFor(rules: BinRules, collection: string): BinKind[] {
  const list = [...rules.weekly];
  if (rules.alt.length && rules.altDate) {
    const first = rules.altFirst || rules.alt[0];
    const other = rules.alt.find((k) => k !== first);
    const even = (weekNumber(collection) - weekNumber(rules.altDate)) % 2 === 0;
    const pick = even ? first : other;
    if (pick && !list.includes(pick)) list.push(pick);
  }
  return list;
}

/** The next night to put bins out: the evening before the next collection. */
export function nextBinNight(rules: BinRules, today: string) {
  const until = (rules.day - weekday(today) + 7) % 7 || 7;
  for (let ahead = until; ahead <= until + 7; ahead += 7) {
    const collection = fromDayNumber(dayNumber(today) + ahead);
    const bins = binsFor(rules, collection);
    if (bins.length) return { night: fromDayNumber(dayNumber(collection) - 1), collection, bins };
  }
  return null;
}
