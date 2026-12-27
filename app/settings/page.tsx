import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/app/Shell";
import { signOut } from "@/app/sign-in/actions";
import { switchHost } from "@/app/actions";
import { mailReady } from "@/lib/mailer";
import { siteUrl } from "@/lib/tell";
import { loadWorkspace } from "@/lib/workspace";
import Form from "./Form";
import { EmailCheck, Managers } from "./Team";

export const metadata: Metadata = { title: "Settings · Host Tracker" };

export default async function Page() {
  const { supabase, email, userId, all, workspace: w, isOwner, properties, cleaners } = await loadWorkspace();
  const [{ data: alsoCleans }, { data: invited }, managers, site] = await Promise.all([
    supabase.rpc("is_cleaner"), supabase.rpc("manager_invites"),
    supabase.from("managers").select("id, name, email, user_id").eq("workspace_id", w.id).order("created_at"), siteUrl(),
  ]);
  if (managers.error) throw new Error("Could not load managers: " + managers.error.message);
  const ready = !!w.setup_done_at;
  const row = (href: string, title: string, sub: string) => <Link className="row ap-row" href={href}><span><strong>{title}</strong><br /><span className="muted">{sub}</span></span><span className="muted">Open</span></Link>;
  return (
    <Shell on="settings" region={{ country: w.country, currency: w.currency, zone: w.time_zone }} title="Settings" sub={isOwner ? `Signed in as ${email}` : `Signed in as ${email}, a manager for ${w.host_name || "this host"}`}>
      {!ready && <p><Link href="/setup" className="ap-back">Back to setup</Link></p>}
      <div className="cols">
        <Form key={w.id} owner={isOwner} ws={w.id} initial={{ name: w.host_name, country: w.country, currency: w.currency, zone: w.time_zone, taxName: w.tax_name, taxRate: w.tax_rate == null ? "" : String(Number(w.tax_rate)) }} />
        <div>
          {!!invited?.length && <p><Link href="/join" className="ap-link">You&apos;ve been invited to help run another host&apos;s homes</Link></p>}
          {all.length > 1 && (
            <section>
              <h2>Whose homes</h2>
              <div className="card">
                <p className="muted" style={{ marginTop: 0 }}>You&apos;re looking at {isOwner ? "your own" : `${w.host_name || "another host"}'s`} homes.</p>
                {all.filter((x) => x.id !== w.id).map((x) => <form key={x.id} action={switchHost}><input type="hidden" name="ws" value={x.id} /><button type="submit" className="soft">Switch to {x.owner_id !== userId ? `${x.host_name || "the other host"}'s homes` : "your own homes"}</button></form>)}
              </div>
            </section>
          )}
          {ready && <>
            <h2>Your homes</h2>
            <div className="card rows">{properties.map((p) => <Link key={p.id} href={`/p/${p.id}`} className="row ap-row"><span><strong>{p.name}</strong>{p.town && <><br /><span className="muted">{p.town}</span></>}</span><span className="muted">Open</span></Link>)}</div>
          </>}
          <section>
            <h2>Set up</h2>
            <div className="card rows">
              {row("/setup", "Homes, photos and bookings", "Times, bins, listing and calendar links")}
              {ready && row("/cleaning", "Cleaners", cleaners.length ? cleaners.map((c) => c.name).join(", ") : "None yet")}
              {ready && row("/maintenance", "Maintenance", "Regular jobs, repairs and claims")}
              {ready && row("/calendars", "Calendar links", "Block dates on your other booking sites")}
              {ready && row("/gmail", "Guest names from Gmail", "Fills in Airbnb names and payouts")}
              {alsoCleans && row("/jobs", "Your cleaning jobs", "For places you clean for someone else")}
            </div>
          </section>
          {ready && isOwner && <section><h2>Managers</h2><Managers ws={w.id} host={w.host_name} link={`${site}/sign-in?manager=1`} list={managers.data.map((m) => ({ id: m.id, name: m.name, email: m.email, joined: !!m.user_id }))} /></section>}
          {ready && <section><h2>Emails to cleaners</h2><EmailCheck ready={mailReady} email={email} /></section>}
          <form action={signOut} style={{ marginTop: 20 }}><button type="submit" className="soft">Sign out</button></form>
        </div>
      </div>
    </Shell>
  );
}
