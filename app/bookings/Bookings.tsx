"use client";

import { ask } from "@/app/ask";
import { useEffect, useRef, useState } from "react";
import { deleteBooking, hideBooking, saveBooking, syncNow, type BookingForm } from "@/app/actions";
import { WhoPick } from "@/app/JobCard";
import { useMoney, useRegion } from "@/app/Region";
import Site, { SiteKey } from "@/app/Site";
import { useSave } from "@/app/useSave";
import type { Home, Person } from "@/lib/board";
import { addDays, dayOfMonth, daysBetween, monthName, monthSpan, niceDate, stamp, toMinutes, weekday, weekdayLetter, whenText } from "@/lib/dates";
import { cleanWindow, FEED_LABEL, liveStays, nextAfter, noCleaner, plural, stayingNow, whoText, type Stay } from "@/lib/stays";
import DoorCode from "./DoorCode";
import { CancelForm, Kept, PutBack } from "./Cancel";

const DAYS = 28, W = 46;
const FILTERS = [["all", "All"], ["week", "This week"], ["dog", "🐕 Dog"], ["same", "Same-day changeover"], ["nobody", "No one cleaning"]] as const;

export default function Bookings({ home, today, minutes, cleaners, opened }: { home: Home; today: string; minutes: number; cleaners: Person[]; opened: string }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [jump, setJump] = useState({ id: opened, n: 0 });
  useEffect(() => { if (opened) setJump((j) => ({ id: opened, n: j.n + 1 })); }, [opened]);
  const [note, setNote] = useState("");
  const open = (id: string) => { setFilter("all"); setJump((j) => ({ id, n: j.n + 1 })); };

  const live = liveStays(home.stays);
  const now = live.find((s) => s.checkin <= today && s.checkout === today && minutes < toMinutes(home.times.checkout)) ?? stayingNow(live, today);
  const upcoming = live.filter((s) => s.checkout >= today);
  const past = home.stays.filter((s) => !s.hidden && (s.cancelled || s.checkout < today)).sort((a, b) => b.checkin.localeCompare(a.checkin));
  const hidden = home.stays.filter((s) => s.hidden && s.checkout >= today);
  const isSame = (s: Stay) => nextAfter(live, s)?.checkin === s.checkout;
  const shown = upcoming.filter((s) =>
    filter === "week" ? daysBetween(today, s.checkin) <= 7 : filter === "dog" ? s.dog : filter === "same" ? isSame(s) : filter === "nobody" ? noCleaner(s) : true);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));

  return (
    <>
      {now && <NowCard stay={now} home={home} today={today} minutes={minutes} open={() => open(now.id)} />}
      <section>
        <h2>Calendar<span className="ap-side">{monthSpan(today, days[DAYS - 1])}</span></h2>
        <div className="tl-wrap" tabIndex={0} aria-label="Calendar, scrolls sideways">
          <div className="tl" style={{ width: DAYS * W }}>
            {days.map((d, i) => {
              const newMonth = i > 0 && dayOfMonth(d) === 1;
              return <div key={d} className={`tl-day${i ? "" : " today"}${weekday(d) % 6 ? "" : " wkend"}${newMonth ? " m1" : ""}`} style={{ left: i * W }}><span>{newMonth ? monthName(d).toUpperCase() : weekdayLetter(d)}</span><b>{dayOfMonth(d)}</b></div>;
            })}
            <div className="tl-lane">
              {live.filter((s) => s.checkout >= today && daysBetween(today, s.checkin) < DAYS).map((s) => {
                const a = Math.max(-0.5, daysBetween(today, s.checkin) + 0.5), out = daysBetween(today, s.checkout), z = Math.min(DAYS, out + 0.5);
                return (
                  <span key={s.id}>
                    {out > 0 && <button type="button" className={`tl-bar ${s.source}`} onClick={() => open(s.id)} style={{ left: a * W + 2, width: (z - a) * W - 4 }}>{s.name}{s.dog && " 🐕"}</button>}
                    {out < DAYS && <span className={`tl-clean${isSame(s) ? " same" : ""}`} style={{ left: (out + 0.5) * W - 11 }} title="Clean">🧹</span>}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
        <SiteKey />
        <Feeds home={home} />
        <p className="ap-feeds"><a href="/calendars" className="ap-link">Block these dates on your other booking sites</a></p>
      </section>
      <section>
        <h2>Upcoming stays</h2>
        <div className="bfilters">
          {FILTERS.map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key} className={filter === key ? "on" : ""} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
        {note && <p role="status" className="ok">{note}</p>}
        {shown.map((s) => <Row key={s.id} said={setNote} stay={s} next={nextAfter(live, s)} home={home} cleaners={cleaners} today={today} jump={jump.id === s.id ? jump.n : 0} startOpen={opened === s.id} />)}
        {!shown.length && <div className="card"><p className="muted" style={{ margin: 0 }}>{upcoming.length ? "No stays match this filter." : "No stays yet. Add one below, or paste your calendar links in Setup."}</p></div>}
        <AddBooking home={home} />
        {hidden.length > 0 && (
          <details className="add">
            <summary>Hidden dates ({hidden.length})</summary>
            {hidden.map((s) => <HiddenRow key={s.id} stay={s} />)}
          </details>
        )}
      </section>
      <section>
        <details className="pastbox" style={{ marginTop: 0 }}>
          <summary>Past and cancelled stays ({past.length})</summary>
          <div id="past">
            <p><a href="/bookings/import" className="ap-link">Add past bookings from a file</a></p>
            {past.map((s) => <StayCard key={s.id} stay={s} home={home} cleaners={cleaners} today={today} past />)}
            {!past.length && <div className="card"><p className="muted" style={{ margin: 0 }}>No past stays yet.</p></div>}
          </div>
        </details>
      </section>
    </>
  );
}

function NowCard({ stay, home, today, minutes, open }: { stay: Stay; home: Home; today: string; minutes: number; open: () => void }) {
  const inAt = toMinutes(home.times.checkin), outAt = toMinutes(home.times.checkout);
  const gone = daysBetween(stay.checkin, today) * 1440 + minutes - inAt;
  const left = daysBetween(today, stay.checkout) * 1440 + outAt - minutes;
  if (gone < 0) return null; // arrives later today
  const night = Math.min(stay.nights, daysBetween(stay.checkin, today) + 1);
  const d = Math.floor(left / 1440), h = Math.floor((left % 1440) / 60);
  return (
    <button type="button" className="nowcard ap-block" onClick={open}>
      <span className="now-tag">STAYING NOW · {stay.checkout === today ? "CHECKOUT DAY" : `NIGHT ${night} OF ${stay.nights}`}</span>
      <div className="now-top"><strong>{stay.name}{stay.dog && " 🐕"} <Site stay={stay} /></strong><span>{stay.guests ? plural(stay.guests, "guest") : ""}</span></div>
      <div className="now-bar"><i style={{ width: `${Math.max(2, Math.min(100, Math.round((gone / (gone + left)) * 100)))}%` }} /></div>
      <span className="now-sub">Out {niceDate(stay.checkout)}, {home.checkoutText} · {d ? `${d}d ${h}h` : `${h}h ${left % 60}m`} to go</span>
    </button>
  );
}

function Feeds({ home }: { home: Home }) {
  const { busy, run, problem } = useSave();
  const { zone } = useRegion();
  const [note, setNote] = useState("");
  if (!home.linked.length) return <p className="muted ap-feeds">Paste your Airbnb, Booking.com or Stayz calendar link in <a href={`/settings/home/${home.id}?tab=sites`}>Settings</a> to bring bookings in by themselves.</p>;
  return (
    <div className="ap-feeds">
      {home.linked.map((key) => {
        const f = home.feeds.find((x) => x.platform === key);
        const ok = f?.ok_at && stamp(f.ok_at, zone);
        return <p key={key} className={f?.error ? "ap-err" : "muted"}><b>{FEED_LABEL[key]}</b> · {f?.error ? `${f.error}${ok ? ` Last worked ${ok}.` : ""}` : ok ? `up to date, ${ok}` : "not checked yet"}</p>;
      })}
      <button type="button" className="ghost small" disabled={busy} onClick={() => {
        setNote("");
        run(async () => {
          const r = await syncNow();
          if (!r.error && !r.failed) setNote("Checked just now.");
          return r;
        });
      }}>{busy ? "Checking…" : "Check now"}</button> {note && <span className="muted" role="status">{note}</span>}
      {problem}
      {home.linked.includes("airbnb") && <p className="muted">Want guest names filled in for you? <a href="/gmail">Connect Gmail</a></p>}
    </div>
  );
}

function Row({ stay, next, home, cleaners, today, jump, startOpen, said }: {
  said: (t: string) => void; stay: Stay; next?: Stay; home: Home; cleaners: Person[]; today: string; jump: number; startOpen: boolean;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(startOpen);
  useEffect(() => {
    if (!jump) return;
    setOpen(true);
    const t = setTimeout(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    return () => clearTimeout(t);
  }, [jump]);
  const inDays = daysBetween(today, stay.checkin), outDays = daysBetween(today, stay.checkout);
  const when = inDays > 0 ? `Arrives ${whenText(inDays)}` : outDays === 0 ? "Checks out today" : inDays === 0 ? "Arrives today" : `Staying · out ${whenText(outDays)}`;
  return (
    <details className="bkrow" ref={box} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <div className="bkr-l"><strong>{stay.name}{stay.dog && " 🐕"} <Site stay={stay} /></strong><span>{when} · {niceDate(stay.checkin)}</span></div>
        <div className="bkr-r">
          <span>{stay.guests ? `${plural(stay.guests, "guest")} · ` : ""}{stay.nights}n</span>
          {stay.isNew && <em className="new">NEW</em>}
          {noCleaner(stay) ? <em className="bad">No cleaner</em> : next?.checkin === stay.checkout && <em>Same-day</em>}
        </div>
      </summary>
      <StayCard stay={stay} next={next} home={home} cleaners={cleaners} today={today} said={said} />
    </details>
  );
}

function StayCard({ stay, next, home, cleaners, today, past, said }: {
  stay: Stay; next?: Stay; home: Home; cleaners: Person[]; today: string; past?: boolean; said?: (t: string) => void;
}) {
  const { dollars, symbol } = useMoney();
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const { busy, run, problem } = useSave();
  const inDays = daysBetween(today, stay.checkin), outDays = daysBetween(today, stay.checkout);
  const who = whoText(stay, cleaners);
  const gap = next ? daysBetween(stay.checkout, next.checkin) : null;
  const w = cleanWindow(home.times, stay, next);

  if (editing) {
    return <div className="card bk"><BookingFields home={home} stay={stay} done={() => setEditing(false)} cancel={() => setEditing(false)} /></div>;
  }
  return (
    <div className="card bk">
      {!past && (inDays > 0
        ? <div className="cd"><b>{inDays}</b><span>day{inDays === 1 ? "" : "s"} until check-in</span></div>
        : <div className="cd stay"><b>{outDays}</b><span>{outDays === 0 ? "checks out today" : `day${outDays === 1 ? "" : "s"} until check-out`}</span></div>)}
      <div className="bk-top">
        <div className="bk-name">{stay.name}{stay.dog && " 🐕"} <Site stay={stay} /></div>
        <div className="bk-money">{stay.cancelled && stay.kept != null ? dollars(stay.kept) : stay.payout ? dollars(stay.payout) : <span className="muted">{symbol} –</span>}</div>
      </div>
      <div className="bk-dates">{niceDate(stay.checkin)} → {niceDate(stay.checkout)}</div>
      <div className="bk-facts">
        <div><b>{stay.guests ?? "–"}</b><span>guest{stay.guests === 1 ? "" : "s"}</span></div>
        <div><b>{stay.nights}</b><span>night{stay.nights === 1 ? "" : "s"}</span></div>
        {stay.dog && <div><b>🐕</b><span>dog</span></div>}
      </div>
      {past && (
        <div className="chips">
          <span className={`chip ${stay.cancelled ? "short" : "past"}`}>{stay.cancelled ? "Cancelled" : "Stayed"}</span>
          {!stay.cancelled && <span className={`chip${stay.cleaned ? " good" : " warn"}`}>{stay.cleaned ? `Cleaned ✓${who && ` · ${who}`}` : "Clean not finished"}</span>}
        </div>
      )}
      {!past && (
        <div className={`clean${gap === 0 ? " hot" : gap !== null && gap <= 2 ? " warm" : ""}`}>
          <div className="cl-top"><b>Clean {niceDate(stay.checkout)}</b><span className="cl-have">{gap === null ? "No rush" : gap === 0 ? `⚠️ ${w.gap} hour${w.gap === 1 ? "" : "s"} to clean` : `${plural(gap, "day")} to clean`}</span></div>
          {stay.name} out by {home.checkoutText} · {next
            ? <>{next.name}{next.dog && " 🐕"} in {gap === 0 ? `from ${home.checkinText} the same day` : `${niceDate(next.checkin)}, ${home.checkinText}`}</>
            : "no next booking yet"} <span className="muted">({whenText(outDays)})</span>
          <WhoPick stay={stay} team={home.team} cleaners={cleaners} />
        </div>
      )}
      {!past && !stay.cancelled && <DoorCode stay={stay} home={home} />}
      {!past && stay.source === "booking" && !stay.typedName && !stay.cancelled && (
        <p className="muted" style={{ fontSize: 14 }}>Booking.com only tells us which nights are taken, so guests back to back, or dates you closed, can look like one long stay. <button type="button" className="ap-link" onClick={() => setEditing(true)}>Fix the dates</button></p>
      )}
      {stay.notes && <div className="bk-notes">{stay.notes}</div>}
      {stay.cancelled && <Kept stay={stay} home={home} today={today} />}
      {cancelling && <CancelForm stay={stay} home={home} today={today} close={() => setCancelling(false)} said={said} />}
      {!cancelling && <div className="ap-acts">
        {!stay.cancelled && <button type="button" className="ghost small" onClick={() => setEditing(true)}>Edit</button>}
        {!stay.cancelled && inDays <= 0 && <a className="ap-link" href={`/maintenance?guest=${stay.id}`}>Log an extra job</a>}
        {stay.source === "manual" && !stay.cancelled && !past && !stay.cleaned && <button type="button" className="ghost small" onClick={() => setCancelling(true)}>Guest cancelled</button>}
        {stay.source === "manual" && stay.cancelled && stay.checkout >= today && <PutBack stay={stay} />}
        {stay.source === "manual"
          ? <button type="button" className="ghost small" disabled={busy} onClick={() => ask(`Delete ${stay.name}'s booking? This can't be undone.`).then((ok) => ok && run(() => deleteBooking(stay.id)))}>Delete</button>
          : !past && <button type="button" className="ghost small" disabled={busy} onClick={() => ask("Hide these dates? Use this when it's you blocking the calendar, not a guest. You can bring it back later.").then((ok) => ok && run(() => hideBooking(stay.id, true)))}>Not a guest</button>}
      </div>}
      {problem}
    </div>
  );
}

function HiddenRow({ stay }: { stay: Stay }) {
  const { busy, run, problem } = useSave();
  return (
    <div className="card ap-hid">
      <span>{niceDate(stay.checkin)} → {niceDate(stay.checkout)}<br /><span className="muted">From {stay.from}</span></span>
      <button type="button" className="ghost small" disabled={busy} onClick={() => run(() => hideBooking(stay.id, false))}>Bring back</button>
      {problem}
    </div>
  );
}

function AddBooking({ home }: { home: Home }) {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0); // a fresh, empty form after each save
  return (
    <div className="card" style={{ marginTop: 10 }}>
      <details className="add" style={{ marginTop: 0 }} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>+ Add a booking</summary>
        <BookingFields key={round} home={home} done={() => { setOpen(false); setRound(round + 1); }} />
      </details>
    </div>
  );
}

function BookingFields({ home, stay, done, cancel }: { home: Home; stay?: Stay; done: () => void; cancel?: () => void }) {
  const [f, setF] = useState<BookingForm>({
    id: stay?.id, propertyId: home.id, name: stay?.typedName ?? "", checkin: stay?.checkin ?? "", checkout: stay?.checkout ?? "",
    guests: stay?.guests ? String(stay.guests) : "", payout: stay?.payout != null ? String(stay.payout) : "", dog: stay?.dog ?? false, notes: stay?.notes ?? "",
    host: false, cleanerId: "",
  });
  const { busy, run, problem } = useSave();
  const set = (part: Partial<BookingForm>) => setF({ ...f, ...part });
  const { symbol } = useMoney();
  const imported = !!stay && stay.source !== "manual", nights = stay?.source === "booking";
  return (
    <form className="grid2" onSubmit={(e) => { e.preventDefault(); run(() => saveBooking(f), done); }}>
      <label className="f full">Guest name<input type="text" required={!imported} maxLength={120} value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
      {nights && <p className="muted full" style={{ margin: 0 }}>Booking.com only tells us which nights are taken. Put in this guest&apos;s own dates. Any nights left over stay as a separate booking, for the next guest.</p>}
      {imported && !nights
        ? <p className="muted full" style={{ margin: 0 }}>{niceDate(stay.checkin)} → {niceDate(stay.checkout)}. The dates come from {stay.from}.</p>
        : <>
            <label className="f">Check-in<input type="date" required value={f.checkin} onChange={(e) => set({ checkin: e.target.value })} /></label>
            <label className="f">Check-out<input type="date" required min={f.checkin ? addDays(f.checkin, 1) : undefined} value={f.checkout} onChange={(e) => set({ checkout: e.target.value })} /></label>
          </>}
      <label className="f">Guests<input type="number" min="1" max="99" inputMode="numeric" value={f.guests} onChange={(e) => set({ guests: e.target.value })} /></label>
      <label className="f">Payout ({symbol})<input type="number" min="0" step="0.01" inputMode="decimal" value={f.payout} onChange={(e) => set({ payout: e.target.value })} /></label>
      {!stay && (
        <div className="whopick full">
          <span>Who&apos;s cleaning?</span>
          <label><input type="checkbox" checked={f.host} onChange={() => set({ host: !f.host })} /> You</label>
          {home.team.map((c) => <label key={c.id}><input type="checkbox" checked={f.cleanerId === c.id} onChange={() => set({ cleanerId: f.cleanerId === c.id ? "" : c.id })} /> {c.name}</label>)}
        </div>
      )}
      <label className="f">Pets<select value={f.dog ? "dog" : ""} onChange={(e) => set({ dog: e.target.value === "dog" })}><option value="">None</option><option value="dog">Dog</option></select></label>
      <label className="f full">Notes<textarea maxLength={2000} placeholder="e.g. arriving late, early check-in" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      {problem && <div className="full">{problem}</div>}
      <button type="submit" className="full" disabled={busy}>{busy ? "Saving…" : stay ? "Update booking" : "Save booking"}</button>
      {cancel && <button type="button" className="ghost full" onClick={cancel}>Cancel</button>}
    </form>
  );
}
