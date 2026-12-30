import type { Metadata } from "next";
import Link from "next/link";
import { stamp } from "@/lib/dates";
import { loadWorkspace } from "@/lib/workspace";
import { connectUrl } from "@/lib/gmailScript";
import { gmailState, type MailRow } from "@/lib/gmailStatus";
import Connect, { Disconnect } from "./Connect";
import Steps from "./Steps";

export const metadata: Metadata = { title: "Guest names · Host Tracker" };

export default async function Page() {
  const { supabase, workspace } = await loadWorkspace();
  const { data, error } = await supabase.rpc("mail_status", { ws: workspace.id }).maybeSingle<MailRow>();
  const zone = workspace.time_zone;
  if (error) throw new Error("mail_status: " + error.message);
  const state = gmailState(data), when = data?.seen_at && stamp(data.seen_at, zone);
  const url = connectUrl(process.env.GMAIL_CONNECT_URL);
  return (
    <main className="wrap">
      <p><Link href="/settings" className="ap-back">Back to settings</Link></p>
      <h1 className="su-h">Guest names from Gmail</h1>
      <p className="muted su-p">Airbnb&apos;s calendar only shares dates. Its confirmation emails have the guest&apos;s name, numbers and your payout. Connect your Gmail once and we fill those in for you, every hour.</p>
      <Connect url={url} ws={workspace.id} host={workspace.host_name ?? ""} again={!!data} />
      <div className="su-card">
        <h3>Status</h3>
        {state === "working" ? <p className="su-p">✓ Working. Last checked in {when}.</p>
          : state === "stopped" ? <p className="ap-err">Nothing has come from your Gmail since {when}. Connect it again {url ? "above" : "below"}.</p>
          : state === "never" ? <p className="ap-err">Not working yet. The set-up was started, but nothing has ever come from your Gmail, so new bookings aren&apos;t getting names or payouts. Do the steps {url ? "above" : "below"} again, right to the end.</p>
          : <p className="muted su-p">{state === "waiting" ? "Waiting to hear from your Gmail for the first time. It can take up to an hour. Refresh this page to check." : "Not connected yet."}</p>}
        {data && <Disconnect ws={workspace.id} />}
      </div>
      <div className="su-card">
        <h3>What it can and can&apos;t do</h3>
        <p className="muted su-p">Google&apos;s permission lets it read your email, but not send, change or delete any. It only looks for Airbnb&apos;s &ldquo;Reservation confirmed&rdquo; emails, and we keep just the name, guest numbers, pets and payout. It never writes over something you typed.</p>
        <p className="muted su-p">You can stop it at any time with Disconnect, or in your Google account under third-party connections.</p>
      </div>
      <div className="su-card">
        <h3>Don&apos;t use Gmail, or not on Airbnb?</h3>
        <p className="muted su-p"><Link href="/bookings/import">Upload a bookings file</Link> from Airbnb, Booking.com or Stayz to fill in names, or open a booking and type the name in.</p>
      </div>
      {url ? <details className="add"><summary>Prefer to run your own private copy?</summary><Steps again={!!data} /></details> : <Steps again={!!data} />}
    </main>
  );
}
