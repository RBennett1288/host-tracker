import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Shell from "@/app/Shell";
import { todayIn } from "@/lib/dates";
import { moneyFormat } from "@/lib/region";
import { blankProperty, rowToProperty } from "@/lib/setup";
import { loadWorkspace } from "@/lib/workspace";
import HomeEditor, { type HomeTab } from "../../HomeEditor";

export const metadata: Metadata = { title: "Home settings · Host Tracker" };
const TABS = ["details", "sites", "bins", "cleaners"];

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  const { workspace: w, properties, cleaners } = await loadWorkspace();
  if (!w.setup_done_at) redirect("/setup");
  const isNew = id === "new";
  const row = properties.find((p) => p.id === id);
  if (!isNew && !row) redirect("/settings");
  return (
    <Shell on="settings" region={{ country: w.country, currency: w.currency, zone: w.time_zone }} title={row ? row.name : "Add a home"}>
      <p><Link href="/settings" className="ap-back">Back to settings</Link></p>
      <HomeEditor key={id} isNew={isNew} only={properties.length === 1} ws={w.id} symbol={moneyFormat(w).symbol} today={todayIn(w.time_zone)}
        initial={row ? rowToProperty(row) : blankProperty(randomUUID())} start={(TABS.includes(tab ?? "") ? tab : "details") as HomeTab}
        cleaners={cleaners.map((c) => ({ id: c.id, name: c.name, on: isNew || c.cleaner_properties.some((x) => x.property_id === id) }))} />
    </Shell>
  );
}
