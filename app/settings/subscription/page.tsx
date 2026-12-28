import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import { billingReady, myBilling, readBilling, stripe } from "@/lib/billing";
import { aud, dayOf, describe, PLANS, TRIAL_DAYS } from "@/lib/plan";
import { loadWorkspace } from "@/lib/workspace";
import { CardButton, EndButton, Plans } from "./Buttons";

export const metadata: Metadata = { title: "Subscription · Host Tracker" };

export default async function Page({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { supabase, workspace: w, isOwner } = await loadWorkspace();
  const { open, customer } = await myBilling(supabase);
  if (!isOwner || !open) notFound();

  const body = async () => {
    if (!billingReady || !stripe) return <div className="card"><p style={{ margin: 0 }}>Stripe isn&apos;t connected yet. Add <strong>STRIPE_TEST_KEY</strong> in Vercel, then redeploy.</p></div>;
    let got: Awaited<ReturnType<typeof readBilling>>;
    try {
      got = await readBilling(stripe, customer);
    } catch (e) {
      console.error("billing failed", "read", (e as { type?: string }).type ?? "", (e as { code?: string }).code ?? (e as Error).name);
      return <div className="card"><p style={{ margin: 0 }}>We couldn&apos;t reach Stripe just now. Your subscription hasn&apos;t changed. Refresh this page in a minute.</p></div>;
    }
    const { sub, had, card, invoices } = got, s = sub && describe(sub, w.time_zone), owing = invoices.find((i) => i.status === "open");
    const unsure = !s && (await searchParams).done;
    return <>
      {unsure && <p className="note" role="status">Stripe is still finishing up. Refresh this page in a moment, before trying again.</p>}
      {s ? (
        <section>
          <h2>Your plan</h2>
          {s.state === "late" && (
            <div className="talert" role="alert"><strong>Your last payment didn&apos;t go through</strong>
              <p>Nothing has been switched off and your records are safe. {owing?.hosted_invoice_url ? <a href={owing.hosted_invoice_url}>Pay {aud(owing.amount_remaining)} now</a> : "Change your card below and it will be tried again."}</p></div>
          )}
          <div className="card">
            <h3 style={{ margin: 0 }}>{s.name}, {s.price}</h3>
            <dl className="sb-d">
              {s.trialEnds && <div><dt>Free trial ends</dt><dd>{s.trialEnds}</dd></div>}
              {s.next && s.state !== "late" && <div><dt>{s.trialEnds ? "First payment" : "Next payment"}</dt><dd>{s.amount} on {s.next}</dd></div>}
              {s.ends && <div><dt>Cancelled</dt><dd>You can use it until {s.ends}. No more payments.</dd></div>}
              <div><dt>Card</dt><dd>{card ? <><span style={{ textTransform: "capitalize" }}>{card.brand}</span> ending {card.last4}</> : "Kept by Stripe"}</dd></div>
            </dl>
            <div className="rv-b"><CardButton /><EndButton ending={!!s.ends} until={s.ends || s.next} late={s.state === "late"} /></div>
          </div>
        </section>
      ) : !unsure && (
        <section>
          <h2>Pick a plan</h2>
          <Plans plans={PLANS.map((p) => ({ id: p.id, name: p.name, price: aud(p.cents), per: p.interval, note: p.note }))} />
          <p className="muted">{had ? "You've had your free trial, so the first payment is taken today." : `The first ${TRIAL_DAYS} days are free. You enter a card now, and nothing is taken until the trial ends.`} Cancel here at any time.</p>
        </section>
      )}
      {!!invoices.length && (
        <section>
          <h2>Payments</h2>
          <div className="card rows">
            {invoices.map((i) => <div key={i.id} className="row"><span><strong>{aud(i.total)}</strong><br /><span className="muted">{dayOf(i.status_transitions.paid_at ?? i.created, w.time_zone)}</span></span>
              <span>{i.status === "open" ? <span className="chip warn">Not paid</span> : i.hosted_invoice_url && <a className="ap-link" href={i.hosted_invoice_url} target="_blank" rel="noreferrer">Receipt<span className="sr"> for {dayOf(i.created, w.time_zone)}</span></a>}</span></div>)}
          </div>
        </section>
      )}
      <p className="muted">Card details are typed on Stripe&apos;s own page. Host Tracker never sees or keeps your card number. Resetting the app doesn&apos;t cancel a subscription, so cancel here first.</p>
    </>;
  };

  return (
    <Shell on="settings" region={{ country: w.country, currency: w.currency, zone: w.time_zone }} title="Subscription" sub="Your plan, payment dates and receipts">
      <div className="set-w">
        <p><Link href="/settings" className="ap-back">Back to settings</Link></p>
        <div className="note" style={{ margin: "0 0 18px" }}><strong>Test mode.</strong> No real money moves, and only you can see this page. The prices are examples. Pay with the pretend card 4242 4242 4242 4242, any future date and any three digits.</div>
        {await body()}
      </div>
    </Shell>
  );
}
