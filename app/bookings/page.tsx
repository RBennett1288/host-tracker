import type { Metadata } from "next";
import Link from "next/link";
import AutoSync from "@/app/AutoSync";
import Nav from "@/app/Nav";
import Shell from "@/app/Shell";
import Site, { SiteKey } from "@/app/Site";
import { loadBoard } from "@/lib/board";
import { addDays, dayOfMonth, daysBetween, longMonth, monthName, monthSpan, niceDate, weekdayLetter } from "@/lib/dates";
import { liveStays, noCleaner, plural } from "@/lib/stays";
import Bookings from "./Bookings";
import GmailNote from "./GmailNote";

export const metadata: Metadata = { title: "Bookings · Host Tracker" };
const DAYS = 21, W = 44;

export default async function Page({ searchParams }: { searchParams: Promise<{ home?: string; open?: string }> }) {
  const { home: want, open } = await searchParams;
  let board = await loadBoard();
  const one = board.allHomes.find((h) => h.id === want) ?? (board.homes.length === 1 ? board.homes[0] : undefined);
  if (one) board = await loadBoard(one.id); // with its past stays too
  const { homes, today, region, syncDue } = board;

  if (one) {
    const home = board.allHomes.find((h) => h.id === one.id)!;
    return (
      <Shell on="bookings" region={region} title="Bookings" sub={homes.length > 1 && !home.hidden ? undefined : home.name}>
        <Nav homes={homes} on={home.id} base="/bookings?home=" />
        <AutoSync due={syncDue} first={!home.stays.length} />
        <GmailNote supabase={board.supabase} workspace={board.workspace} />
        <Bookings key={home.id} home={home} today={today} minutes={board.minutes} cleaners={board.cleaners} opened={open ?? ""} />
      </Shell>
    );
  }

  const boards = homes.map((home) => ({ home, live: liveStays(home.stays).filter((s) => s.checkout >= today) }));
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const coming = boards.flatMap(({ home, live }) => live.map((stay) => ({ home, stay }))).sort((a, b) => a.stay.checkin.localeCompare(b.stay.checkin));
  const months = [...Map.groupBy(coming, (x) => (x.stay.checkin < today ? today : x.stay.checkin).slice(0, 7))];

  return (
    <Shell on="bookings" region={region} title="Bookings" sub={`${plural(homes.length, "home")}, ${plural(coming.length, "stay")} coming up`}>
      <Nav homes={homes} base="/bookings?home=" />
      <AutoSync due={syncDue} first={homes.every((h) => !h.stays.length)} />
      <GmailNote supabase={board.supabase} workspace={board.workspace} />
      <h2>Calendar<span className="ap-side">{monthSpan(today, days[DAYS - 1])}</span></h2>
      <div className="pf-cal" tabIndex={0} aria-label="Calendar, scrolls sideways">
        <div className="pf-cal-in">
          <div className="pf-row hd">
            <div className="pf-name" />
            <div className="pf-days" style={{ width: DAYS * W }}>
              {days.map((d, i) => {
                const newMonth = i > 0 && dayOfMonth(d) === 1;
                return <div key={d} className={`pf-d${i ? "" : " today"}${newMonth ? " m1" : ""}`} style={{ left: i * W }}>{newMonth ? monthName(d) : weekdayLetter(d)}<b>{dayOfMonth(d)}</b></div>;
              })}
            </div>
          </div>
          {boards.map(({ home, live }) => (
            <div className="pf-row" key={home.id}>
              <div className="pf-name">{home.name}</div>
              <div className="pf-days" style={{ width: DAYS * W }}>
                {live.filter((s) => s.checkout > today && daysBetween(today, s.checkin) < DAYS).map((s) => {
                  const a = Math.max(0, daysBetween(today, s.checkin) + 0.5), z = Math.min(DAYS, daysBetween(today, s.checkout) + 0.5);
                  return <Link key={s.id} href={`/bookings?home=${home.id}&open=${s.id}`} className={`pf-bar ${s.source}`} style={{ left: a * W + 2, width: (z - a) * W - 4 }}>{s.name}</Link>;
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <SiteKey />
      <p><Link href="/calendars" className="ap-link">Block these dates on your other booking sites</Link></p>
      <p><Link href="/bookings/import" className="ap-link">Add past bookings from a file</Link></p>
      <p><Link href="/gmail" className="ap-link">Fill in Airbnb guest names from Gmail</Link></p>

      {months.map(([m, list]) => (
        <section key={m}>
          <h2>{longMonth(m)}</h2>
          <div className="card rows">
            {list.map(({ home, stay: s }) => (
              <Link key={s.id} className="row ap-row" href={`/bookings?home=${home.id}&open=${s.id}`}>
                <span><strong>{s.name}</strong> <Site stay={s} /><br /><span className="muted">{home.name}, {niceDate(s.checkin)} to {niceDate(s.checkout)}</span></span>
                <span className={noCleaner(s) ? "ap-bad" : "muted"}>{noCleaner(s) ? "No cleaner" : plural(s.nights, "night")}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
      {!coming.length && <div className="card"><p className="muted" style={{ margin: 0 }}>No stays yet. Pick a home above to add one, or paste your calendar links in <Link href="/settings">Settings</Link>.</p></div>}
    </Shell>
  );
}
