import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { stamp } from "@/lib/dates";
import { PLATFORMS } from "@/lib/setup";
import { liveStays } from "@/lib/stays";
import { siteUrl } from "@/lib/tell";
import Out from "./Out";

export const metadata: Metadata = { title: "Calendar links · Host Tracker" };
const SITES = [...PLATFORMS.map((p) => ({ key: p.key as string, label: p.label })), { key: "other", label: "Another site or calendar" }];

export default async function Page() {
  const { supabase, workspace: w, homes, today, region } = await loadBoard();
  const { data, error } = await supabase.from("calendar_links").select("property_id, platform, key, read_at").eq("workspace_id", w.id);
  if (error) throw new Error("Could not load calendar links: " + error.message);
  // The main address, so a link copied from a preview copy of the app still works.
  const main = process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const base = main ? `https://${main}` : await siteUrl();
  return (
    <Shell on="calendars" region={region} title="Calendar links" sub="Stop two sites booking the same dates">
      <p><Link href="/bookings" className="ap-back">Back to bookings</Link></p>
      <div className="card cal-how">
        <p>Give each booking site its own link from here. When a stay comes in from one place, or you add one yourself, the other sites block those dates.</p>
        <p className="muted">Sites check these links when it suits them, often every few hours, so two people could still book the same dates close together. Links share dates only, never guest names or prices.</p>
      </div>
      {homes.map((h) => (
        <section key={h.id}>
          <h2>{h.name}</h2>
          <div className="cal-grid">
            {SITES.map((s) => {
              const link = data.find((x) => x.property_id === h.id && x.platform === s.key);
              return <Out key={link?.key ?? s.key} ws={w.id} home={h.id} site={s.key} label={s.label}
                link={link ? `${base}/calendar/${link.key}.ics` : ""} seen={link?.read_at ? stamp(link.read_at, region.zone) : ""}
                count={liveStays(h.stays).filter((x) => x.source !== s.key && x.checkout > today).length}
                linked={s.key === "other" || h.linked.some((k) => k === s.key)} />;
            })}
          </div>
        </section>
      ))}
      <section>
        <h2>Good to know</h2>
        <div className="card">
          <p>To keep dates for yourself, add them as a stay in <Link href="/bookings">Bookings</Link>.</p>
          <p className="muted">Dates you&apos;ve hidden aren&apos;t blocked on other sites.</p>
        </div>
      </section>
    </Shell>
  );
}
