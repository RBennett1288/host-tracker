import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AutoSync from "@/app/AutoSync";
import Shell from "@/app/Shell";
import { nextBinNight } from "@/lib/bins";
import { loadBoard } from "@/lib/board";
import { rowToProperty } from "@/lib/setup";
import Cleaning from "./Cleaning";

export const metadata: Metadata = { title: "Laundry and checklists · Host Tracker" };

export default async function Page({ params }: { params: Promise<{ home: string }> }) {
  const { home: id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const board = await loadBoard(id), { supabase, workspace: w, today } = board;
  const home = board.allHomes.find((h) => h.id === id);
  if (!home) notFound();
  const [items, ticks] = await Promise.all([
    supabase.from("checklist_items").select("id, kind, section, body").eq("property_id", id).order("position").order("created_at"),
    supabase.from("clean_ticks").select("clean_id, item_id, cleans!inner(done_at)").eq("cleans.property_id", id).is("cleans.done_at", null),
  ]);
  for (const r of [items, ticks]) if (r.error) throw new Error("Could not load: " + r.error.message);
  return (
    <Shell on="cleaning" region={board.region} title={home.name} sub="Next clean, laundry and checklists">
      <p><Link href="/cleaning" className="ap-back">Back to cleaning</Link></p>
      <AutoSync due={board.syncDue} first={!home.stays.length} />
      <div className="set-w">
        <Cleaning key={id} home={home} today={today} cleaners={board.cleaners} items={items.data!} ticks={ticks.data!}
          bin={nextBinNight(rowToProperty(board.properties.find((p) => p.id === id)!).bins, today)}
          laundry={w.laundry_used ? { rows: board.laundry, name: w.laundry_name, bagCost: w.laundry_bag_cost == null ? null : Number(w.laundry_bag_cost) } : null} />
      </div>
    </Shell>
  );
}
