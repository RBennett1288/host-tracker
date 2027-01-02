"use client";

import Link from "next/link";
import { useState } from "react";
import { saveDoor, type DoorForm } from "@/app/actions";
import { useSave } from "@/app/useSave";
import type { Home } from "@/lib/board";
import { niceDate } from "@/lib/dates";
import { REMIND } from "@/lib/door";

export default function DoorCard({ home }: { home: Home }) {
  const d = home.door;
  const start: DoorForm = { everyStay: d?.everyStay ?? false, code: d?.code ?? "", remindMonths: d?.remindMonths ?? 12, digits: d?.digits ?? 4, cleanerChanges: d?.cleanerChanges ?? false };
  const [f, setF] = useState(start);
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useSave();
  const set = (part: Partial<DoorForm>) => { setSaved(false); setF({ ...f, ...part }); };
  return (
    <form className="card dr" onSubmit={(e) => { e.preventDefault(); run(() => saveDoor(home.id, f), () => setSaved(true)); }}>
      <strong>Door code for guests</strong>
      <label className="dr-o"><input type="radio" name="door" checked={!f.everyStay} onChange={() => set({ everyStay: false })} /><span>One code for everyone<small>You change it when you like</small></span></label>
      <label className="dr-o"><input type="radio" name="door" checked={f.everyStay} onChange={() => set({ everyStay: true })} /><span>A new code for every stay<small>We make one up for each booking</small></span></label>
      {!f.everyStay ? (
        <div className="grid2">
          <label className="f">The code<input type="text" inputMode="numeric" autoComplete="off" maxLength={20} value={f.code} onChange={(e) => set({ code: e.target.value })} /></label>
          <label className="f">Remind me to change it<select value={f.remindMonths} onChange={(e) => set({ remindMonths: Number(e.target.value) })}>{REMIND.map(([n, label]) => <option key={n} value={n}>{label}</option>)}</select></label>
          {d?.code && !d.everyStay && <p className="muted full">{f.code.trim() !== d.code ? "Remember to change the lock too, and tell any guests who already have the old code." : `Last changed ${niceDate(d.changedOn)}.`}</p>}
        </div>
      ) : (
        <>
          <label className="f">How many numbers does your lock take?<select value={f.digits} onChange={(e) => set({ digits: Number(e.target.value) })}>{[4, 5, 6].map((n) => <option key={n} value={n}>{n} numbers</option>)}</select></label>
          <label className="dr-o"><input type="checkbox" checked={f.cleanerChanges} onChange={(e) => set({ cleanerChanges: e.target.checked })} /><span>Ask the cleaner to change it<small>They see the next guest&apos;s code on the day of the clean</small></span></label>
          <p className="muted">Each code is on its booking in <Link className="ap-link" href={`/bookings?home=${home.id}`}>Bookings</Link>, ready to copy. The app can&apos;t change the lock itself, so Today reminds you to set it before each guest.</p>
        </>
      )}
      <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      {saved && <p className="ok" role="status">Saved.</p>}
      {problem}
    </form>
  );
}
