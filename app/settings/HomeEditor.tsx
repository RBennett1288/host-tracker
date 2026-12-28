"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSave } from "@/app/useSave";
import { HomeBins, HomeCalendars, HomeDetails, HomeLinks } from "@/app/setup/Fields";
import { blankDraft, stepProblem, type PropertyDraft } from "@/lib/setup";
import { changeSetup } from "./actions";

const TABS = [["details", "Details"], ["sites", "Booking sites"], ["bins", "Bins"], ["cleaners", "Cleaners"]] as const;
export type HomeTab = (typeof TABS)[number][0];

type Props = { initial: PropertyDraft; isNew: boolean; only: boolean; cleaners: { id: string; name: string; on: boolean }[]; ws: string; symbol: string; today: string; start: HomeTab };

/** Everything about one home, in four short tabs with one Save for all of them. */
export default function HomeEditor({ initial, isNew, only, cleaners, ws, symbol, today, start }: Props) {
  const [p, setP] = useState(initial);
  const [team, setTeam] = useState(cleaners.filter((c) => c.on).map((c) => c.id));
  const [tab, setTab] = useState<HomeTab>(start);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [wrong, setWrong] = useState("");
  const { busy, run, problem } = useSave();
  const router = useRouter();
  const set = (x: Partial<PropertyDraft>) => { setSaved(false); setWrong(""); setP((o) => ({ ...o, ...x })); };

  function save() {
    // Open the tab with the problem in it.
    const d = { ...blankDraft(p.id, p.id), props: [p] };
    for (const [step, where] of [[0, "details"], [1, "bins"], [4, "sites"]] as const) {
      const found = stepProblem(d, step);
      if (!found) continue;
      setTab(found.includes("listing links") ? "sites" : where);
      return setWrong(p.name.trim() ? found : "Give this home a name first.");
    }
    setWrong("");
    run(() => changeSetup({ part: "home", home: p, team, isNew }, ws), () => { if (isNew) router.push("/settings"); else setSaved(true); });
  }
  const remove = () => confirm(`Remove ${initial.name} and everything saved for it, including its bookings and money? This can't be undone.`)
    && run(() => changeSetup({ part: "dropHome", id: p.id }, ws), () => router.push("/settings"));

  return (
    <form className="set-f" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
      <nav className="parts" aria-label="Parts of this home">
        {TABS.map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} className={tab === key ? "on" : ""} onClick={() => setTab(key)}>{label}</button>)}
      </nav>
      {/* Hidden rather than taken away, so a photo that's still uploading isn't lost. */}
      <div className="su-card" hidden={tab !== "details"}>
        <HomeDetails p={p} set={set} symbol={symbol} onPhoto={(b, e) => { setUploading(b); setWrong(e); }} />
      </div>
      {tab === "sites" && <>
        <div className="su-card">
          <h3>Bring bookings in</h3>
          <p className="muted su-p">Paste the calendar (iCal) link from each site. Look for &ldquo;Export calendar&rdquo; in your listing&apos;s calendar settings.</p>
          <HomeCalendars p={p} set={set} />
        </div>
        <div className="su-card">
          <h3>Your listings</h3>
          <p className="muted su-p">The pages guests book from, so you can open and share them.</p>
          <HomeLinks p={p} set={set} />
        </div>
      </>}
      {tab === "bins" && <div className="su-card"><HomeBins p={p} set={set} today={today} /></div>}
      {tab === "cleaners" && <div className="su-card">
        <h3>Who cleans here?</h3>
        {cleaners.map((c) => <label key={c.id} className="rv-m"><input type="checkbox" checked={team.includes(c.id)} onChange={() => { setSaved(false); setTeam(team.includes(c.id) ? team.filter((x) => x !== c.id) : [...team, c.id]); }} /> {c.name}</label>)}
        {!cleaners.length && <p className="muted su-p">No cleaners yet. Add one in Settings, under Cleaners.</p>}
      </div>}
      {wrong && <p className="ap-err" role="alert">{wrong}</p>}
      {problem}
      <button type="submit" className="go" disabled={busy || uploading}>{busy ? "Saving…" : uploading ? "Adding photo…" : isNew ? "Add this home" : "Save"}</button>
      {saved && <p role="status" className="ok">Saved.</p>}
      {!isNew && !only && tab === "details" && <p><button type="button" className="su-x" disabled={busy} onClick={remove}>Remove this home</button></p>}
    </form>
  );
}
