import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/app/Shell";
import { signOut } from "@/app/sign-in/actions";
import { loadWorkspace } from "@/lib/workspace";
import Form from "./Form";

export const metadata: Metadata = { title: "Settings · Host Tracker" };

export default async function Page() {
  const { supabase, email, workspace: w, properties, cleaners } = await loadWorkspace();
  const alsoCleans = (await supabase.rpc("is_cleaner")).data;
  const ready = !!w.setup_done_at;
  const row = (href: string, title: string, sub: string) => <Link className="row ap-row" href={href}><span><strong>{title}</strong><br /><span className="muted">{sub}</span></span><span className="muted">Open</span></Link>;
  return (
    <Shell on="settings" region={{ country: w.country, currency: w.currency, zone: w.time_zone }} title="Settings" sub={`Signed in as ${email}`}>
      {!ready && <p><Link href="/setup" className="ap-back">Back to setup</Link></p>}
      <div className="cols">
        <Form initial={{ name: w.host_name, country: w.country, currency: w.currency, zone: w.time_zone, taxName: w.tax_name, taxRate: w.tax_rate == null ? "" : String(Number(w.tax_rate)) }} />
        <div>
          {ready && <>
            <h2>Your homes</h2>
            <div className="card rows">{properties.map((p) => <Link key={p.id} href={`/p/${p.id}`} className="row ap-row"><span><strong>{p.name}</strong>{p.town && <><br /><span className="muted">{p.town}</span></>}</span><span className="muted">Open</span></Link>)}</div>
          </>}
          <section>
            <h2>Set up</h2>
            <div className="card rows">
              {row("/setup", "Homes, photos and bookings", "Times, bins, listing and calendar links")}
              {ready && row("/cleaning", "Cleaners", cleaners.length ? cleaners.map((c) => c.name).join(", ") : "None yet")}
              {ready && row("/gmail", "Guest names from Gmail", "Fills in Airbnb names and payouts")}
              {alsoCleans && row("/jobs", "Your cleaning jobs", "For places you clean for someone else")}
            </div>
          </section>
          <form action={signOut} style={{ marginTop: 20 }}><button type="submit" className="soft">Sign out</button></form>
        </div>
      </div>
    </Shell>
  );
}
