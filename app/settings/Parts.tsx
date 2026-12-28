"use client";

import { ask } from "@/app/ask";
import { useState } from "react";
import { useSave } from "@/app/useSave";
import { CleaningFields, LaundryFields, MortgageFields } from "@/app/setup/Fields";
import type { Change, CleanerDraft, SetupDraft } from "@/lib/setup";
import { changeSetup } from "./actions";

type HostPart = "cleaning" | "laundry";
const FIELDS = { cleaning: CleaningFields, laundry: LaundryFields };

/** One page of house rules: cleaner pay and warnings, or laundry. */
export function HostRules({ part, initial, ws, symbol }: { part: HostPart; initial: Pick<SetupDraft, "selfClean" | "rate" | "deadline" | "laundry">; ws: string; symbol: string }) {
  const [d, setD] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useSave();
  const Fields = FIELDS[part];
  const change: Change = part === "cleaning" ? { part, selfClean: d.selfClean, rate: d.rate, deadline: d.deadline } : { part, laundry: d.laundry };
  return (
    <form className="set-f" onSubmit={(e) => { e.preventDefault(); run(() => changeSetup(change, ws), () => setSaved(true)); }}>
      <div className="su-card"><Fields d={d} set={(x) => { setSaved(false); setD((o) => ({ ...o, ...x })); }} symbol={symbol} /></div>
      {problem}
      <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      {saved && <p role="status" className="ok">Saved.</p>}
    </form>
  );
}

type Bill = { id: string; name: string; mortgage: string; mortgageDay: string };
/** Each home's mortgage or rent, on one page with one Save. */
export function Mortgages({ initial, ws, symbol }: { initial: Bill[]; ws: string; symbol: string }) {
  const [list, setList] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useSave();
  return (
    <form className="set-f" onSubmit={(e) => { e.preventDefault(); run(() => changeSetup({ part: "mortgage", homes: list }, ws), () => setSaved(true)); }}>
      {list.map((h) => <div className="su-card" key={h.id}><h3>{h.name}</h3><MortgageFields p={h} symbol={symbol} set={(x) => { setSaved(false); setList((o) => o.map((y) => (y.id === h.id ? { ...y, ...x } : y))); }} /></div>)}
      <p className="muted">Leave a home blank if you own it outright. Months you&apos;ve already paid in full stay paid.</p>
      {problem}
      <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      {saved && <p role="status" className="ok">Saved.</p>}
    </form>
  );
}

type Homes = { id: string; name: string }[];

export function CleanerRow({ cleaner, joined, homes, ws }: { cleaner: CleanerDraft; joined: boolean; homes: Homes; ws: string }) {
  const [open, setOpen] = useState(false);
  const [c, setC] = useState(cleaner);
  const { busy, run, problem } = useSave();
  const mine = c.props ?? homes.map((h) => h.id);
  const cleans = homes.filter((h) => (cleaner.props ?? homes.map((x) => x.id)).includes(h.id)).map((h) => h.name).join(", ");
  if (!open) {
    return (
      <div className="row ap-row">
        <span><strong>{cleaner.name}</strong><br /><span className="muted">{cleans || "No homes ticked yet"}. {joined ? "Signed in" : "Not signed in yet"}</span></span>
        <button type="button" className="soft small" aria-label={`Edit ${cleaner.name}`} onClick={() => { setC(cleaner); setOpen(true); }}>Edit</button>
      </div>
    );
  }
  return (
    <form className="row set-c" onSubmit={(e) => { e.preventDefault(); run(() => changeSetup({ part: "cleaner", cleaner: c }, ws), () => setOpen(false)); }}>
      <div className="su-g2">
        <label className="su-f">Name<input required maxLength={80} autoComplete="off" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></label>
        <label className="su-f">Email<input required type="email" maxLength={254} autoCapitalize="none" autoComplete="off" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} /></label>
      </div>
      <fieldset className="add-h">
        <legend>Homes they clean</legend>
        {homes.map((h) => <label key={h.id} className="rv-m"><input type="checkbox" checked={mine.includes(h.id)} onChange={() => setC({ ...c, props: mine.includes(h.id) ? mine.filter((x) => x !== h.id) : [...mine, h.id] })} /> {h.name}</label>)}
      </fieldset>
      {problem}
      <div className="rv-b">
        <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        <button type="button" className="su-x" disabled={busy} onClick={() => ask(`Remove ${cleaner.name}? They won't be able to see any jobs, and their coming cleans will need someone else.`).then((ok) => ok && run(() => changeSetup({ part: "dropCleaner", id: cleaner.id }, ws)))}>Remove</button>
      </div>
    </form>
  );
}
