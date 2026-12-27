import { headers } from "next/headers";
import Link from "next/link";
import { addDays, dayOfMonth, daysBetween, monthName, monthSpan, niceDate, weekdayLetter } from "@/lib/dates";
import { loadBoard } from "@/lib/board";
import { alertsFor, liveStays, monthCost, nextAfter, nextIn, noCleaner, paidInMonth, plural, stayingNow, whoText, wholeDollars } from "@/lib/stays";
import AutoSync from "./AutoSync";
import CloseoutCard from "./CloseoutCard";
import Invites from "./Invites";
import { JobCard } from "./JobCard";
import { LaundryRow } from "./Laundry";
import Nav from "./Nav";
import { signOut } from "./sign-in/actions";

const TONES = ["#6b807c", "#8fa29d", "#b3c2be", "#a3b1a2", "#c2ccc4"];
const DAYS = 14, W = 40;

export default async function Home() {
  const { supabase, email, workspace, homes, cleaners, team, laundry, today, syncDue } = await loadBoard();
  const [alsoCleans, h] = await Promise.all([supabase.rpc("is_cleaner"), headers()]);
  const inviteLink = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}/sign-in?cleaner=1`;
  const warningDays = workspace.cleaner_warning_days, month = today.slice(0, 7);
  const soon = (date: string, days: number) => date >= today && daysBetween(today, date) < days;

  const boards = homes.map((home) => {
    const live = liveStays(home.stays);
    return {
      home, live,
      alerts: alertsFor({ ...home, today, warningDays, outOfStock: home.stock.filter((x) => x.have === 0).map((x) => x.name) }),
      paid: paidInMonth(home.stays, month),
    };
  });
  const alerts = boards.flatMap((b) => b.alerts.map((a) => ({ ...a, home: b.home.id })));
  const count = (f: (live: ReturnType<typeof liveStays>) => number) => boards.reduce((n, b) => n + f(b.live), 0);
  const jobs = boards.flatMap(({ home, live }) => live.filter((s) => soon(s.checkout, Math.max(21, warningDays))).map((stay) => ({ home, stay, next: nextAfter(live, stay) })))
    .sort((a, b) => a.stay.checkout.localeCompare(b.stay.checkout));
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const out = laundry.filter((x) => x.status !== "back").sort((a, b) => a.due_on.localeCompare(b.due_on));
  const nothingYet = homes.every((h) => !h.stays.length);

  return (
    <div id="pf">
      <Nav homes={homes} />
      <h2 className="pf-h">Your properties</h2>
      <p className="pf-date">{niceDate(today)} · {homes.length} {homes.length === 1 ? "property" : "properties"}</p>
      <AutoSync due={syncDue} first={nothingYet} />

      <div className="pf-stats">
        <div className="pf-stat"><span>Check-ins this week</span><b>{count((l) => l.filter((s) => soon(s.checkin, 7)).length)}</b></div>
        <div className="pf-stat"><span>Cleans this week</span><b>{count((l) => l.filter((s) => soon(s.checkout, 7)).length)}</b></div>
        <div className="pf-stat good"><span>Paid in this month</span><b>{wholeDollars(boards.reduce((n, b) => n + b.paid, 0))}</b></div>
        <div className={`pf-stat${alerts.length ? " warn" : ""}`}><span>Needs attention</span><b>{alerts.length}</b></div>
      </div>

      {alerts.length > 0 && (
        <div className="pf-sec">
          <h3>⚠️ Needs attention</h3>
          {alerts.map((a) => (
            <Link key={a.home + a.key} className="pf-alert" href={`/p/${a.home}?tab=${a.tab}`}>{a.icon} <b>{a.title}</b>{a.text}</Link>
          ))}
        </div>
      )}

      <div className="pf-sec">
        <h3>📅 All calendars<span className="pf-mon">{monthSpan(today, days[DAYS - 1])}</span></h3>
        <div className="pf-cal" tabIndex={0} aria-label="Calendar, scrolls sideways">
          <div className="pf-cal-in">
            <div className="pf-row hd">
              <div className="pf-name" />
              <div className="pf-days" style={{ width: DAYS * W }}>
                {days.map((d, i) => {
                  const newMonth = i > 0 && dayOfMonth(d) === 1;
                  return <div key={d} className={`pf-d${i ? "" : " today"}${newMonth ? " m1" : ""}`} style={{ left: i * W }}>{newMonth ? monthName(d).toUpperCase() : weekdayLetter(d)}<b>{dayOfMonth(d)}</b></div>;
                })}
              </div>
            </div>
            {boards.map(({ home, live }) => (
              <div className="pf-row" key={home.id}>
                <div className="pf-name">{home.name}</div>
                <div className="pf-days" style={{ width: DAYS * W }}>
                  {live.filter((s) => s.checkout > today && daysBetween(today, s.checkin) < DAYS).map((s) => {
                    const a = Math.max(-0.5, daysBetween(today, s.checkin) + 0.5), z = Math.min(DAYS, daysBetween(today, s.checkout) + 0.5);
                    const open = noCleaner(s) && soon(s.checkout, warningDays);
                    return <Link key={s.id} href={`/p/${home.id}?tab=bookings&open=${s.id}`} className={`pf-bar${s.checkin <= today ? " now" : ""}${open ? " nc" : ""}`} style={{ left: a * W + 2, width: (z - a) * W - 4 }}>{s.name}</Link>;
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>Green = staying now · red outline = no cleaner booked</p>
      </div>

      <div className="pf-sec">
        <h3>🧹 Job board</h3>
        {jobs.length > 0 && <p className="muted" style={{ fontSize: 13, margin: "-4px 0 10px" }}>Cleaners mark if they&apos;re free (●) or not (✕). Tap a name to give them the job.</p>}
        {jobs.map((j) => <JobCard key={j.stay.id} {...j} cleaners={cleaners} selfClean={workspace.self_clean} rate={workspace.cleaner_rate == null ? null : Number(workspace.cleaner_rate)} />)}
        {!jobs.length && <p className="muted" style={{ margin: 0 }}>No cleans in the next 3 weeks.</p>}
      </div>

      <Invites hostName={workspace.host_name} team={team} homes={homes} link={inviteLink} />

      <div className="pf-sec">
        <h3>📝 Clean close-outs</h3>
        {homes.flatMap((home) => home.reports.map((r) => <CloseoutCard key={r.clean_id} report={r} place={home.name} />))}
        {homes.every((home) => !home.reports.length) && <p className="muted" style={{ margin: 0, fontSize: 14 }}>When a cleaner finishes, their restock list, damage report and photos show up here.</p>}
      </div>

      {workspace.laundry_used && (
        <div className="pf-sec">
          <h3>🧺 Laundry out <span className="pf-mon">{wholeDollars(monthCost(laundry, today))} this month</span></h3>
          <div className="card" style={{ margin: 0 }}>
            {out.map((x) => <LaundryRow key={x.id} row={x} today={today} home={homes.find((h) => h.id === x.property_id)?.name} />)}
            {!out.length && <p className="muted" style={{ margin: 0 }}>All laundry is back.</p>}
          </div>
        </div>
      )}

      <div className="pf-sec">
        <h3>🏠 Properties</h3>
        {boards.map(({ home, live, paid }, i) => {
          const tone = i % TONES.length, light = !home.photo && (tone === 2 || tone === 4);
          const now = stayingNow(live, today), next = nextIn(live, today), low = home.stock.filter((x) => x.have <= x.low);
          const clean = [...live].sort((a, b) => a.checkout.localeCompare(b.checkout)).find((s) => s.checkout >= today && !s.cleaned);
          return (
            <Link className="pf-card" href={`/p/${home.id}`} key={home.id}>
              <div className={`pf-top${light ? " lt" : ""}${home.photo ? " ph" : ""}`} style={{ background: home.photo ? `linear-gradient(rgba(0,0,0,.1),rgba(0,0,0,.5)),url(${home.photo}) center/cover` : TONES[tone] }}>
                <span className="pf-mono">{home.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>
                <div className="pf-tt"><strong>{home.name}</strong><span>{[home.town, home.facts.split(" · ")[0]].filter(Boolean).join(" · ")}</span></div>
                <span className={`pf-pill${now ? " occ" : ""}`}>{now ? "Guests in" : "Empty"}</span>
              </div>
              <div className="pf-body">
                <div className="row"><span>Staying now</span><span>{now ? `${now.name} · out ${niceDate(now.checkout)}` : "Empty"}</span></div>
                <div className="row"><span>Next check-in</span><span>{next ? `${next.name} · ${niceDate(next.checkin)}` : "None booked"}</span></div>
                <div className="row"><span>Next clean</span><span className={clean && noCleaner(clean) ? "bad" : ""}>{clean ? `${niceDate(clean.checkout)} · ${whoText(clean, cleaners) || "No one yet"}` : "–"}</span></div>
                <div className="row"><span>Paid in this month</span><span style={{ color: "var(--good)" }}>{wholeDollars(paid)}</span></div>
                <div className="row"><span>To restock</span><span className={low.length ? "bad" : ""}>{low.length ? plural(low.length, "item") : home.stock.length ? "All stocked" : "–"}</span></div>
                <span className="pf-open">Open {home.name} →</span>
              </div>
            </Link>
          );
        })}
      </div>

      {alsoCleans.data && <p style={{ textAlign: "center" }}><Link href="/jobs" className="ap-link">Cleaning for someone else? See your jobs →</Link></p>}
      <form action={signOut} className="home-out">
        <p>Signed in as {email}</p>
        <button type="submit">Sign out</button>
      </form>
    </div>
  );
}
