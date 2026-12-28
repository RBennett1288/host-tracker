"use client";

import Link from "next/link";
import { useState } from "react";
import { useMoney, useRegion } from "@/app/Region";
import Site from "@/app/Site";
import { longMonth, monthName } from "@/lib/dates";
import { byMonth, niceTop, rangeDates, RANGES, summary, type Range, type ReportHome } from "@/lib/reports";
import { plural } from "@/lib/stays";

const pct = (n: number | null) => (n == null ? "–" : `${Math.round(n * 100)}%`);
const many = (n: number) => Math.round(n * 10) / 10;

export default function View({ homes: all, today, hidden }: { homes: ReportHome[]; today: string; hidden: boolean }) {
  const { wholeDollars } = useMoney(), { country } = useRegion();
  const [range, setRange] = useState<Range>("month");
  const [home, setHome] = useState("");
  const homes = home ? all.filter((h) => h.id === home) : all;
  const label: Record<Range, string> = { month: `This month, ${longMonth(today)}`, last: "Last month", next3: "This month and the next two", past3: "Last 3 months", year: "This tax year so far", prev: "Last tax year" };
  const dates = rangeDates(range, today, country), s = summary(homes, dates);
  const top = Math.max(...s.sites.map((x) => x.earned), 0), topNights = Math.max(...s.sites.map((x) => x.nights), 0);
  return (
    <>
      <div className="re-f">
        <select aria-label="Which dates" value={range} onChange={(e) => setRange(e.target.value as Range)}>{RANGES.map((r) => <option key={r} value={r}>{label[r]}</option>)}</select>
        {all.length > 1 && <select aria-label="Which home" value={home} onChange={(e) => setHome(e.target.value)}><option value="">All homes</option>{all.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>}
      </div>
      <dl className="re-t">
        <div><dt>Nights filled</dt><dd>{pct(s.filled)}</dd><small>{s.booked} of {plural(s.open, "night")}</small></div>
        <div><dt>Income</dt><dd>{wholeDollars(s.earned)}</dd><small>{plural(s.stays, "stay")}</small></div>
        <div><dt>Average a night</dt><dd>{s.rate == null ? "–" : wholeDollars(s.rate)}</dd><small>After the site&apos;s fees</small></div>
        <div><dt>Average stay</dt><dd>{s.length == null ? "–" : plural(many(s.length), "night")}</dd><small>{s.ahead == null ? "Booked ahead: not known yet" : `Booked ${plural(Math.round(s.ahead), "day")} ahead`}</small></div>
      </dl>
      {s.unpriced > 0 && <p className="muted">{plural(s.unpriced, "stay")} {s.unpriced === 1 ? "has" : "have"} no payout typed in, so the money figures leave {s.unpriced === 1 ? "it" : "them"} out. <Link className="ap-link" href="/bookings">Add {s.unpriced === 1 ? "it" : "them"} in Bookings</Link></p>}
      <div className="cols">
        <div>
          <h2>Month by month</h2>
          <Months homes={homes} today={today} />
        </div>
        <div>
          <h2>Which site brings the most</h2>
          <div className="card rows">
            {s.sites.map((x) => (
              <div key={x.source} className="row re-s">
                <div><Site stay={{ source: x.source, from: x.from }} /><b>{top ? wholeDollars(x.earned) : plural(x.nights, "night")}</b></div>
                <i aria-hidden="true"><i style={{ width: `${top ? (x.earned / top) * 100 : (x.nights / topNights) * 100}%` }} /></i>
                <small>{plural(x.stays, "stay")}, {plural(x.nights, "night")}{x.rate != null && `, ${wholeDollars(x.rate)} a night`}</small>
              </div>
            ))}
            {!s.sites.length && <p className="muted">No stays in these dates.</p>}
          </div>
          {homes.length > 1 && <section>
            <h2>By home</h2>
            <div className="card rows">{homes.map((h) => { const x = summary([h], dates); return <button key={h.id} type="button" className="row ap-row" onClick={() => setHome(h.id)}><span><strong>{h.name}</strong><br /><span className="muted">{pct(x.filled)} filled{x.rate != null && `, ${wholeDollars(x.rate)} a night`}</span></span><b>{wholeDollars(x.earned)}</b></button>; })}</div>
          </section>}
        </div>
      </div>
      <p className="muted re-n">Money here is counted by the nights guests stay. The <Link className="ap-link" href="/money">Money page</Link> goes by the day you were paid, so the two won&apos;t match exactly.{hidden && " Hidden homes are left out."} Missing earlier stays? <Link className="ap-link" href="/bookings/import">Add past bookings</Link></p>
    </>
  );
}

/** Twelve columns, one colour. Tap or hover one to read it. */
function Months({ homes, today }: { homes: ReportHome[]; today: string }) {
  const { wholeDollars } = useMoney();
  const [what, setWhat] = useState<"filled" | "earned">("filled");
  const months = byMonth(homes, today), now = today.slice(0, 7) + "-01";
  const [on, setOn] = useState(now);
  const max = what === "filled" ? 1 : niceTop(Math.max(...months.map((m) => m.earned)));
  const show = (n: number) => (what === "filled" ? `${Math.round(n * 100)}%` : wholeDollars(n));
  const pick = months.find((m) => m.month === on) ?? months[5];
  const name = (m: string) => `${longMonth(m)} ${m.slice(0, 4)}`;
  return (
    <div className="card">
      <div className="seg re-w"><button type="button" className={what === "filled" ? "on" : ""} aria-pressed={what === "filled"} onClick={() => setWhat("filled")}>Nights filled</button><button type="button" className={what === "earned" ? "on" : ""} aria-pressed={what === "earned"} onClick={() => setWhat("earned")}>Income</button></div>
      <p className="re-r" aria-live="polite"><b>{name(pick.month)}</b> {pick.filled == null ? "Before you added this home" : `${pct(pick.filled)} filled (${pick.booked} of ${plural(pick.open, "night")}), ${wholeDollars(pick.earned)}`}</p>
      <div className="re-c">
        <div className="re-y" aria-hidden="true">{[max, max / 2, 0].map((n) => <span key={n}>{show(n)}</span>)}</div>
        <div className="re-b">
          {months.map((m) => { const v = what === "filled" ? m.filled ?? 0 : m.earned; return (
            <button key={m.month} type="button" className={m.month === pick.month ? "on" : ""} aria-label={`${name(m.month)}: ${m.filled == null ? "no details" : show(v)}`} onClick={() => setOn(m.month)} onMouseEnter={() => setOn(m.month)} onFocus={() => setOn(m.month)}>
              <span><i style={{ height: `${(v / max) * 100}%` }} /></span><small className={m.month === now ? "cur" : ""}>{monthName(m.month).slice(0, 3)}</small>
            </button>); })}
        </div>
      </div>
      <p className="muted">This month and later show what&apos;s booked so far.</p>
      <details className="add">
        <summary>See it as a table</summary>
        <table className="re-g"><thead><tr><th scope="col">Month</th><th scope="col">Filled</th><th scope="col">Nights</th><th scope="col">Income</th></tr></thead>
          <tbody>{months.map((m) => <tr key={m.month}><th scope="row">{name(m.month)}</th><td>{pct(m.filled)}</td><td>{m.booked}</td><td>{wholeDollars(m.earned)}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}
