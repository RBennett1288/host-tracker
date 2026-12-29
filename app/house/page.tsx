import type { Metadata } from "next";
import Nav from "@/app/Nav";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import House from "./House";

export const metadata: Metadata = { title: "Lists and keys · Host Tracker" };

export default async function Page({ searchParams }: { searchParams: Promise<{ home?: string }> }) {
  const [{ home: want }, { supabase, region, homes }] = await Promise.all([searchParams, loadBoard()]);
  const home = homes.find((h) => h.id === want) ?? homes[0];
  if (!home) return <Shell on="house" region={region} title="Lists and keys"><div className="card"><p className="muted" style={{ margin: 0 }}>Bring a home back in Settings to see its lists.</p></div></Shell>;
  const [lists, codes] = await Promise.all([
    supabase.from("list_items").select("id, kind, body, done_at, created_at").eq("property_id", home.id).order("created_at", { ascending: false }).limit(500),
    supabase.from("access_codes").select("id, label, code, note").eq("property_id", home.id).order("created_at"),
  ]);
  for (const r of [lists, codes]) if (r.error) throw new Error("Could not load: " + r.error.message);
  return (
    <Shell on="house" region={region} title="Lists and keys" sub="Reminders, shopping, codes and your listing links">
      <Nav homes={homes} on={home.id} base="/house?home=" />
      <House key={home.id} home={home} lists={lists.data!} codes={codes.data!} />
    </Shell>
  );
}
