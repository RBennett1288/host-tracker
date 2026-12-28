import Link from "next/link";
import { notFound } from "next/navigation";
import AutoSync from "@/app/AutoSync";
import { Hero } from "@/app/Coast";
import standIn from "@/app/pics/home.webp";
import Nav from "@/app/Nav";
import Shell from "@/app/Shell";
import { nextBinNight } from "@/lib/bins";
import { loadBoard } from "@/lib/board";
import { loadBooks } from "@/lib/moneyData";
import { rowToProperty } from "@/lib/setup";
import { TABS, type Tab } from "@/lib/tabs";
import Property from "./Property";

export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; open?: string }>;
}) {
  const { id } = await params;
  const { tab, open } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const board = await loadBoard(id);
  const home = board.allHomes.find((h) => h.id === id);
  if (!home) notFound();
  const { supabase, workspace, today } = board, listing = home.links[0];

  const [lists, codes, items, ticks, books] = await Promise.all([
    supabase.from("list_items").select("id, kind, body, done_at, created_at").eq("property_id", id).order("created_at", { ascending: false }).limit(500),
    supabase.from("access_codes").select("id, label, code, note").eq("property_id", id).order("created_at"),
    supabase.from("checklist_items").select("id, kind, section, body").eq("property_id", id).order("position").order("created_at"),
    supabase.from("clean_ticks").select("clean_id, item_id, cleans!inner(done_at)").eq("cleans.property_id", id).is("cleans.done_at", null),
    loadBooks(supabase, workspace.id, id),
  ]);
  for (const r of [lists, codes, items, ticks]) if (r.error) throw new Error("Could not load: " + r.error.message);

  const money = (n: number | null) => (n == null ? null : Number(n));
  return (
    <Shell region={board.region} hero={
      <Hero photo={home.photo || standIn.src} title={home.name} sub={[home.town, home.facts].filter(Boolean).join(" · ")}>
        {listing && <a className="hero-link" href={listing.url} target="_blank" rel="noopener noreferrer">View on {listing.label === "Booking" ? "your site" : listing.label}</a>}
      </Hero>
    }>
      <Nav homes={board.homes} on={id} base="/p/" />
      {home.hidden && <div className="card hide-n"><b>This home is hidden.</b> <Link href="/settings" className="ap-link">Bring it back in Settings</Link></div>}
      <AutoSync due={board.syncDue} first={!home.stays.length} />
      <Property
        key={id}
        startTab={TABS.some((t) => t.key === tab) ? (tab as Tab) : "today"}
        startOpen={open ?? ""}
        home={home}
        today={today}
        minutes={board.minutes}
        cleaners={board.cleaners}
        bin={nextBinNight(rowToProperty(board.properties.find((p) => p.id === id)!).bins, today)}
        laundry={workspace.laundry_used ? { rows: board.laundry, name: workspace.laundry_name, bagCost: money(workspace.laundry_bag_cost) } : null}
        money={{ books, ws: workspace.id, cleaners: board.cleaners, tax: { name: workspace.tax_name, rate: money(workspace.tax_rate) }, pay: { rate: money(workspace.cleaner_rate), hours: { [id]: home.times.cleanHours } } }}
        warningDays={workspace.cleaner_warning_days}
        lists={lists.data!}
        codes={codes.data!}
        items={items.data!}
        ticks={ticks.data!}
      />
    </Shell>
  );
}
