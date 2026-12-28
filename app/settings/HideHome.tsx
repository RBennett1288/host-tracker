"use client";

import { useState } from "react";
import { useSave } from "@/app/useSave";
import { plural } from "@/lib/stays";
import { hideHome } from "./actions";

/** Takes a home off the everyday pages, or brings it back. Nothing is deleted either way. */
export default function HideHome({ id, name, hidden, last, coming, ws }: { id: string; name: string; hidden: boolean; last: boolean; coming: number; ws: string }) {
  const [asking, setAsking] = useState(false);
  const { busy, run, problem } = useSave();
  const go = (hide: boolean) => run(() => hideHome(id, hide, ws), () => setAsking(false));
  if (hidden) return (
    <div className="card hide-h">
      <h3>This home is hidden</h3>
      <p>Everything is still saved. Bring it back and it returns to every page, with its bookings up to date.</p>
      {problem}
      <button type="button" className="go" disabled={busy} onClick={() => go(false)}>{busy ? "Bringing it back…" : "Show this home"}</button>
    </div>
  );
  return (
    <section className="hide-h">
      <h2>Not using this home?</h2>
      {last ? <p className="muted">You can hide a home once you have more than one.</p> : !asking ? <button type="button" className="soft" onClick={() => setAsking(true)}>Hide this home</button> : (
        <div className="card" role="alertdialog" aria-labelledby="hide-t">
          <h3 id="hide-t">Hide {name}?</h3>
          {coming > 0 && <p><b>It still has {plural(coming, "stay")} coming up.</b> You won&apos;t see {coming === 1 ? "it" : "them"} on Today, Bookings, Cleaning or Messages.</p>}
          <p>Nothing is deleted, and its past money still counts in Money. You can bring it back from Settings at any time.</p>
          <p>Cleaners stop seeing it too. Anyone booked for a clean there is emailed that it&apos;s off.</p>
          <p>Its calendar links keep working, so close the listing on your booking sites if you don&apos;t want new guests.</p>
          {problem}
          <div className="rv-b">
            <button type="button" className="go" disabled={busy} onClick={() => go(true)}>{busy ? "Hiding…" : "Hide it"}</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
