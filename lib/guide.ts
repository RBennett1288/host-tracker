import { nextBinNight, type BinKind, type BinRules } from "./bins.ts";

// The guest guide: ready-made ideas, and turning what's saved into links guests can tap.

/** The parts that fill themselves in from what's already in the app. */
export const PARTS = [
  { key: "arrive", label: "Arriving and leaving", from: "Times and address" },
  { key: "entry", label: "Getting in", from: "Only turn this on if you're happy for anyone with the link to see it" },
  { key: "parking", label: "Parking", from: "What guests need to know" },
  { key: "wifi", label: "Wi-Fi", from: "Name and password, with a copy button" },
  { key: "know", label: "Good to know", from: "What guests need to know" },
  { key: "bins", label: "Bins", from: "Shows which bins go out this week" },
  { key: "pets", label: "Dogs", from: "Whether you allow them" },
  { key: "help", label: "Need a hand?", from: "Buttons to message or call you" },
] as const;
export type Part = (typeof PARTS)[number]["key"];

export type GuideSection = { id: string; title: string; body: string; photo: boolean };
/** What the database hands over for a guest to see. */
export type Guide = {
  name: string; town: string; photo: boolean; host: string; country: string; zone: string; welcome: string; off: Part[];
  arrive: { checkin: string; checkout: string; address: string } | null;
  entry: string; parking: string; know: string; wifi: { name: string; password: string } | null; pets: boolean | null;
  bins: (Omit<BinRules, "altFirst"> & { altFirst: BinKind | "" }) | null; phone: string; asks: string; sections: GuideSection[];
};
export const GUIDE_KEY = /^[0-9a-f]{64}$/;

/** Optional sections, with wording to change. Nothing here shows unless the host adds it. */
export const IDEAS: { title: string; body: string }[] = [
  { title: "Dishwasher", body: "1. Put the tablet or powder in the door.\n2. Close it and press start.\n3. Leave it closed until it beeps." },
  { title: "Washing machine", body: "1. Put the detergent in the drawer.\n2. Choose a cycle and press start." },
  { title: "Dryer", body: "1. Clean the lint filter before each load.\n2. Press the power button, then start." },
  { title: "Oven and cooktop", body: "- Turn the oven on with the left dial and set the heat with the right one.\n- Please wipe up spills once it's cool." },
  { title: "Heating and cooling", body: "- The remote is on the wall.\n- Please turn it off when you go out." },
  { title: "TV and streaming", body: "- Turn on the TV and pick your app.\n- Please sign out of your own accounts before you leave." },
  { title: "Hot water", body: "If the hot water stops, here's what to do:\n1. " },
  { title: "Pool", body: "- Always watch children in and around the pool.\n- Keep the pool gate closed and latched.\n- Please don't change the pump or heater settings.\n- Put pool toys away after your swim." },
  { title: "Spa", body: "- Please shower before you get in.\n- Put the cover back on when you're done." },
  { title: "Barbecue", body: "- Turn the gas on at the bottle first, and off when you finish.\n- Please scrape the plate while it's warm." },
  { title: "Fireplace", body: "- Firewood is in \n- Never leave the fire burning when you go out or go to bed." },
  { title: "Bringing your dog", body: "- Please keep dogs off the beds and couches.\n- Pick up after your dog, inside and out.\n- Please don't use the bath towels on your dog." },
  { title: "Garage", body: "- The remote is on the kitchen bench.\n- Please close the door behind you." },
  { title: "Power and blackouts", body: "- The switchboard is \n- If one part of the house loses power, check for a switch that has flipped down." },
  { title: "Places to eat", body: "- " },
  { title: "Things to do nearby", body: "- " },
  { title: "Beach", body: "- Beach towels and gear are in \n- Please rinse off the sand before you come inside." },
  { title: "Kids and babies", body: "- The cot and high chair are in " },
];

// ---- words into lists

export type Block = { type: "p" | "ul" | "ol"; lines: string[] };
/** A dash starts a dot point and a number starts a step. Everything else is a paragraph. */
export function blocks(text: string): Block[] {
  const list: Block[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const dot = line.match(/^[-•*–]\s*(.*)$/), step = line.match(/^\d{1,2}[.)]\s*(.*)$/);
    const type = dot ? "ul" : step ? "ol" : "p", words = (dot ?? step)?.[1] ?? line;
    if (!words) continue;
    const last = list.at(-1);
    if (last && last.type === type && type !== "p") last.lines.push(words);
    else list.push({ type, lines: [words] });
  }
  return list;
}
/** Splits out web addresses, so they can be tapped. */
export const withLinks = (line: string): { text: string; url?: string }[] =>
  line.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)])/).filter(Boolean).map((t) => (/^https?:\/\//.test(t) ? { text: t.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), url: t } : { text: t }));

// ---- getting in touch

const DIAL: Record<string, string> = { AU: "61", NZ: "64", GB: "44", IE: "353", US: "1", CA: "1", FJ: "679", FR: "33", DE: "49", GR: "30", IN: "91", ID: "62", IT: "39", JP: "81", NL: "31", PT: "351", SA: "966", SG: "65", ZA: "27", ES: "34", TH: "66", AE: "971" };
const EMERGENCY: Record<string, string> = { AU: "000", NZ: "111", GB: "999", IE: "999", US: "911", CA: "911", FJ: "911", SA: "911" };
export const emergency = (country: string) => EMERGENCY[country] ?? (["FR", "DE", "GR", "IT", "NL", "PT", "ES", "IN"].includes(country) ? "112" : "");

/** The number the way phones and WhatsApp want it, e.g. 0400 000 000 in Australia is 61400000000. "" if it can't be one. */
export function fullNumber(typed: string, country: string): string {
  const t = typed.trim(), digits = t.replace(/\D/g, ""), code = DIAL[country];
  if (!digits || /[^\d\s()+.-]/.test(t)) return "";
  const full = t.startsWith("+") ? digits.replace(new RegExp(`^${code}0`), country === "IT" ? "$&" : code)
    : digits.startsWith("00") ? digits.slice(2)
    : code + (country === "IT" ? digits : digits.replace(/^0/, "").replace(code === "1" ? /^1(?=\d{10}$)/ : /^$/, ""));
  return full.length >= 8 && full.length <= 15 ? full : "";
}
export const askLines = (asks: string) => asks.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 12);

/** "Tonight", or which night, and what goes out. */
export const binNight = (g: Guide, today: string) => (g.bins && (g.bins.weekly.length || g.bins.alt.length) ? nextBinNight(g.bins, today) : null);
