import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/supabase";
import Steps from "./Steps";

export const metadata: Metadata = { title: "Guest names · Host Tracker" };

export default async function Page() {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("mail_status").maybeSingle<{ created_at: string; seen_at: string | null }>();
  if (error) throw new Error("mail_status: " + error.message);
  const seen = data?.seen_at ? new Date(data.seen_at) : null;
  const late = seen && Date.now() - seen.getTime() > 26 * 36e5;
  const when = seen && new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(seen);
  return (
    <>
      <p><Link href="/" className="ap-link">← Back to your properties</Link></p>
      <h1 className="su-h">Guest names from Gmail</h1>
      <p className="muted su-p">Airbnb&apos;s calendar only shares dates. Its confirmation emails have the guest&apos;s name, numbers and your payout. A small helper in your own Google account can send those here every hour.</p>
      <div className="su-card">
        <h3>Status</h3>
        {when && !late ? <p className="su-p">✓ Working. Last checked in {when}.</p>
          : when ? <p className="ap-err">The helper hasn&apos;t checked in since {when}. Set it up again below.</p>
          : <p className="muted su-p">{data ? "Waiting for the helper to check in. Finish the steps below, then refresh this page." : "Not set up yet."}</p>}
      </div>
      <div className="su-card">
        <h3>What it can and can&apos;t do</h3>
        <p className="muted su-p">It can read your email but not send, change or delete it. It only looks for Airbnb&apos;s &ldquo;Reservation confirmed&rdquo; emails, and we keep just the name, guest numbers, pets and payout. It never writes over something you typed.</p>
      </div>
      <Steps again={!!data} />
    </>
  );
}
