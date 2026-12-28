import type { BinKind, BinRules } from "./bins.ts";
import { formatTime, parseTime } from "./dates.ts";

// What the setup pages hold while someone is typing. Everything is text until saved.

export type Platform = "airbnb" | "booking" | "stayz";
export const PLATFORMS: { key: Platform; label: string }[] = [
  { key: "airbnb", label: "Airbnb" },
  { key: "booking", label: "Booking.com" },
  { key: "stayz", label: "Stayz" },
];

export type PropertyDraft = {
  id: string;
  name: string;
  town: string;
  beds: string;
  sleeps: string;
  pets: boolean;
  checkin: string;
  checkout: string;
  cleanHrs: string;
  cleanFee: string;
  photoPath: string;
  entry: string;
  links: Record<Platform | "other", string>;
  ical: Record<Platform, string>;
  bins: BinRules & { council: string; calLink: string };
  mortgage: string; // each month, or the rent
  mortgageDay: string;
};
export type CleanerDraft = {
  id: string;
  name: string;
  email: string;
  props: string[] | null; // null = every property
};
export type SetupDraft = {
  props: PropertyDraft[];
  cleaners: CleanerDraft[];
  selfClean: boolean;
  rate: string;
  deadline: string;
  laundry: { use: boolean; name: string; contact: string; cost: string };
};

export const blankProperty = (id: string): PropertyDraft => ({
  id,
  name: "",
  town: "",
  beds: "",
  sleeps: "",
  pets: false,
  checkin: "3pm",
  checkout: "10am",
  cleanHrs: "3",
  cleanFee: "",
  photoPath: "",
  entry: "",
  links: { airbnb: "", booking: "", stayz: "", other: "" },
  ical: { airbnb: "", booking: "", stayz: "" },
  bins: { council: "", day: 4, weekly: ["general"], alt: ["recycle", "green"], altFirst: "recycle", altDate: "", calLink: "" },
  mortgage: "",
  mortgageDay: "",
});
export const blankCleaner = (id: string): CleanerDraft => ({ id, name: "", email: "", props: null });

export const blankDraft = (propertyId: string, cleanerId: string): SetupDraft => ({
  props: [blankProperty(propertyId)],
  cleaners: [blankCleaner(cleanerId)],
  selfClean: true,
  rate: "",
  deadline: "14",
  laundry: { use: false, name: "", contact: "", cost: "" },
});

/** A new host's first home. Its bins start empty, so skipping them never saves a guess. */
export const firstProperty = (id: string): PropertyDraft => ({
  ...blankProperty(id),
  bins: { council: "", day: -1, weekly: [], alt: [], altFirst: "", altDate: "", calLink: "" },
});
export const firstDraft = (propertyId: string): SetupDraft => ({ ...blankDraft(propertyId, ""), props: [firstProperty(propertyId)], cleaners: [] });

/** The demo's sample hosts, for trying the app out. */
export function sampleDraft(newId: () => string, today: string): SetupDraft {
  const a = newId(), b = newId(), c = newId();
  const base = blankDraft(a, newId());
  const alt: BinKind[] = ["recycle", "green"];
  return {
    ...base,
    selfClean: false,
    rate: "45",
    laundry: { use: true, name: "Byron Linen Co.", contact: "orders@byronlinen.example", cost: "30" },
    props: [
      {
        ...blankProperty(a), name: "Banksia House", town: "Byron Bay", beds: "5", sleeps: "10",
        cleanHrs: "5", cleanFee: "180", checkin: "2pm", entry: "Lockbox by the side gate",
        bins: { council: "Byron Shire Council", day: 4, weekly: ["general"], alt, altFirst: "recycle", altDate: today, calLink: "https://www.byron.nsw.gov.au/" },
      },
      {
        ...blankProperty(b), name: "Wattle Cottage", town: "Bangalow", beds: "3", sleeps: "6",
        cleanFee: "120", pets: true,
        bins: { council: "Byron Shire Council", day: 2, weekly: ["general"], alt, altFirst: "green", altDate: today, calLink: "" },
      },
      {
        ...blankProperty(c), name: "Coral Bay Unit", town: "Lennox Head", beds: "2", sleeps: "4",
        cleanHrs: "2", cleanFee: "90",
        bins: { council: "Ballina Shire Council", day: 1, weekly: ["general", "green"], alt: [], altFirst: "", altDate: "", calLink: "" },
      },
    ],
    cleaners: [
      { id: newId(), name: "Jess", email: "jess@example.com", props: [a, b] },
      { id: newId(), name: "Ash", email: "ash@example.com", props: [a, c] },
      { id: newId(), name: "Tia", email: "tia@example.com", props: [b, c] },
    ],
  };
}

const isBlankCleaner = (c: CleanerDraft) => !c.name.trim() && !c.email.trim();
export const realCleaners = (d: SetupDraft) => d.cleaners.filter((c) => !isBlankCleaner(c));

/** Accepts "www.airbnb.com.au/…" and calendar "webcal://…" links as pasted. */
export function tidyLink(text: string): string {
  const t = text.trim();
  if (!t) return "";
  if (/^webcal:\/\//i.test(t)) return t.replace(/^webcal/i, "https");
  return /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : "https://" + t;
}
function badLink(text: string, httpsOnly = false): boolean {
  const t = tidyLink(text);
  if (!t) return false;
  if (/\s/.test(t) || !(httpsOnly ? /^https:\/\//i : /^https?:\/\//i).test(t)) return true;
  try {
    return !new URL(t).hostname.includes(".");
  } catch {
    return true;
  }
}

const badNumber = (t: string, max: number, whole = false, min = 0) => {
  if (!t.trim()) return false;
  const n = Number(t);
  return !Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n));
};

/** Plain-English problem with one setup page, or null if it's fine. */
export function stepProblem(d: SetupDraft, step: number): string | null {
  if (step === 0) {
    if (!d.props.length) return "Add at least one property.";
    for (const [i, p] of d.props.entries()) {
      const who = p.name.trim() || `Property ${i + 1}`;
      if (!p.name.trim()) return `Give property ${i + 1} a name, or remove it.`;
      if (p.name.trim().length > 80) return `${who}: that name is too long.`;
      if (p.town.length > 80) return `${who}: that town name is too long.`;
      if (badNumber(p.beds, 99, true)) return `${who}: check the number of bedrooms.`;
      if (badNumber(p.sleeps, 99, true)) return `${who}: check how many it sleeps.`;
      if (!parseTime(p.checkin)) return `${who}: write the check-in time like 3pm or 2:30pm.`;
      if (!parseTime(p.checkout)) return `${who}: write the check-out time like 10am or 10:30am.`;
      if (badNumber(p.cleanHrs, 24, false, 0.5)) return `${who}: check how long a clean takes.`;
      if (badNumber(p.cleanFee, 99999)) return `${who}: check the cleaning fee.`;
      if (p.entry.length > 1000) return `${who}: the entry instructions are too long.`;
      if (Object.values(p.links).some((l) => badLink(l))) return `${who}: one of the listing links doesn't look right.`;
    }
  }
  if (step === 1) {
    for (const p of d.props) {
      const b = p.bins;
      if (b.council.length > 120) return `${p.name}: that council name is too long.`;
      if ((b.weekly.length || b.alt.length) && b.day < 0) return `${p.name}: tap the day your bins are collected.`;
      if (b.alt.length && !b.altDate) return `${p.name}: choose which fortnightly bin goes out next.`;
      if (badLink(b.calLink)) return `${p.name}: the bin calendar link doesn't look right.`;
    }
  }
  if (step === 2) {
    const seen = new Set<string>();
    for (const c of realCleaners(d)) {
      const email = c.email.trim().toLowerCase();
      if (!c.name.trim()) return `Add a name for ${email}.`;
      if (c.name.trim().length > 80) return "That cleaner's name is too long.";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return `Check ${c.name.trim()}'s email address.`;
      if (seen.has(email)) return `${email} is listed twice.`;
      seen.add(email);
    }
    if (badNumber(d.rate, 9999)) return "Check the cleaner pay.";
  }
  if (step === 3 && d.laundry.use) {
    if (badNumber(d.laundry.cost, 9999)) return "Check the cost per bag.";
    if (d.laundry.name.length > 120 || d.laundry.contact.length > 200) return "The laundry details are too long.";
  }
  if (step === 4) {
    for (const p of d.props) {
      const bad = PLATFORMS.find((pl) => badLink(p.ical[pl.key], true));
      if (bad) return `${p.name}: the ${bad.label} calendar link should start with https://`;
    }
    for (const p of d.props) {
      if (badNumber(p.mortgage, 9999999)) return `${p.name}: check the mortgage or rent amount.`;
      if (badNumber(p.mortgageDay, 31, true, 1)) return `${p.name}: the due day should be between 1 and 31.`;
      if (Number(p.mortgage) > 0 && !p.mortgageDay.trim()) return `${p.name}: add the day the mortgage or rent is due, like 15.`;
    }
  }
  return null;
}

export function firstProblem(d: SetupDraft): { step: number; message: string } | null {
  for (let step = 0; step < 5; step++) {
    const message = stepProblem(d, step);
    if (message) return { step, message };
  }
  return null;
}

/** Calendar links all have "ical" in them. A listing's own page is the usual mix-up. */
export const looksLikeCalendar = (t: string) => /ical|\.ics\b/i.test(t);

const num = (t: string) => (t.trim() ? Number(t) : null);

/** Shape expected by the save_setup function in the database. */
export function toPayload(d: SetupDraft) {
  const ids = d.props.map((p) => p.id);
  return {
    cleaner_warning_days: Number(d.deadline),
    self_clean: d.selfClean,
    cleaner_rate: num(d.rate),
    laundry_used: d.laundry.use,
    laundry_name: d.laundry.name.trim(),
    laundry_contact: d.laundry.contact.trim(),
    laundry_bag_cost: num(d.laundry.cost),
    properties: d.props.map((p) => ({
      id: p.id,
      name: p.name.trim(),
      town: p.town.trim(),
      bedrooms: num(p.beds),
      sleeps: num(p.sleeps),
      pets_allowed: p.pets,
      checkin_time: parseTime(p.checkin),
      checkout_time: parseTime(p.checkout),
      clean_hours: Number(p.cleanHrs),
      clean_fee: num(p.cleanFee),
      photo_path: p.photoPath || null,
      entry_notes: p.entry.trim(),
      link_airbnb: tidyLink(p.links.airbnb),
      link_booking: tidyLink(p.links.booking),
      link_stayz: tidyLink(p.links.stayz),
      link_other: tidyLink(p.links.other),
      ical_airbnb: tidyLink(p.ical.airbnb),
      ical_booking: tidyLink(p.ical.booking),
      ical_stayz: tidyLink(p.ical.stayz),
      mortgage_amount: num(p.mortgage),
      mortgage_due_day: num(p.mortgageDay),
      council: p.bins.council.trim(),
      collection_day: p.bins.day < 0 ? 4 : p.bins.day, // not asked for when there are no bins
      weekly: p.bins.weekly,
      alternating: p.bins.alt,
      alternate_first: p.bins.altFirst,
      alternate_week_of: p.bins.altDate || null,
      calendar_link: tidyLink(p.bins.calLink),
    })),
    cleaners: realCleaners(d).map((c) => ({
      id: c.id,
      name: c.name.trim(),
      email: c.email.trim().toLowerCase(),
      property_ids: (c.props ?? ids).filter((id) => ids.includes(id)),
    })),
  };
}

// ---- reading it back

export type One<T> = T | T[] | null;
export const one = <T,>(x: One<T>): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);
const str = (x: number | null | undefined) => (x == null ? "" : String(x));

export type WorkspaceRow = {
  id: string;
  cleaner_warning_days: number;
  self_clean: boolean;
  cleaner_rate: number | null;
  laundry_used: boolean;
  laundry_name: string;
  laundry_contact: string;
  laundry_bag_cost: number | null;
  setup_done_at: string | null;
  host_name: string;
  country: string;
  currency: string;
  time_zone: string;
  tax_name: string;
  tax_rate: number | null;
  guest_phone: string;
};
export type PropertyRow = {
  id: string;
  hidden: boolean;
  created_at: string;
  name: string;
  town: string;
  bedrooms: number | null;
  sleeps: number | null;
  pets_allowed: boolean;
  checkin_time: string;
  checkout_time: string;
  clean_hours: number;
  photo_path: string | null;
  property_private: One<{
    clean_fee: number | null;
    entry_notes: string;
    link_airbnb: string;
    link_booking: string;
    link_stayz: string;
    link_other: string;
    ical_airbnb: string;
    ical_booking: string;
    ical_stayz: string;
    mortgage_amount: number | null;
    mortgage_due_day: number | null;
  }>;
  property_bins: One<{
    council: string;
    collection_day: number;
    weekly: BinKind[];
    alternating: BinKind[];
    alternate_first: BinKind | "";
    alternate_week_of: string | null;
    calendar_link: string;
  }>;
};
export type CleanerRow = {
  id: string;
  name: string;
  email: string;
  user_id: string | null; // set once they accept the invite
  cleaner_properties: { property_id: string }[];
};

export function rowToProperty(r: PropertyRow): PropertyDraft {
  const blank = blankProperty(r.id);
  const v = one(r.property_private);
  const b = one(r.property_bins);
  return {
    ...blank,
    name: r.name,
    town: r.town,
    beds: str(r.bedrooms),
    sleeps: str(r.sleeps),
    pets: r.pets_allowed,
    checkin: formatTime(r.checkin_time),
    checkout: formatTime(r.checkout_time),
    cleanHrs: String(Number(r.clean_hours)),
    photoPath: r.photo_path ?? "",
    ...(v && {
      cleanFee: str(v.clean_fee),
      entry: v.entry_notes,
      links: { airbnb: v.link_airbnb, booking: v.link_booking, stayz: v.link_stayz, other: v.link_other },
      ical: { airbnb: v.ical_airbnb, booking: v.ical_booking, stayz: v.ical_stayz },
      mortgage: v.mortgage_amount == null ? "" : String(Number(v.mortgage_amount)),
      mortgageDay: str(v.mortgage_due_day),
    }),
    ...(b && {
      bins: {
        council: b.council,
        day: b.collection_day,
        weekly: b.weekly,
        alt: b.alternating,
        altFirst: b.alternate_first,
        altDate: b.alternate_week_of ?? "",
        calLink: b.calendar_link,
      },
    }),
  };
}

export function rowsToDraft(w: WorkspaceRow, props: PropertyRow[], cleaners: CleanerRow[]): SetupDraft {
  return {
    props: props.map(rowToProperty),
    cleaners: cleaners.map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email,
      props: c.cleaner_properties.map((x) => x.property_id),
    })),
    selfClean: w.self_clean,
    rate: str(w.cleaner_rate),
    deadline: String(w.cleaner_warning_days),
    laundry: { use: w.laundry_used, name: w.laundry_name, contact: w.laundry_contact, cost: str(w.laundry_bag_cost) },
  };
}

// ---- changing one thing later, from Settings

export type Change =
  | { part: "home"; home: PropertyDraft; team: string[]; isNew: boolean } // team = cleaners who clean it
  | { part: "cleaner"; cleaner: CleanerDraft }
  | { part: "dropCleaner"; id: string }
  | { part: "cleaning"; selfClean: boolean; rate: string; deadline: string }
  | { part: "laundry"; laundry: SetupDraft["laundry"] }
  | { part: "mortgage"; homes: Pick<PropertyDraft, "id" | "mortgage" | "mortgageDay">[] };

/** What's saved now with one change made, or null if the thing being changed has since been removed. */
export function applyChange(d: SetupDraft, c: Change): SetupDraft | null {
  switch (c.part) {
    case "home": {
      const { home } = c;
      if (d.props.some((p) => p.id === home.id) === c.isNew) return null;
      return {
        ...d,
        props: c.isNew ? [...d.props, home] : d.props.map((p) => (p.id === home.id ? home : p)),
        cleaners: d.cleaners.map((x) => {
          const rest = (x.props ?? d.props.map((p) => p.id)).filter((id) => id !== home.id);
          return { ...x, props: c.team.includes(x.id) ? [...rest, home.id] : rest };
        }),
      };
    }
    case "cleaner":
      if (!d.cleaners.some((x) => x.id === c.cleaner.id)) return null;
      return { ...d, cleaners: d.cleaners.map((x) => (x.id === c.cleaner.id ? c.cleaner : x)) };
    case "dropCleaner":
      return { ...d, cleaners: d.cleaners.filter((x) => x.id !== c.id) };
    case "cleaning":
      return { ...d, selfClean: c.selfClean, rate: c.rate, deadline: c.deadline };
    case "laundry":
      return { ...d, laundry: c.laundry };
    case "mortgage": {
      const typed = new Map(c.homes.map(({ id, mortgage, mortgageDay }) => [id, { mortgage, mortgageDay }]));
      if (c.homes.some((h) => !d.props.some((p) => p.id === h.id))) return null;
      return { ...d, props: d.props.map((p) => ({ ...p, ...typed.get(p.id) })) };
    }
    default:
      return null;
  }
}
