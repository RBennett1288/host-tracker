"use client";

import Link from "next/link";
import { useState } from "react";
import { useSave } from "@/app/useSave";
import { resetApp } from "./actions";

/** Wipes everything and starts again, after a warning that says what goes. */
export default function Reset({ ws }: { ws: string }) {
  const [asking, setAsking] = useState(false);
  const { busy, run, problem } = useSave();
  return (
    <section>
      <h2>Start again</h2>
      {!asking ? <button type="button" className="soft danger" onClick={() => setAsking(true)}>Reset the app</button> : (
        <div className="talert" role="alertdialog" aria-labelledby="reset-t" aria-describedby="reset-d">
          <strong id="reset-t">Resetting the app will lose all your data</strong>
          <p id="reset-d">This deletes your homes, bookings, cleaners, managers, messages, maintenance, money records and photos for good. It can&apos;t be undone.</p>
          <p>Your cleaners won&apos;t be emailed, so let them know about any cleans coming up. To keep your money records, <Link href="/money">download them from Money</Link> first.</p>
          {problem}
          <div className="rv-b">
            <button type="button" className="go danger" disabled={busy} onClick={() => run(() => resetApp(ws))}>{busy ? "Deleting…" : "Delete everything"}</button>
            <button type="button" className="ghost" autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep my data</button>
          </div>
        </div>
      )}
    </section>
  );
}
