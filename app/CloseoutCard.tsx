"use client";

import { niceDate } from "@/lib/dates";
import type { Report } from "@/lib/stays";
import { ackCloseout } from "./actions";
import { useSave } from "./useSave";

export default function CloseoutCard({ report: r, place }: { report: Report; place?: string }) {
  const { busy, run, problem } = useSave();
  return (
    <div className={`rep${r.damage ? " dmg" : ""}`}>
      <div className="rep-h"><b>{place && `${place} · `}{niceDate(r.clean_date)}</b><span>{r.cleaner_name}</span></div>
      {r.restock.length ? <div>🛒 <b>Restock:</b> {r.restock.join(", ")}</div> : <div className="muted">🛒 Nothing to restock</div>}
      {r.damage ? <div className="bad ap-wrap">⚠️ <b>Damage:</b> {r.damage_text || "Reported, no details"}</div> : <div className="muted">No damage</div>}
      {r.notes && <div className="ap-wrap">📝 {r.notes}</div>}
      {r.photos.length > 0 && (
        <div className="co-thumbs">
          {r.photos.map((p, i) => {
            const url = `/photo?b=clean&p=${encodeURIComponent(p)}`;
            return <a key={p} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Clean photo ${i + 1}, open full size`} loading="lazy" /></a>;
          })}
        </div>
      )}
      {!r.acked_at && <button type="button" className="ghost small" disabled={busy} onClick={() => run(() => ackCloseout(r.clean_id))}>{busy ? "Saving…" : "✓ Got it"}</button>}
      {problem}
    </div>
  );
}
