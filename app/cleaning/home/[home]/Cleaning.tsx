"use client";

import { finishClean } from "@/app/actions";
import Link from "next/link";
import BinIcon from "@/app/BinIcon";
import Checklists from "@/app/Checklists";
import CloseoutCard from "@/app/CloseoutCard";
import { WhoPick } from "@/app/JobCard";
import { LaundrySection } from "@/app/Laundry";
import { useSave } from "@/app/useSave";
import { BINS } from "@/lib/bins";
import { daysBetween, niceDate, whenText } from "@/lib/dates";
import { cleanWindow, liveStays, nextAfter, nextClean, plural, whoText } from "@/lib/stays";
import type { nextBinNight } from "@/lib/bins";
import type { Home, Laundry, Person } from "@/lib/board";
import type { CheckItem } from "@/app/jobs/types";

type Props = {
  home: Home; today: string; cleaners: Person[]; bin: ReturnType<typeof nextBinNight>;
  laundry: { rows: Laundry[]; name: string; bagCost: number | null } | null;
  items: CheckItem[]; ticks: { clean_id: string; item_id: string }[];
};

export default function Cleaning({ home, today, cleaners, bin, laundry, items, ticks }: Props) {
  const { busy, run, problem } = useSave();
  const live = liveStays(home.stays);
  const stay = nextClean(live, today);
  const next = stay && nextAfter(live, stay);
  const away = stay ? daysBetween(today, stay.checkout) : 0;
  const same = !!stay && next?.checkin === stay.checkout;
  const later = live.filter((s) => s !== stay && !s.cleaned && s.checkout >= today).sort((a, b) => a.checkout.localeCompare(b.checkout)).slice(0, 6);

  return (
    <>
      <div id="cleanAlert">
        {stay ? (
          <div className="alert hot nextclean">
            <strong>{away < 0 ? "Unfinished clean" : "Next clean"}: {niceDate(stay.checkout)} ({whenText(away)})</strong><br />
            {stay.name} out by {home.checkoutText}. {next ? (same ? `${next.name} in from ${home.checkinText} the same day.` : `${next.name} arrives ${niceDate(next.checkin)} at ${home.checkinText}.`) : "No next booking yet."}
            {cleanWindow(home.times, stay, next).tight && <><br /><span className="jwarn">Only {cleanWindow(home.times, stay, next).gap}h between guests, a clean takes {home.times.cleanHours}h</span></>}
            <WhoPick key={stay.id} stay={stay} team={home.team} cleaners={cleaners} />
            {next && <div className="towels one"><strong>Next booking -</strong> {next.guests ? `${plural(next.guests, "guest")} · ${plural(next.guests, "set")} of towels` : "guests not set"}{next.dog && " · 🐕 dog"}</div>}
            {bin?.night === stay.checkout && (
              <div className="binnight">
                <div className="bins2">{bin.bins.map((k) => <BinIcon key={k} kind={k} />)}</div>
                <div><strong>BIN NIGHT: put the bins out!</strong><br />{bin.bins.map((k) => BINS[k].label).join(" + ")} out on the roadside that night.</div>
              </div>
            )}
            {away <= 0
              ? <button type="button" className="filebtn" disabled={busy} onClick={() => run(() => finishClean(stay.id, true))}>{busy ? "Saving…" : "✓ Clean finished: file it in Past stays"}</button>
              : <p className="muted" style={{ margin: "12px 0 0" }}>You can tick this clean off on check-out day.</p>}
            {problem}
          </div>
        ) : (
          <div className="alert hot nextclean"><strong>No cleans to do</strong><br />Cleans appear here by themselves, one for each check-out.</div>
        )}
      </div>

      {later.length > 0 && (
        <section>
          <h2>Coming up</h2>
          <div className="card"><div className="rows">
            {later.map((s) => (
              <Link key={s.id} className="row ap-row" href={`/bookings?home=${home.id}&open=${s.id}`}>
                <span><strong>{niceDate(s.checkout)}</strong><br /><span className="muted">after {s.name}</span></span>
                <span className={whoText(s, cleaners) ? "" : "ap-bad"}>{whoText(s, cleaners) || "No one yet"}</span>
              </Link>
            ))}
          </div></div>
        </section>
      )}

      {laundry && <LaundrySection propertyId={home.id} today={today} {...laundry} />}

      {home.reports.length > 0 && (
        <section>
          <h2>Cleaning reports</h2>
          {home.reports.slice(0, 3).map((r) => <CloseoutCard key={r.clean_id} report={r} />)}
          {home.reports.length > 3 && (
            <details className="card fold">
              <summary><span>Earlier reports</span><b className="muted">{home.reports.length - 3}</b></summary>
              {home.reports.slice(3).map((r) => <CloseoutCard key={r.clean_id} report={r} />)}
            </details>
          )}
        </section>
      )}

      <Link href={`/cleaning/guide/${home.id}`} className="card msg-n"><span><b>Room guide</b><small>Photos of how each room should look, and notes for your cleaner</small></span><span className="pill">Open</span></Link>
      <Checklists key={stay?.cleanId} propertyId={home.id} cleanId={stay?.cleanId ?? ""} items={items} ticks={ticks.filter((t) => t.clean_id === stay?.cleanId).map((t) => t.item_id)} />
    </>
  );
}
