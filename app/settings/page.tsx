import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/app/Shell";
import { signOut } from "@/app/sign-in/actions";
import { todayIn } from "@/lib/dates";
import HideHomes from "./HideHomes";
import Reset from "./Reset";
import { switchHost } from "@/app/actions";
import { policyLines, rowToPolicy } from "@/lib/cancel";
import { COUNTRIES, moneyFormat } from "@/lib/region";
import { one } from "@/lib/setup";
import { myBilling } from "@/lib/billing";
import { loadWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Settings · Host Tracker" };

export default async function Page() {
  const { supabase, email, userId, all, workspace: w, isOwner, properties, cleaners } = await loadWorkspace();
  const [{ data: alsoCleans }, { data: invited }, { data: coming }, billing, policy] = await Promise.all([supabase.rpc("is_cleaner"), supabase.rpc("manager_invites"),
    supabase.from("bookings").select("property_id").eq("workspace_id", w.id).gte("checkout", todayIn(w.time_zone)).is("cancelled_at", null).eq("hidden", false),
    isOwner ? myBilling(supabase) : null, supabase.from("cancel_policies").select("rules, clean_back, note, airbnb, airbnb_long").eq("workspace_id", w.id).maybeSingle()]);
  const ready = !!w.setup_done_at;
  const { symbol, wholeDollars } = moneyFormat(w);
  const showing = properties.filter((p) => !p.hidden), hidden = properties.filter((p) => p.hidden);
  const bills = showing.flatMap((p) => { const v = one(p.property_private); return v?.mortgage_amount ? [v] : []; });
  const row = (href: string, title: string, sub: string) => <Link key={href} className="row ap-row" href={href}><span><strong>{title}</strong><br /><span className="muted">{sub}</span></span><span className="muted">{href.startsWith("/settings") ? "Edit" : "Open"}</span></Link>;
  return (
    <Shell on="settings" region={{ country: w.country, currency: w.currency, zone: w.time_zone }} title="Settings" sub={isOwner ? `Signed in as ${email}` : `Signed in as ${email}, a manager for ${w.host_name || "this host"}`}>
      {!ready && <p><Link href="/setup" className="ap-back">Back to setup</Link></p>}
      {!!invited?.length && <p><Link href="/join" className="ap-link">You&apos;ve been invited to help run another host&apos;s homes</Link></p>}
      <div className="cols set-m">
        <div>
          {ready && (
            <section>
              <h2>Your homes</h2>
              <div className="card rows">
                {showing.map((p) => row(`/settings/home/${p.id}`, p.name, "Details, photo, booking sites, bins and cleaners"))}
                <Link href="/settings/home/new" className="row ap-row"><strong>+ Add a home</strong></Link>
              </div>
              <HideHomes ws={w.id} hidden={hidden.map(({ id, name }) => ({ id, name }))} showing={showing.map(({ id, name }) => ({ id, name, coming: (coming ?? []).filter((b) => b.property_id === id).length }))} />
            </section>
          )}
          <section>
            <h2>You and your team</h2>
            <div className="card rows">
              {row("/settings/you", isOwner ? "You, country and tax" : "Host, country and tax", [w.host_name, COUNTRIES.find((c) => c.code === w.country)?.name, w.currency].filter(Boolean).join(", "))}
              {ready && billing?.open && row("/settings/subscription", "Subscription", "Test mode, only you can see this")}
              {ready && row("/settings/cleaners", "Cleaners", cleaners.length ? cleaners.map((c) => c.name).join(", ") : "None yet")}
              {ready && isOwner && row("/settings/managers", "Managers", w.managers.length ? w.managers.map((m) => m.name).join(", ") : "None yet")}
            </div>
          </section>
        </div>
        <div>
          {ready && <>
            <section>
              <h2>Running costs and rules</h2>
              <div className="card rows">
                {row("/settings/cleaning", "Cleaner pay and warnings", `${w.cleaner_rate == null ? "Pay not set" : `${symbol}${Number(w.cleaner_rate)} an hour`}, warn me ${w.cleaner_warning_days} days before`)}
                {row("/settings/cancellation", "Cancellation policy", policy.data ? policyLines(rowToPolicy(policy.data)!)[0] : "Not set")}
                {row("/settings/laundry", "Laundry", w.laundry_used ? w.laundry_name || "Using a laundry service" : "We wash it ourselves")}
                {row("/settings/mortgage", "Mortgage or rent", bills.length ? bills.map((v) => `${wholeDollars(Number(v.mortgage_amount))}, due on day ${v.mortgage_due_day}`).join("; ") : "Not set")}
              </div>
            </section>
            <section>
              <h2>Connections</h2>
              <div className="card rows">
                {row("/calendars", "Calendar links", "Block dates on your other booking sites")}
                {row("/notifications", "Phone notifications", "New bookings, cancellations and cleaner updates")}
                {row("/bookings/import", "Past bookings", "Bring in earlier stays and income from a file")}
                {row("/gmail", "Guest names from Gmail", "Fills in Airbnb names and payouts")}
              </div>
            </section>
          </>}
          {alsoCleans && <section><h2>Cleaning for others</h2><div className="card rows">{row("/jobs", "Your cleaning jobs", "For places you clean for someone else")}</div></section>}
          {all.length > 1 && (
            <section>
              <h2>Whose homes</h2>
              <div className="card">
                <p className="muted" style={{ marginTop: 0 }}>You&apos;re looking at {isOwner ? "your own" : `${w.host_name || "another host"}'s`} homes.</p>
                {all.filter((x) => x.id !== w.id).map((x) => <form key={x.id} action={switchHost}><input type="hidden" name="ws" value={x.id} /><button type="submit" className="soft">Switch to {x.owner_id !== userId ? `${x.host_name || "the other host"}'s homes` : "your own homes"}</button></form>)}
              </div>
            </section>
          )}
          <form action={signOut} style={{ marginTop: 20 }}><button type="submit" className="soft">Sign out</button></form>
          {ready && isOwner && <Reset ws={w.id} />}
          <section>
            <h2>About</h2>
            <div className="card rows"><Link className="row ap-row" href="/privacy"><span><strong>Privacy policy</strong><br /><span className="muted">What we keep and who can see it</span></span><span className="muted">Open</span></Link></div>
          </section>
        </div>
      </div>
    </Shell>
  );
}
