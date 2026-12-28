"use client";

import { useState } from "react";
import { addStarters } from "@/app/actions";
import { useSave } from "@/app/useSave";
import { plural } from "@/lib/stays";
import { EVERY, everyText, firstDue, STARTERS } from "@/lib/upkeep";

const ALL = STARTERS.flatMap((g) => g.jobs);

/** A ready-made list with how often and when already filled in. Tick, change if needed, save. */
export default function Starters({ places, home, have, today, ws }: { places: { id: string; name: string }[]; home: string; have: { home: string; title: string }[]; today: string; ws: string }) {
  const [open, setOpen] = useState(false);
  const [where, setWhere] = useState(places.length === 1 ? places[0].id : home); // "" = every home
  const [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(ALL.map(([title, , usual]) => [title, usual])));
  const [every, setEvery] = useState<Record<string, number>>({});
  const [due, setDue] = useState<Record<string, string>>({});
  const [added, setAdded] = useState(0);
  const { busy, run, problem } = useSave();
  if (!open) {
    return (
      <div className="st-top">
        {added > 0 && <p role="status" className="ok">{plural(added, "job")} added. Open any of them to change it.</p>}
        <button type="button" className={have.length ? "soft" : "go"} onClick={() => { setAdded(0); setOpen(true); }}>Pick from the ready-made list</button>
      </div>
    );
  }
  const homes = where ? [where] : places.map((p) => p.id);
  const already = (title: string) => homes.every((h) => have.some((x) => x.home === h && x.title.toLowerCase() === title.toLowerCase()));
  const ticked = ALL.filter(([title]) => on[title] && !already(title));
  // Dates they haven't touched are spread out, one a week, in the order of the list.
  const row = ([title, usual]: (typeof ALL)[number]) => {
    const n = every[title] ?? usual, place = Math.max(0, ticked.findIndex(([t]) => t === title));
    return { title, every: n, due: due[title] ?? firstDue(place, n, today) };
  };
  return (
    <form className="card st" onSubmit={(e) => { e.preventDefault(); run(() => addStarters(homes, ticked.map(row), ws), () => { setAdded(ticked.length); setEvery({}); setDue({}); setOpen(false); }); }}>
      <p>We&apos;ve ticked what most homes need and filled in how often. Untick what you don&apos;t need.</p>
      <p className="muted">First dates are spread out, about one a week. If you did something lately, change its date.</p>
      {places.length > 1 && <label className="su-f">Which home?<select value={where} onChange={(e) => setWhere(e.target.value)}><option value="">Every home</option>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      {STARTERS.map((g) => (
        <fieldset key={g.group}>
          <legend>{g.group}</legend>
          {g.jobs.map((j) => {
            const [title] = j, r = row(j);
            if (already(title)) return <p key={title} className="st-had">✓ {title}<span className="muted"> · on your list</span></p>;
            return (
              <div key={title} className="st-j">
                <label className="rv-m"><input type="checkbox" checked={on[title]} onChange={(e) => setOn({ ...on, [title]: e.target.checked })} /> {title}</label>
                {on[title] && (
                  <div className="st-w">
                    <select aria-label={`How often: ${title}`} value={r.every} onChange={(e) => setEvery({ ...every, [title]: Number(e.target.value) })}>{EVERY.map((n) => <option key={n} value={n}>{everyText(n)}</option>)}</select>
                    <input aria-label={`First due: ${title}`} type="date" required value={r.due} onChange={(e) => setDue({ ...due, [title]: e.target.value })} />
                  </div>
                )}
              </div>
            );
          })}
        </fieldset>
      ))}
      <p className="muted">How often is a guide. Check your state&apos;s rules for smoke alarms, gas and pools.</p>
      {problem}
      <div className="rv-b"><button type="submit" className="go" disabled={busy || !ticked.length}>{busy ? "Saving…" : ticked.length ? `Add ${plural(ticked.length, "job")}` : "Tick a job"}</button><button type="button" className="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
