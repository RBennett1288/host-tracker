import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/app/Shell";
import { pushPublicKey, pushReady } from "@/lib/push";
import { loadWorkspace } from "@/lib/workspace";
import Notify from "./Notify";

export const metadata: Metadata = { title: "Notifications · Host Tracker" };

export default async function Page() {
  const { workspace: w } = await loadWorkspace();
  return (
    <Shell on="settings" region={{ country: w.country, currency: w.currency, zone: w.time_zone }} title="Notifications" sub="Know straight away, even with the app closed">
      <div className="set-w">
        <p><Link href="/settings" className="ap-back">Back to settings</Link></p>
        {pushReady ? <Notify publicKey={pushPublicKey} what="A short alert pops up when something needs you." /> : <div className="card"><p className="muted" style={{ margin: 0 }}>Notifications aren&apos;t set up for this app yet.</p></div>}
        <section>
          <h2>What you&apos;ll hear about</h2>
          <div className="card"><ul className="nt-l"><li>A new booking, or a cancelled one, from Airbnb, Booking.com or Stayz</li><li>A cleaner saying they can or can&apos;t do a job</li><li>A finished clean, with any damage or low supplies</li></ul>
            <p className="muted">Booking sites are checked about once an hour, so a new booking can take that long to show up. Guest names aren&apos;t shown, in case someone else sees your screen.</p></div>
        </section>
        <section>
          <h2>Other people and devices</h2>
          <div className="card"><p>Turn this on once on each phone or computer you use. Managers do the same on theirs. Cleaners have their own switch on their jobs page, for jobs only.</p></div>
        </section>
      </div>
    </Shell>
  );
}
