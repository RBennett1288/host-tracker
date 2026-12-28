import { niceDate, todayIn } from "./dates.ts";

// The app's own subscription. Free of server code, so pages and tests can share it.
// These prices are placeholders for the trial run: nobody has decided them yet.

export const TRIAL_DAYS = 30;
export const PLANS = [
  { id: "monthly", name: "Monthly", interval: "month", cents: 1500, note: "Pay as you go" },
  { id: "yearly", name: "Yearly", interval: "year", cents: 15000, note: "Two months free" },
] as const;
export type Plan = (typeof PLANS)[number];

/** Only Stripe's pretend-money keys. A real one is refused, so nobody can be charged by accident. */
export const isTestKey = (key: string) => /^(sk|rk)_test_[A-Za-z0-9_]{10,}$/.test(key);

export const aud = (cents: number) => new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(cents / 100);
export const dayOf = (seconds: number, zone: string) => {
  const iso = todayIn(zone, new Date(seconds * 1000));
  return `${niceDate(iso)} ${iso.slice(0, 4)}`;
};

/** The parts of a Stripe subscription the page needs. */
export type Sub = {
  id: string; status: string; created: number; trial_end: number | null; cancel_at_period_end: boolean; cancel_at: number | null;
  items: { data: { current_period_end: number; quantity?: number; price: { unit_amount: number | null; recurring: { interval: string } | null } }[] };
};

/** The one that's running, if any. Finished and never-started ones don't count. */
export const currentSub = <T extends Sub>(all: T[]): T | undefined =>
  all.filter((s) => ["trialing", "active", "past_due", "unpaid"].includes(s.status)).sort((a, b) => b.created - a.created)[0];

export function describe(s: Sub, zone: string) {
  const item = s.items.data[0], ends = s.cancel_at ?? (s.cancel_at_period_end ? item.current_period_end : null);
  const plan = PLANS.find((p) => p.interval === item.price.recurring?.interval);
  return {
    state: s.status === "past_due" || s.status === "unpaid" ? "late" as const : ends ? "ending" as const : s.status === "trialing" ? "trial" as const : "active" as const,
    name: plan?.name ?? "Subscription",
    price: `${aud((item.price.unit_amount ?? 0) * (item.quantity ?? 1))} a ${item.price.recurring?.interval ?? "month"}`,
    amount: aud((item.price.unit_amount ?? 0) * (item.quantity ?? 1)),
    trialEnds: s.status === "trialing" && s.trial_end ? dayOf(s.trial_end, zone) : "",
    next: ends ? "" : dayOf(item.current_period_end, zone),
    ends: ends ? dayOf(ends, zone) : "",
  };
}
