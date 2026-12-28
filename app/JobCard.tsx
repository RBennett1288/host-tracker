"use client";

import { useOptimistic } from "react";
import type { Person } from "@/lib/board";
import { fromMinutes, niceDate } from "@/lib/dates";
import { cleanWindow, plural, whoText, type Stay, type Times } from "@/lib/stays";
import { setCleaner } from "./actions";
import { useMoney } from "./Region";
import { useSave } from "./useSave";

/** The people who could do this clean: the property's cleaners, plus whoever already has it. */
const options = (s: Stay, team: Person[], cleaners: Person[]) => {
  const has = cleaners.find((c) => c.id === s.cleanerId);
  return has && !team.some((c) => c.id === has.id) ? [...team, has] : team;
};

/** Shows the tap straight away; if saving fails it flips back and says so. */
function usePick(stay: Stay) {
  const save = useSave();
  const [who, setWho] = useOptimistic({ host: stay.hostCleans, cleaner: stay.cleanerId });
  const pick = (next: { host: boolean; cleaner: string | null }) =>
    save.run(() => { setWho(next); return setCleaner(stay.id, next.host, next.cleaner); });
  return { ...save, who, pick };
}

export function JobCard({ home, stay, next, cleaners, selfClean, rate }: {
  home: { name: string; times: Times; cleanFee: number | null; team: Person[] };
  stay: Stay; next?: Stay; cleaners: Person[]; selfClean: boolean; rate: number | null;
}) {
  const { wholeDollars } = useMoney();
  const { who, pick, problem } = usePick(stay);
  const w = cleanWindow(home.times, stay, next);
  const [day, ...date] = niceDate(stay.checkout).split(" ");
  const name = whoText({ ...stay, hostCleans: who.host, cleanerId: who.cleaner }, cleaners);
  // free: true = said yes, false = said no, undefined = no answer yet, null = not asked (the host)
  const chip = (key: string, label: string, on: boolean, free: boolean | null | undefined, tap: () => void) => (
    <button type="button" key={key} className={`jc ${on ? "asg" : free ? "yes" : free === false ? "no" : "q"}`} disabled={!on && free === false} aria-pressed={on}
      aria-label={`${label}${on ? ", has this job" : free ? ", is available" : free === false ? ", can't do it" : free === undefined ? ", hasn't answered" : ""}`}
      onClick={tap}>{on ? "✓ " : free ? "● " : free === false ? "✕ " : free === undefined ? "? " : ""}{label}</button>
  );
  const money = [home.cleanFee != null && `Cleaning fee ${wholeDollars(home.cleanFee)}`, rate != null && who.cleaner && `cleaner about ${wholeDollars(home.times.cleanHours * rate)}`].filter(Boolean).join(" · ");
  return (
    <div className={`job${name || stay.cleaned ? "" : " open"}`}>
      <div className="job-top">
        <div className="dt"><small>{day}</small>{date.join(" ")}</div>
        <div style={{ flex: 1 }}>
          <b>{home.name}</b><br />
          <span className="muted" style={{ fontSize: 13 }}>
            {fromMinutes(w.out)} – {fromMinutes(w.end)}{w.same && " (same-day)"} · {home.times.cleanHours}h clean{stay.guests ? ` · ${plural(stay.guests, "guest")}` : ""}{stay.dog && " · 🐕"}
          </span>
          {w.tight && <><br /><span className="jwarn">Only {w.gap}h between guests</span></>}
          {money && <><br /><span className="jcost">{money}</span></>}
        </div>
        <span className={`who${name ? "" : " bad"}`}>{name || "Unassigned"}</span>
      </div>
      {stay.closedBy ? <div className="jdone">Closed out by {stay.closedBy}{stay.damage && <> · <b className="bad">damage reported</b></>}</div> : stay.cleaned ? <div className="jdone">Clean finished</div> : (
        <div className="jchips">
          {(selfClean || who.host) && chip("me", stay.hostLabel, who.host, null, () => pick({ ...who, host: !who.host }))}
          {options(stay, home.team, cleaners).map((c) => chip(c.id, c.name, who.cleaner === c.id, stay.free[c.id], () => pick({ ...who, cleaner: who.cleaner === c.id ? null : c.id })))}
          {!selfClean && !home.team.length && <span className="muted">Add a cleaner in Settings to give out this job.</span>}
        </div>
      )}
      <MailNote stay={stay} who={who.cleaner} cleaners={cleaners} />
      {problem}
    </div>
  );
}

/** Whether the cleaner has confirmed, and had their email and calendar invite. */
function MailNote({ stay, who, cleaners }: { stay: Stay; who: string | null; cleaners: Person[] }) {
  const name = cleaners.find((c) => c.id === who)?.name;
  if (!(stay.mail || stay.confirmed) || !name || who !== stay.cleanerId) return null;
  return (
    <>
    {stay.cleaned ? null : stay.confirmed === "yes" ? <p className="mailed yes">✓ {name} has confirmed</p> : stay.confirmed === "waiting" && <p className="mailed wait">Waiting for {name} to confirm</p>}
    {stay.mail && <p className={`mailed${stay.mail === "failed" ? " bad" : ""}`}>
      {stay.mail === "sent" ? `✓ Emailed ${name} a calendar invite` : stay.mail === "soon" ? `${name} will get an email with a calendar invite shortly`
        : stay.mail === "waiting" ? `${name} hasn't accepted your invite yet, so hasn't been emailed` : `The email to ${name} didn't go through. We'll try again within the hour.`}
    </p>}
    </>
  );
}

/** The "Who's cleaning?" boxes. */
export function WhoPick({ stay, team, cleaners }: { stay: Stay; team: Person[]; cleaners: Person[] }) {
  const { who, pick, problem } = usePick(stay);
  return (
    <>
      <div className="whopick">
        <span>Who&apos;s cleaning?</span>
        <label><input type="checkbox" checked={who.host} onChange={() => pick({ ...who, host: !who.host })} /> {stay.hostLabel}</label>
        {options(stay, team, cleaners).map((c) => (
          <label key={c.id}><input type="checkbox" checked={who.cleaner === c.id} onChange={() => pick({ ...who, cleaner: who.cleaner === c.id ? null : c.id })} /> {c.name}{who.cleaner !== c.id && c.id in stay.free && (stay.free[c.id] ? " (free)" : " (can't)")}</label>
        ))}
      </div>
      <MailNote stay={stay} who={who.cleaner} cleaners={cleaners} />
      {problem}
    </>
  );
}
