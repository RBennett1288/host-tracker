import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Shell from "@/app/Shell";
import { stamp, todayIn } from "@/lib/dates";
import { periodDates } from "@/lib/money";
import { loadKnown } from "@/lib/pastData";
import { loadWorkspace } from "@/lib/workspace";
import Importer from "./Importer";

export const metadata: Metadata = { title: "Past bookings · Host Tracker" };

export default async function Page() {
  const { supabase, workspace: w, properties } = await loadWorkspace();
  if (!w.setup_done_at) redirect("/setup");
  const today = todayIn(w.time_zone), known = await loadKnown(supabase, w.id);
  const batches = [...Map.groupBy(known.filter((k) => k.imported_at), (k) => k.imported_at!)].sort(([a], [b]) => b.localeCompare(a)).map(([at, list]) => ({ at, when: stamp(at, w.time_zone), n: list.length }));
  return (
    <Shell on="bookings" region={{ country: w.country, currency: w.currency, zone: w.time_zone }} title="Past bookings" sub="Bring in stays and income from before you started here">
      <p><Link href="/bookings" className="ap-back">Back to bookings</Link></p>
      <Importer key={w.id} ws={w.id} today={today} start={periodDates("year", today, w.country)[0]} homes={properties.map((p) => ({ id: p.id, name: p.name }))} known={known} batches={batches} />
    </Shell>
  );
}
