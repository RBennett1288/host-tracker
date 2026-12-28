"use client";

import { useState } from "react";
import BinIcon from "../BinIcon";
import { BIN_KINDS, BINS, DAYS, nextBinNight, type BinKind } from "@/lib/bins";
import { addDays, formatTime, niceDate, weekday } from "@/lib/dates";
import { looksLikeCalendar, PLATFORMS, type Platform, type PropertyDraft } from "@/lib/setup";
import { HOURS, usePhoto } from "./Fields";

// First-visit questions, asked with taps where they can be. Settings has the full forms.

type HomeProps = { p: PropertyDraft; set: (x: Partial<PropertyDraft>) => void };

export function Photo({ p, set, onPhoto }: HomeProps & { onPhoto: (busy: boolean, error: string) => void }) {
  const { uploading, url, input } = usePhoto(p, set, onPhoto);
  return (
    <label className={`fs-photo${url ? " has" : ""}`} style={{ backgroundImage: url && `url(${url})` }}>
      <span>
        {!url && <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg>}
        {uploading ? "Adding photo…" : url ? "Change photo" : "Add your best photo"}
      </span>
      {input}
    </label>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const n = Number(value) || 0;
  return (
    <div className="fs-row" role="group" aria-label={label}>
      <span>{label}</span>
      <span className="fs-n">
        <button type="button" aria-label={`Fewer: ${label}`} disabled={!n} onClick={() => onChange(n > 1 ? String(n - 1) : "")}>−</button>
        <output>{n || "–"}</output>
        <button type="button" aria-label={`More: ${label}`} disabled={n >= 99} onClick={() => onChange(String(n + 1))}>+</button>
      </span>
    </div>
  );
}

const TIMES = Array.from({ length: 35 }, (_, i) => formatTime(`${6 + Math.floor(i / 2)}:${i % 2 ? "30" : "00"}`));
const Time = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <label className="su-f">{label}
    <select value={value} onChange={(e) => onChange(e.target.value)}>{TIMES.map((t) => <option key={t}>{t}</option>)}</select>
  </label>
);

export function Basics({ p, set }: HomeProps) {
  return (
    <>
      <Stepper label="Bedrooms" value={p.beds} onChange={(beds) => set({ beds })} />
      <Stepper label="Sleeps" value={p.sleeps} onChange={(sleeps) => set({ sleeps })} />
      <div className="fs-row">
        <span>Pets welcome</span>
        <span className="fs-two" role="group" aria-label="Pets welcome">
          {[true, false].map((v) => <button type="button" key={String(v)} className={p.pets === v ? "on" : ""} aria-pressed={p.pets === v} onClick={() => set({ pets: v })}>{v ? "Yes" : "No"}</button>)}
        </span>
      </div>
      <div className="su-g2 fs-gap">
        <Time label="Check-in from" value={p.checkin} onChange={(checkin) => set({ checkin })} />
        <Time label="Check-out by" value={p.checkout} onChange={(checkout) => set({ checkout })} />
      </div>
      <label className="su-f">A normal clean takes
        <select value={p.cleanHrs} onChange={(e) => set({ cleanHrs: e.target.value })}>{HOURS.map((h) => <option key={h} value={h}>{h} {h === "1" ? "hour" : "hours"}</option>)}</select>
      </label>
      <label className="su-f">How do people get in? <small>Your cleaner only sees this on the day of their clean</small>
        <input value={p.entry} autoComplete="off" placeholder="e.g. Lockbox by the side gate" onChange={(e) => set({ entry: e.target.value })} />
      </label>
    </>
  );
}

const FIND: Record<Platform, string[]> = {
  airbnb: ["Open Airbnb and go to your listing's calendar.", "Open Availability, then find Connect calendars.", "Choose to connect to another website.", "Copy the Airbnb calendar link and paste it here."],
  booking: ["Sign in to the Booking.com extranet.", "Open Rates & Availability, then Sync calendars.", "Tap Add calendar connection.", "Copy the Booking.com link and paste it here."],
  stayz: ["Sign in to Stayz and open your calendar.", "Look for Import & Export, then Export calendar.", "Copy the link and paste it here."],
};

export function Sites({ p, set }: HomeProps) {
  const [open, setOpen] = useState<Platform | null>(null);
  return (
    <div className="fs-sites">
      {PLATFORMS.map(({ key, label }) => {
        const link = p.ical[key].trim(), good = looksLikeCalendar(link), on = open === key;
        const change = (v: string) => set({ ical: { ...p.ical, [key]: v } });
        return (
          <div className="fs-site" key={key}>
            <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : key)}>
              <span className={`site ${key}`}>{label}</span>
              <span className={`fs-add${good ? " ok" : ""}`}>{good ? "✓ Added" : on ? "Close" : link ? "Check link" : "Add"}</span>
            </button>
            {on && (
              <div>
                <ol>{FIND[key].map((t) => <li key={t}>{t}</li>)}</ol>
                <label className="su-f">{label} calendar link
                  <input value={p.ical[key]} inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="off" placeholder="https://" onChange={(e) => change(e.target.value)} />
                </label>
                {link && (good
                  ? <p className="fs-ok" role="status">✓ That looks right. Your bookings will come in when you finish.</p>
                  : <p className="fs-hm" role="status">That doesn&apos;t look like a calendar link. They usually have &ldquo;ical&rdquo; in them, so check it isn&apos;t your listing&apos;s page.</p>)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// How most Australian councils do it. Postcode lists get councils wrong, and weeks differ by street, so the host picks.
const PATTERNS: { label: string; weekly: BinKind[]; alt: BinKind[] }[] = [
  { label: "General waste every week", weekly: ["general"], alt: ["recycle", "green"] },
  { label: "Food and garden every week", weekly: ["green"], alt: ["general", "recycle"] },
];
const same = (a: BinKind[], b: BinKind[]) => [...a].sort().join() === [...b].sort().join();
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function Bins({ p, set, today }: HomeProps & { today: string }) {
  const b = p.bins, any = b.weekly.length + b.alt.length > 0;
  const match = PATTERNS.find((x) => same(x.weekly, b.weekly) && same(x.alt, b.alt));
  const [own, setOwn] = useState(any && !match);
  const setBins = (x: Partial<PropertyDraft["bins"]>) => set({ bins: { ...b, ...x } });
  const often = (k: BinKind) => (b.weekly.includes(k) ? "weekly" : b.alt.includes(k) ? "alt" : "");
  const pick = (k: BinKind, to: "weekly" | "alt" | "") => {
    const without = (l: BinKind[]) => l.filter((x) => x !== k);
    // Which one is next has to be asked again once the fortnightly bins change.
    const alt = to === "alt" ? [...without(b.alt), k] : without(b.alt);
    setBins({ weekly: to === "weekly" ? [...without(b.weekly), k] : without(b.weekly), alt, ...(alt.join() === b.alt.join() ? {} : { altFirst: "", altDate: "" }) });
  };
  const collection = b.day < 0 ? "" : addDays(today, (b.day - weekday(today) + 7) % 7 || 7);
  const choices = b.alt.length === 2
    ? b.alt.map((k) => ({ label: BINS[k].label, first: k, date: collection }))
    : [{ label: "Yes", first: b.alt[0], date: collection }, { label: "No, the week after", first: b.alt[0], date: collection && addDays(collection, 7) }];
  const night = any && b.day >= 0 && (!b.alt.length || b.altDate) ? nextBinNight(b, today) : null;
  return (
    <>
      <p className="fs-q">Which one is like yours?</p>
      <div className="fs-who fs-pat" role="group" aria-label="Which one is like yours?">
        {PATTERNS.map((x) => { const on = !own && x === match; return (
          <button type="button" key={x.label} className={on ? "on" : ""} aria-pressed={on} onClick={() => { setOwn(false); if (x !== match) setBins({ weekly: x.weekly, alt: x.alt, altFirst: "", altDate: "" }); }}>
            <b>{x.label}</b>
            <span><BinIcon kind={x.weekly[0]} /><small>weekly</small><i /><BinIcon kind={x.alt[0]} /><BinIcon kind={x.alt[1]} /><small>take turns</small></span>
          </button>
        ); })}
        <button type="button" className={own ? "on" : ""} aria-pressed={own} onClick={() => setOwn(true)}><b>Something else</b><small>Choose for each bin</small></button>
      </div>
      {own && BIN_KINDS.map((k) => (
        <div className="fs-bin" key={k} role="group" aria-label={BINS[k].label}>
          <span><BinIcon kind={k} /> {BINS[k].label}</span>
          <div className="seg three">
            {([["weekly", "Weekly"], ["alt", "Fortnightly"], ["", "None"]] as const).map(([v, label]) => (
              <button type="button" key={label} className={often(k) === v ? "on" : ""} aria-pressed={often(k) === v} disabled={v === "alt" && b.alt.length === 2 && !b.alt.includes(k)} onClick={() => pick(k, v)}>{label}</button>
            ))}
          </div>
        </div>
      ))}
      {any && (
        <>
          <p className="fs-q">Which day are they collected?</p>
          <div className="fs-days" role="group" aria-label="Collection day">
            {/* A new day moves the next collection, so ask which bin again. */}
            {WEEK.map((i) => <button type="button" key={i} className={b.day === i ? "on" : ""} aria-pressed={b.day === i} aria-label={DAYS[i]} onClick={() => setBins({ day: i, altFirst: "", altDate: "" })}>{DAYS[i].slice(0, 3)}</button>)}
          </div>
        </>
      )}
      {b.alt.length > 0 && collection && (
        <>
          <p className="fs-q">{b.alt.length === 2 ? `Which one goes out for ${niceDate(collection)}?` : `Is ${BINS[b.alt[0]].label.toLowerCase().replace("fogo", "FOGO")} collected on ${niceDate(collection)}?`}</p>
          <div className="seg fs-pair" role="group" aria-label="Next fortnightly bin">
            {choices.map((c) => { const on = b.altFirst === c.first && b.altDate === c.date; return <button type="button" key={c.label} className={on ? "on" : ""} aria-pressed={on} onClick={() => setBins({ altFirst: c.first, altDate: c.date })}>{c.label}</button>; })}
          </div>
        </>
      )}
      {night && <p className="fs-ok" role="status">✓ Next bin night is <b>{night.night === today ? "tonight" : niceDate(night.night)}</b>: {night.bins.map((k) => BINS[k].label.toLowerCase().replace("fogo", "FOGO")).join(" and ")}.</p>}
    </>
  );
}
