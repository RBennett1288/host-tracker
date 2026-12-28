"use client";

import { useState } from "react";
import { useSave } from "@/app/useSave";
import { plural } from "@/lib/stays";
import { hideHome } from "./actions";

type Showing = { id: string; name: string; coming: number };

/** Takes homes off the everyday pages, or brings them back. Nothing is deleted either way. */
export default function HideHomes({ showing, hidden, ws }: { showing: Showing[]; hidden: { id: string; name: string }[]; ws: string }) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState("");
  const { busy, run, problem } = useSave();
  const home = showing.find((h) => h.id === pick);
  const close = () => { setOpen(false); setPick(""); };
  return (
    <>
      {hidden.length > 0 && <>
        <h3 className="set-h">Hidden homes</h3>
        <div className="card rows">{hidden.map((h) => <div key={h.id} className="row"><strong>{h.name}</strong><button type="button" className="soft small" disabled={busy} aria-label={`Show ${h.name} again`} onClick={() => run(() => hideHome(h.id, false, ws))}>Show again</button></div>)}</div>
      </>}
      {!open ? <button type="button" className="soft hide-b" onClick={() => setOpen(true)}>Hide a home</button> : (
        <form className="card hide-f" onSubmit={(e) => { e.preventDefault(); run(() => hideHome(pick, true, ws), close); }}>
          <h3>Hide a home</h3>
          {showing.length < 2 ? <p>You need at least one home showing, so add another before you hide this one.</p> : <>
            <label className="su-f">Which one?<select required value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="" disabled>Pick a home</option>
              {showing.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select></label>
            {!!home?.coming && <p><b>{home.name} still has {plural(home.coming, "stay")} coming up.</b></p>}
            <p>Nothing is deleted. It comes off your everyday pages and your cleaners&apos; list, and anyone booked to clean there is emailed that it&apos;s off. Your booking sites stay open until you close them there.</p>
          </>}
          <div className="rv-b">
            {showing.length > 1 && <button type="submit" className="go" disabled={busy || !home}>{busy ? "Hiding…" : "Hide it"}</button>}
            <button type="button" className="ghost" disabled={busy} onClick={close}>{showing.length > 1 ? "Cancel" : "Close"}</button>
          </div>
        </form>
      )}
      {problem}
    </>
  );
}
