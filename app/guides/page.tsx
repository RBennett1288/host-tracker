import type { Metadata } from "next";
import Nav from "@/app/Nav";
import Shell from "@/app/Shell";
import { mainUrl } from "@/lib/tell";
import { loadBoard } from "@/lib/board";
import { loadMessages } from "@/lib/outbox";
import { formatTime } from "@/lib/dates";
import { DAYS } from "@/lib/bins";
import { one } from "@/lib/setup";
import type { Part } from "@/lib/guide";
import Editor, { type Section, type Settings } from "./Editor";

export const metadata: Metadata = { title: "Guest guide · Host Tracker" };

export default async function Page({ searchParams }: { searchParams: Promise<{ home?: string }> }) {
  const board = await loadBoard(), { supabase, workspace: w, homes, region } = board;
  const { home: want } = await searchParams, home = homes.find((h) => h.id === want) ?? homes[0];
  const [{ places }, guide, sections, base] = await Promise.all([
    loadMessages(board),
    supabase.from("guest_guides").select("key, live, welcome, off, asks").eq("property_id", home.id).single(),
    supabase.from("guide_sections").select("id, title, body, photo_path").eq("property_id", home.id).order("position").order("created_at"),
    mainUrl(),
  ]);
  for (const x of [guide, sections]) if (x.error) throw new Error("Could not load the guide: " + x.error.message);
  const place = places.find((p) => p.id === home.id)!, i = place.info, row = board.properties.find((p) => p.id === home.id)!, bins = one(row.property_bins);
  // What each part will say, or "" when there's nothing saved for it yet.
  const says: Record<Part, string> = {
    arrive: `In from ${formatTime(row.checkin_time)}, out by ${formatTime(row.checkout_time)}${i.address ? `, ${i.address}` : ". No address yet"}`,
    entry: [i.getting_in, home.door && (home.door.everyStay ? "Your host will send you your door code." : home.door.code && `Door code: ${home.door.code}`)].filter(Boolean).join("\n"), parking: i.parking, know: i.good_to_know,
    wifi: i.wifi_name && `${i.wifi_name}${i.wifi_password ? `, password ${i.wifi_password}` : ", no password yet"}`,
    bins: bins && (bins.weekly.length || bins.alternating.length) ? `Collected on ${DAYS[bins.collection_day]}s` : "",
    pets: row.pets_allowed ? "Dogs are welcome" : "No dogs or other pets",
    help: w.guest_phone ? `Message or call you on ${w.guest_phone}` : "Add your mobile below, so guests can message you",
  };
  const g = guide.data as Settings & { key: string };
  return (
    <Shell on="guides" region={region} title="Guest guide" sub="One link with everything your guests need">
      <Nav homes={homes} on={home.id} base="/guides?home=" />
      <Editor key={home.id} ws={w.id} place={place} link={`${base}/guide/${g.key}`} guide={g} says={says} phone={w.guest_phone} sections={sections.data as Section[]}
        others={homes.filter((h) => h.id !== home.id).map(({ id, name }) => ({ id, name }))} />
    </Shell>
  );
}
