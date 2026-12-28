import type { Metadata } from "next";
import Nav from "@/app/Nav";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { addDays } from "@/lib/dates";
import { liveStays, plural } from "@/lib/stays";
import { isOpen, schedule } from "@/lib/upkeep";
import { loadUpkeep } from "@/lib/upkeepData";
import { AddJob, JobRow, type Guest } from "./Jobs";
import Starters from "./Starters";
import { AddTask, TaskRow } from "./Tasks";

export const metadata: Metadata = { title: "Maintenance · Host Tracker" };

export default async function Page({ searchParams }: { searchParams: Promise<{ home?: string; guest?: string; report?: string }> }) {
  const want = await searchParams;
  const { supabase, workspace: w, region, homes, today } = await loadBoard(undefined, true);
  const all = await loadUpkeep(supabase, w.id);
  const every = homes.flatMap((h) => liveStays(h.stays));

  // Arriving from a guest's booking, or from damage a cleaner reported.
  const report = homes.flatMap((h) => h.reports).find((r) => r.clean_id === want.report);
  const from = every.find((s) => (report ? s.cleanId === report.clean_id : s.id === want.guest));
  const start = from && { home: from.propertyId, guest: from.id, title: report?.damage_text.replace(/\s+/g, " ").slice(0, 120) ?? "", claim: !!report };

  const one = homes.find((h) => h.id === want.home);
  const mine = <T extends { property_id: string }>(list: T[]) => list.filter((x) => (one ? x.property_id === one.id : homes.some((h) => h.id === x.property_id)));
  const { soon, later } = schedule(mine(all.tasks), today);
  const jobs = mine(all.jobs), open = jobs.filter(isOpen), closed = jobs.filter((j) => !isOpen(j));
  const used = new Set(jobs.map((j) => j.booking_id));
  const guests: Guest[] = every.filter((s) => (s.checkin <= today && s.checkout >= addDays(today, -90)) || used.has(s.id) || s.id === from?.id)
    .sort((a, b) => b.checkin.localeCompare(a.checkin)).map((s) => ({ id: s.id, home: s.propertyId, name: s.name, checkin: s.checkin, checkout: s.checkout, source: s.source }));
  const places = homes.map((h) => ({ id: h.id, name: h.name }));
  const task = (t: (typeof soon)[number]) => <TaskRow key={t.id} task={t} places={places} today={today} ws={w.id} />;
  const job = (j: (typeof open)[number]) => <JobRow key={j.id} job={j} guests={guests} places={places} today={today} ws={w.id} host={w.host_name} />;

  return (
    <Shell on="maintenance" region={region} title="Maintenance" sub={soon.length ? `${plural(soon.length, "job")} due in the next month` : "Nothing due in the next month"}>
      <Nav homes={places} on={one?.id} base="/maintenance?home=" />
      <div className="cols">
        <div>
          <h2>Due soon</h2>
          {soon.map(task)}
          {!soon.length && <div className="card"><p className="muted" style={{ margin: 0 }}>{later.length ? "Nothing in the next month." : "Start with our ready-made list. Tick what applies, and we'll remind you a week before each one."}</p></div>}
          <Starters key={"s" + one?.id} places={places} home={one?.id ?? ""} have={all.tasks.map((t) => ({ home: t.property_id, title: t.title }))} today={today} ws={w.id} />
          <AddTask key={"t" + one?.id} places={places} home={one?.id ?? places[0]?.id ?? ""} today={today} ws={w.id} />
          {later.length > 0 && <section><h2>Later</h2>{later.map(task)}</section>}
        </div>
        <div>
          <h2>Extra jobs</h2>
          <p className="muted lead">One-off fixes, like a broken blind. Link one to a guest if you want to claim the cost.</p>
          {open.map(job)}
          <AddJob key={"j" + one?.id + start?.guest} places={places} home={one?.id ?? places[0]?.id ?? ""} guests={guests} start={start} ws={w.id} />
          {closed.length > 0 && <details className="pastbox"><summary>Finished ({closed.length})</summary>{closed.map(job)}</details>}
        </div>
      </div>
    </Shell>
  );
}
