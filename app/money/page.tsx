import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { longMonth } from "@/lib/dates";
import { loadBooks } from "@/lib/moneyData";
import { moneyFormat } from "@/lib/region";
import { liveStays, paidInMonth, plural } from "@/lib/stays";
import View from "./View";

export const metadata: Metadata = { title: "Money · Host Tracker" };

export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const [{ add }, { supabase, region, workspace: w, homes, cleaners, today }] = await Promise.all([searchParams, loadBoard(undefined, true)]);
  const books = await loadBooks(supabase, w.id);
  const { wholeDollars } = moneyFormat(region);
  const missing = homes.map((h) => ({ ...h, n: liveStays(h.stays).filter((s) => s.payout == null && s.checkout >= today).length })).filter((h) => h.n);
  return (
    <Shell on="money" region={region} title="Money" sub={`${wholeDollars(homes.reduce((n, h) => n + paidInMonth(h.stays, today.slice(0, 7)), 0))} from guests in ${longMonth(today)}`}>
      <View key={w.id} books={books} stays={homes.flatMap((h) => h.stays)} homes={homes.map(({ id, name, mortgage }) => ({ id, name, mortgage }))} today={today} ws={w.id} adding={!!add} cleaners={cleaners}
        tax={{ name: w.tax_name, rate: w.tax_rate == null ? null : Number(w.tax_rate) }}
        pay={{ rate: w.cleaner_rate == null ? null : Number(w.cleaner_rate), hours: Object.fromEntries(homes.map((h) => [h.id, h.times.cleanHours])) }}
        tell={missing.length > 0 && <div className="card"><b>Stays with no payout yet</b><p className="muted">Type in the amount from your booking site.</p><div className="rows">{missing.map((h) => <Link key={h.id} href={`/p/${h.id}?tab=bookings`} className="row ap-row"><span>{h.name}</span><span className="muted">{plural(h.n, "stay")}</span></Link>)}</div></div>} />
    </Shell>
  );
}
