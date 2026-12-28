"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/app/actions";
import { billingReady, cardPage, ensureCustomer, myBilling, readBilling, stripe } from "@/lib/billing";
import { PLANS, TRIAL_DAYS } from "@/lib/plan";
import { siteUrl } from "@/lib/tell";
import { loadWorkspace } from "@/lib/workspace";

const PAGE = "/settings/subscription";
const refused = { error: "Subscriptions aren't open for this account." };

/** Checks who is asking, afresh, and hands back what Stripe says about them. */
async function mine() {
  const { supabase, userId, email, workspace: w, isOwner } = await loadWorkspace();
  if (!isOwner || !billingReady || !stripe) return null;
  const { open, customer } = await myBilling(supabase);
  if (!open) return null;
  return { supabase, userId, email, w, stripe, customer, ...(await readBilling(stripe, customer)) };
}
const failed = (step: string, e: unknown): Result => {
  console.error("billing failed", step, (e as { type?: string }).type ?? "", (e as { code?: string }).code ?? (e as Error).name);
  return { error: "Stripe didn't answer. Please try again in a minute." };
};

/** Off to Stripe's page to enter a card. */
export async function startPlan(id: string): Promise<Result> {
  const plan = PLANS.find((p) => p.id === id);
  if (!plan) return { error: "Pick a plan." };
  let url: string | null;
  try {
    const me = await mine();
    if (!me) return refused;
    if (me.sub) return { error: "You already have a subscription. Refresh the page to see it." };
    const customer = await ensureCustomer(me.stripe, me.supabase, { userId: me.userId, email: me.email, name: me.w.host_name ?? "", customer: me.customer });
    // Close any payment page left open in another tab, so nobody can subscribe twice.
    const open = await me.stripe.checkout.sessions.list({ customer, status: "open", limit: 100 });
    await Promise.all(open.data.map((s) => me.stripe.checkout.sessions.expire(s.id)));
    const back = (await siteUrl()) + PAGE;
    ({ url } = await me.stripe.checkout.sessions.create({
      mode: "subscription", customer, client_reference_id: me.userId,
      line_items: [{ quantity: 1, price_data: { currency: "aud", unit_amount: plan.cents, recurring: { interval: plan.interval }, product_data: { name: `Host Tracker, ${plan.name.toLowerCase()}` } } }],
      subscription_data: me.had ? {} : { trial_period_days: TRIAL_DAYS }, // one free trial each
      success_url: back + "?done=1", cancel_url: back,
    }));
  } catch (e) {
    return failed("start", e);
  }
  if (!url) return failed("start", new Error("no url"));
  redirect(url);
}

/** Off to Stripe's page to swap the card. */
export async function changeCard(): Promise<Result> {
  let url: string;
  try {
    const me = await mine();
    if (!me) return refused;
    if (!me.sub || !me.customer) return { error: "There's no subscription to change. Refresh the page." };
    const back = (await siteUrl()) + PAGE;
    ({ url } = await me.stripe.billingPortal.sessions.create({
      customer: me.customer, configuration: await cardPage(me.stripe), return_url: back,
      flow_data: { type: "payment_method_update", after_completion: { type: "redirect", redirect: { return_url: back } } },
    }));
  } catch (e) {
    return failed("card", e);
  }
  redirect(url);
}

/** Stops the next payment, or starts it again. Paid-for time is kept either way. */
export async function setEnding(ending: boolean): Promise<Result> {
  try {
    const me = await mine();
    if (!me) return refused;
    if (!me.sub) return { error: "There's no subscription to change. Refresh the page." };
    await me.stripe.subscriptions.update(me.sub.id, { cancel_at_period_end: ending === true });
  } catch (e) {
    return failed("cancel", e);
  }
  revalidatePath(PAGE);
  return {};
}
