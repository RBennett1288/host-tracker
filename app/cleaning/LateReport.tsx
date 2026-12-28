"use client";

import { skipReport } from "../actions";
import { useSave } from "../useSave";
import { niceDate } from "@/lib/dates";

/** A day has gone by since the clean and nothing has come in. */
export default function LateReport({ id, date, place, who }: { id: string; date: string; place: string; who: string }) {
  const { busy, run, problem } = useSave();
  return (
    <div className="rep dmg">
      <div className="rep-h"><b>{place} · {niceDate(date)}</b><span>{who}</span></div>
      <div className="bad"><b>No report yet.</b></div>
      <div className="muted">It&apos;s been more than 24 hours. {who} gets a reminder too.</div>
      <button type="button" className="ghost small" disabled={busy} onClick={() => run(() => skipReport(id))}>{busy ? "Saving…" : "I don't need it"}</button>
      {problem}
    </div>
  );
}
