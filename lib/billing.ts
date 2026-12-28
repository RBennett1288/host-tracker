import "server-only";
import Stripe from "stripe";
import { appSecret } from "./push";
import { currentSub, isTestKey } from "./plan";
import type { loadWorkspace } from "./workspace";

const key = process.env.STRIPE_TEST_KEY?.trim() ?? "";
export const billingReady = isTestKey(key);
export const stripe = billingReady ? new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 1, timeout: 10_000, telemetry: false }) : null;

type Db = Awaited<ReturnType<typeof loadWorkspace>>["supabase"];

/** Whether this person may see the page, and which Stripe customer they are. */
export async function myBilling(db: Db) {
  const { data, error } = await db.rpc("my_billing");
  if (error) throw new Error("Could not load billing: " + error.message);
  return data as { open: boolean; customer: string | null };
}

/** True when Stripe no longer knows the customer, e.g. after moving to a new Stripe account. */
const missing = (e: unknown) => e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing";

const card = (m: string | Stripe.PaymentMethod | null | undefined) => (m && typeof m === "object" && m.card ? m : null);

/** Their subscriptions, newest payments and card, straight from Stripe. */
export async function readBilling(s: Stripe, customer: string | null) {
  const none = { sub: undefined, had: false, card: null, invoices: [] as Stripe.Invoice[] };
  if (!customer) return none;
  try {
    const [subs, invoices, who] = await Promise.all([
      s.subscriptions.list({ customer, status: "all", limit: 100, expand: ["data.default_payment_method"] }),
      s.invoices.list({ customer, limit: 24 }),
      s.customers.retrieve(customer, { expand: ["invoice_settings.default_payment_method"] }),
    ]);
    const sub = currentSub(subs.data);
    // A card changed on Stripe's page can be saved on the customer while the subscription still
    // points at the old one, which it would keep charging. The newer card wins.
    const own = card(sub?.default_payment_method), theirs = who.deleted ? null : card(who.invoice_settings.default_payment_method);
    const newer = theirs && (!own || theirs.created > own.created) ? theirs : null;
    if (sub && own && newer) await s.subscriptions.update(sub.id, { default_payment_method: newer.id });
    const uses = (newer ?? own)?.card;
    return {
      sub, had: subs.data.some((x) => x.status !== "incomplete" && x.status !== "incomplete_expired"),
      card: uses ? { brand: uses.brand, last4: uses.last4 } : null,
      invoices: invoices.data.filter((i) => i.total > 0 && (i.status === "paid" || i.status === "open")), // a free trial makes a $0 one
    };
  } catch (e) {
    if (missing(e)) return none;
    throw e;
  }
}

/** The person's Stripe customer, made on first use. */
export async function ensureCustomer(s: Stripe, db: Db, { userId, email, name, customer }: { userId: string; email: string; name: string; customer: string | null }) {
  if (customer) {
    try {
      if (!(await s.customers.retrieve(customer)).deleted) return customer;
    } catch (e) {
      if (!missing(e)) throw e;
    }
  }
  // The same request sent twice (a double tap) makes one customer, not two.
  const made = await s.customers.create({ email, name: name || undefined, metadata: { user: userId } }, { idempotencyKey: `customer-${userId}-${customer ?? "first"}` });
  const { error } = await db.rpc("save_billing", { secret: appSecret(), customer: made.id });
  if (error) throw new Error("Could not save billing: " + error.message);
  return made.id;
}

/** Settings for Stripe's own card page: change the card, nothing else. Made once, then found again. */
export async function cardPage(s: Stripe) {
  const list = await s.billingPortal.configurations.list({ active: true, limit: 100 });
  const mine = list.data.find((c) => c.metadata?.app === "host-tracker");
  return (mine ?? await s.billingPortal.configurations.create({
    features: { payment_method_update: { enabled: true }, invoice_history: { enabled: false } }, metadata: { app: "host-tracker" },
  })).id;
}
