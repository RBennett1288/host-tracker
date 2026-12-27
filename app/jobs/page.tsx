import type { Metadata } from "next";
import Link from "next/link";
import { todayAU } from "@/lib/dates";
import { requireUser } from "@/lib/supabase";
import { signOut } from "../sign-in/actions";
import { startHosting } from "./actions";
import JobRow, { InviteCard } from "./JobRow";
import type { CleanerHome } from "./types";

export const metadata: Metadata = { title: "Your jobs · Host Tracker" };

export default async function Page() {
  const { supabase, userId, email } = await requireUser();
  const [mine, ws] = await Promise.all([
    supabase.rpc("cleaner_home"),
    supabase.from("workspaces").select("setup_done_at").eq("owner_id", userId).maybeSingle(),
  ]);
  if (mine.error) throw new Error("cleaner_home: " + mine.error.message);
  const { names, invites, jobs } = mine.data as CleanerHome;
  const booked = jobs.filter((j) => j.mine), open = jobs.filter((j) => !j.mine);
  const showHost = new Set(jobs.map((j) => j.host)).size > 1;
  const today = todayAU();
  const hosting = !!ws.data?.setup_done_at;

  return (
    <div id="pf">
      <div className="lg-top">
        <span className="lg-logo sm">H</span><b>Host Tracker</b>
        <form action={signOut} style={{ marginLeft: "auto" }}><button type="submit" className="lg-out">Sign out</button></form>
      </div>
      {names.length > 0 && <h2 className="pf-h">Hi {names[0]}</h2>}
      <p className="pf-date">Signed in as {email}</p>
      {hosting && <p><Link href="/" className="ap-link">← Your own properties</Link></p>}

      {invites.map((i) => <InviteCard key={i.id} invite={i} />)}

      {names.length > 0 ? (
        <>
          <div className="pf-sec">
            <h3>✅ Your jobs ({booked.length})</h3>
            {booked.map((j) => <JobRow key={j.id} job={j} showHost={showHost} today={today} />)}
            {!booked.length && <p className="muted" style={{ margin: 0 }}>No jobs booked yet.</p>}
          </div>
          <div className="pf-sec">
            <h3>📋 Open jobs ({open.length})</h3>
            <p className="muted" style={{ fontSize: 13, margin: "-4px 0 10px" }}>The next 3 weeks. Tap if you can do it. Your host picks who gets each job.</p>
            {open.map((j) => <JobRow key={j.id} job={j} showHost={showHost} today={today} />)}
            {!open.length && <p className="muted" style={{ margin: 0 }}>No open jobs right now.</p>}
          </div>
        </>
      ) : !invites.length && (
        <div className="pf-sec">
          <h3>No invite for this email yet</h3>
          <p className="muted" style={{ marginTop: 0 }}>Ask your host to add <b>{email}</b> as a cleaner, spelled exactly like that. If they used a different email, sign out and use that one.</p>
        </div>
      )}

      {!hosting && (
        <form action={startHosting} className="home-out">
          <button type="submit">I have my own properties to set up</button>
        </form>
      )}
    </div>
  );
}
