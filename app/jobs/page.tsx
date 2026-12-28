import type { Metadata } from "next";
import Link from "next/link";
import { Hero } from "../Coast";
import { longDate, minutesIn, todayIn } from "@/lib/dates";
import { greeting } from "@/lib/region";
import { pushPublicKey, pushReady } from "@/lib/push";
import { requireUser } from "@/lib/supabase";
import { signOut } from "../sign-in/actions";
import { startHosting } from "./actions";
import Notify from "../notifications/Notify";
import JobRow, { InviteCard } from "./JobRow";
import type { CleanerHome } from "./types";

export const metadata: Metadata = { title: "Your jobs · Host Tracker" };

export default async function Page() {
  const { supabase, email } = await requireUser();
  const [mine, ws] = await Promise.all([
    supabase.rpc("cleaner_home"),
    supabase.from("workspaces").select("setup_done_at"),
  ]);
  if (mine.error) throw new Error("cleaner_home: " + mine.error.message);
  const { names, invites, jobs } = mine.data as CleanerHome;
  const booked = jobs.filter((j) => j.mine), open = jobs.filter((j) => !j.mine);
  const showHost = new Set(jobs.map((j) => j.host)).size > 1;
  const zone = jobs[0]?.zone ?? "Australia/Sydney";
  const hosting = !!ws.data?.some((w) => w.setup_done_at);

  return (
    <>
    <Hero title={`${greeting(minutesIn(zone))}${names[0] ? `, ${names[0]}` : ""}`} sub={longDate(todayIn(zone))} />
    <main className="wrap jobs">
      {hosting && <p><Link href="/" className="ap-link">Go to the homes you run</Link></p>}

      {invites.map((i) => <InviteCard key={i.id} invite={i} />)}

      {names.length > 0 ? (
        <>
          <div className="card rows"><Link href="/jobs/pay" className="row ap-row"><strong>Pay and invoices</strong><span className="muted">Open</span></Link></div>
          <div className="pf-sec">
            <h3>Your jobs ({booked.length})</h3>
            {booked.map((j) => <JobRow key={j.id} job={j} showHost={showHost} />)}
            {!booked.length && <p className="muted" style={{ margin: 0 }}>No jobs booked yet.</p>}
          </div>
          <div className="pf-sec">
            <h3>Open jobs ({open.length})</h3>
            <p className="muted" style={{ fontSize: 13, margin: "-4px 0 10px" }}>The next 3 weeks. Tap if you can do it. Your host picks who gets each job.</p>
            {open.map((j) => <JobRow key={j.id} job={j} showHost={showHost} />)}
            {!open.length && <p className="muted" style={{ margin: 0 }}>No open jobs right now.</p>}
          </div>
        </>
      ) : !invites.length && (
        <div className="pf-sec">
          <h3>No invite for this email yet</h3>
          <p className="muted" style={{ marginTop: 0 }}>Ask your host to add <b>{email}</b> as a cleaner, spelled exactly like that. If they used a different email, sign out and use that one.</p>
        </div>
      )}

      {names.length > 0 && pushReady && <Notify publicKey={pushPublicKey} what="Hear straight away when you're given a clean, or one changes." />}

      {!hosting && (
        <form action={startHosting} className="home-out">
          <button type="submit">I have my own properties to set up</button>
        </form>
      )}
      <form action={signOut} className="home-out">
        <p>Signed in as {email}</p>
        <button type="submit">Sign out</button>
      </form>
    </main>
    </>
  );
}
