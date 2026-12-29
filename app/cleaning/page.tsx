import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import CloseoutCard from "@/app/CloseoutCard";
import Invites from "@/app/Invites";
import { JobCard } from "@/app/JobCard";
import { LaundryRow } from "@/app/Laundry";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { daysBetween } from "@/lib/dates";
import { moneyFormat } from "@/lib/region";
import { liveStays, monthCost, nextAfter, noCleaner, plural } from "@/lib/stays";
import AddCleaner from "./AddCleaner";
import LateReport from "./LateReport";

export const metadata: Metadata = { title: "Cleaning · Host Tracker" };

export default async function Page() {
  const [{ supabase, region, workspace, isOwner, homes, cleaners, team, laundry, today }, h] = await Promise.all([loadBoard(), headers()]);
  const inviteLink = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}/sign-in?cleaner=1`;
  const { count: toPay } = await supabase.from("cleaner_invoices").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).is("paid_on", null).is("returned_at", null);
  const reach = Math.max(21, workspace.cleaner_warning_days);
  const jobs = homes.flatMap((home) => {
    const live = liveStays(home.stays);
    return live.filter((s) => s.checkout >= today && daysBetween(today, s.checkout) < reach).map((stay) => ({ home, stay, next: nextAfter(live, stay) }));
  }).sort((a, b) => a.stay.checkout.localeCompare(b.stay.checkout));
  const open = jobs.filter((j) => noCleaner(j.stay)).length;
  const out = laundry.filter((x) => x.status !== "back" && homes.some((y) => y.id === x.property_id)).sort((a, b) => a.due_on.localeCompare(b.due_on));
  const late = homes.flatMap((home) => home.stays.filter((s) => s.late && !s.cancelled && !s.hidden).map((stay) => ({ stay, place: home.name })));
  const reports = homes.flatMap((home) => home.reports.map((r) => ({ r, place: home.name })));

  return (
    <Shell on="cleaning" region={region} title="Cleaning" sub={open ? `${plural(open, "clean")} without a cleaner` : "Every clean has someone"}>
      <div className="cols">
        <div>
          <h2>Job board</h2>
          {jobs.length > 0 && <p className="muted lead">Cleaners mark if they&apos;re free (●) or not (✕). Tap a name to give them the job.</p>}
          {jobs.map((j) => <JobCard key={j.stay.id} {...j} cleaners={cleaners} selfClean={workspace.self_clean} rate={workspace.cleaner_rate == null ? null : Number(workspace.cleaner_rate)} />)}
          {!jobs.length && <div className="card"><p className="muted" style={{ margin: 0 }}>No cleans in the next 3 weeks.</p></div>}
        </div>
        <div>
          <Invites owner={isOwner} ws={workspace.id} hostName={workspace.host_name} team={team} homes={homes} link={inviteLink} />
          <AddCleaner ws={workspace.id} homes={homes.map((h) => ({ id: h.id, name: h.name }))} />
          <div className="card rows"><Link href="/cleaning/pay" className="row ap-row"><span><strong>Pay cleaners</strong><br /><span className="muted">Payment details and invoices</span></span><span className={toPay ? "py-t" : "muted"}>{toPay ? `${toPay} to pay` : "Open"}</span></Link></div>
          <h2>From your cleaners</h2>
          {late.map(({ stay, place }) => <LateReport key={stay.id} id={stay.id} date={stay.checkout} place={place} who={cleaners.find((c) => c.id === stay.cleanerId)?.name ?? "Your cleaner"} />)}
          {reports.map(({ r, place }) => <CloseoutCard key={r.clean_id} report={r} place={place} />)}
          {!reports.length && !late.length && <div className="card"><p className="muted" style={{ margin: 0 }}>When a cleaner finishes, how the guests left it, the restock list, any damage and photos show up here.</p></div>}
          {workspace.laundry_used && (
            <section>
              <h2>Laundry out<span className="ap-side">{moneyFormat(region).wholeDollars(monthCost(laundry, today))} this month</span></h2>
              <div className="card">
                {out.map((x) => <LaundryRow key={x.id} row={x} today={today} home={homes.find((y) => y.id === x.property_id)?.name} />)}
                {!out.length && <p className="muted" style={{ margin: 0 }}>All laundry is back.</p>}
              </div>
            </section>
          )}
          <section>
            <h2>Clean report</h2>
            <p className="muted lead">Choose what your cleaner fills in at the end of a clean, and see it the way they will.</p>
            <div className="card rows">{homes.map((home) => <Link key={home.id} className="row ap-row" href={`/cleaning/report/${home.id}`}><strong>{home.name}</strong><span className="muted">Open</span></Link>)}</div>
          </section>
          <section>
            <h2>Room guides</h2>
            <p className="muted lead">Photos of how each room should look, and your instructions.</p>
            <div className="card rows">{homes.map((home) => <Link key={home.id} className="row ap-row" href={`/cleaning/guide/${home.id}`}><strong>{home.name}</strong><span className="muted">Open</span></Link>)}</div>
          </section>
          <section>
            <h2>Laundry and checklists</h2>
            <p className="muted lead">Tick off a clean you&apos;ve done, book laundry out, or change the checklist.</p>
            <div className="card rows">{homes.map((home) => <Link key={home.id} className="row ap-row" href={`/cleaning/home/${home.id}`}><strong>{home.name}</strong><span className="muted">Open</span></Link>)}</div>
          </section>
        </div>
      </div>
    </Shell>
  );
}
