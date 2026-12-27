import { daysBetween } from "./dates.ts";
import type { Stay } from "./stays.ts";

// Drafts guest reviews from what somebody actually ticked. Nothing is invented:
// no tick, no sentence about it.

export const CONDITIONS = [
  { key: "spotless", label: "Spotless" }, { key: "tidy", label: "Tidy" },
  { key: "messy", label: "Messy" }, { key: "very_messy", label: "Very messy" },
] as const;
export type Condition = "" | (typeof CONDITIONS)[number]["key"];

export const TICKS = [
  { key: "dishes", label: "Dishes done", good: true, words: "the dishes done" },
  { key: "rubbish", label: "Rubbish taken out", good: true, words: "the rubbish out" },
  { key: "beds", label: "Beds stripped", good: true, words: "the beds stripped" },
  { key: "extra_rubbish", label: "Extra rubbish", good: false, words: "extra rubbish" },
  { key: "stains", label: "Stains or marks", good: false, words: "stains or marks" },
  { key: "smoke", label: "Smoke smell", good: false, words: "a smoke smell" },
  { key: "party", label: "Signs of a party", good: false, words: "signs of a party" },
  { key: "pet_mess", label: "Pet mess", good: false, words: "pet mess" },
  { key: "missing", label: "Something missing", good: false, words: "something missing" },
] as const;
export const COMMS = [{ key: "great", label: "Great" }, { key: "fine", label: "Fine" }, { key: "hard", label: "Hard to reach" }] as const;
export type Comms = "" | (typeof COMMS)[number]["key"];

export const isCondition = (x: unknown): x is Condition => x === "" || CONDITIONS.some((c) => c.key === x);
export const isComms = (x: unknown): x is Comms => x === "" || COMMS.some((c) => c.key === x);
export const cleanTicks = (x: unknown): string[] => (Array.isArray(x) ? TICKS.filter((t) => x.includes(t.key)).map((t) => t.key) : []);

const list = (w: string[]) => (w.length > 1 ? `${w.slice(0, -1).join(", ")} and ${w.at(-1)}` : (w[0] ?? ""));
export const badThings = (ticks: string[]) => TICKS.filter((t) => !t.good && ticks.includes(t.key)).map((t) => t.words);
/** Anything the host should know about before writing something kind. */
export const isTrouble = (condition: Condition, ticks: string[], damage = false) =>
  damage || condition === "messy" || condition === "very_messy" || badThings(ticks).length > 0;

type Facts = { name: string; guests: number | null; condition: Condition; ticks: string[]; comms: Comms; damage?: boolean; mention?: boolean; version?: number };

/** The draft, or "" until we know how the place was left. */
export function draftReview({ name, guests, condition, ticks, comms, damage, mention, version = 0 }: Facts): string {
  if (!condition) return "";
  const first = name.trim().split(/\s+/)[0] ?? "";
  const who = first ? (guests && guests > 2 ? `${first} and group` : first) : "";
  const trouble = isTrouble(condition, ticks, damage);
  const pick = (options: string[], shift = 0) => options[(version + shift) % options.length];
  const said: string[] = [];

  said.push(trouble
    ? `${who || "These guests"} stayed at our place.`
    : who
      ? pick([`It was a pleasure hosting ${who}.`, `We loved having ${who} to stay.`, `Thank you to ${who} for a lovely stay.`])
      : pick(["It was a pleasure hosting these guests.", "We loved having these guests to stay.", "Lovely guests to host."]));

  const good = TICKS.filter((t) => t.good && ticks.includes(t.key)).map((t) => t.words);
  if (condition === "spotless" || condition === "tidy") {
    const state = condition === "spotless" ? pick(["spotless", "beautifully clean", "in perfect order"], 1) : pick(["neat and tidy", "tidy", "in good order"], 1);
    said.push(`They left the place ${state}${good.length ? `, with ${list(good)}` : ""}.`);
  } else if (good.length) said.push(`They left ${list(good)}.`);

  if (comms === "great") said.push(pick(["Communication was easy from start to finish.", "They were friendly and quick to reply.", "They were a pleasure to message with."], 2));
  if (comms === "fine") said.push("Communication was fine.");

  if (trouble && mention) {
    const bad = badThings(ticks);
    if (condition === "messy" || condition === "very_messy") said.push(`The place was left ${condition === "messy" ? "messy" : "very messy"} and needed extra cleaning.`);
    if (bad.length) said.push(`We found ${list(bad)} after they left.`);
    if (damage) said.push("There was some damage to the property.");
  }
  if (comms === "hard" && mention) said.push("They were hard to reach by message.");
  if (!trouble && comms !== "hard") said.push(pick(["Welcome back anytime!", "We'd happily host them again.", "Highly recommended to other hosts."]));
  return said.join(" ");
}

const WINDOW = 14; // Airbnb closes reviews 14 days after check-out

/** Stays that checked out recently and still need a review. Booking.com has no public reviews of guests. */
export const toReview = (stays: Stay[], today: string) =>
  stays.filter((s) => !s.cancelled && !s.hidden && !s.review?.done && s.source !== "booking")
    .filter((s) => { const ago = daysBetween(s.checkout, today); return ago >= 0 && ago < WINDOW && (ago > 0 || !!s.closedBy); })
    .sort((a, b) => a.checkout.localeCompare(b.checkout));
export const reviewDaysLeft = (s: Stay, today: string) => (s.source === "airbnb" ? WINDOW - daysBetween(s.checkout, today) : null);
