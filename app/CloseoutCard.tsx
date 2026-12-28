"use client";

import Link from "next/link";
import { niceDate } from "@/lib/dates";
import { CONDITIONS, TICKS } from "@/lib/review";
import type { Report } from "@/lib/stays";
import { ackCloseout } from "./actions";
import { useSave } from "./useSave";

export default function CloseoutCard({ report: r, place }: { report: Report; place?: string }) {
  const { busy, run, problem } = useSave();
  return (
    <div className={`rep${r.damage ? " dmg" : ""}`}>
      <div className="rep-h"><b>{place && `${place} · `}{niceDate(r.clean_date)}</b><span>{r.cleaner_name}</span></div>
      {(r.guest_condition || r.guest_ticks.length > 0 || r.guest_note) && (
        <div className="ap-wrap"><b>Guests left it:</b> {[CONDITIONS.find((c) => c.key === r.guest_condition)?.label, ...TICKS.filter((t) => r.guest_ticks.includes(t.key)).map((t) => t.label)].filter(Boolean).join(", ")}{r.guest_note && <><br />{r.guest_note}</>}</div>
      )}
      {r.restock.length ? <div><b>Restock:</b> {r.restock.join(", ")}</div> : !r.not_asked?.includes("restock") && <div className="muted">Nothing to restock</div>}
      {r.damage ? <div className="bad ap-wrap"><b>Damage:</b> {r.damage_text || "Reported, no details"}</div> : !r.not_asked?.includes("damage") && <div className="muted">No damage</div>}
      {r.answers?.map((x, i) => <div key={i} className="ap-wrap"><b>{x.q}</b> {x.a}</div>)}
      {r.notes && <div className="ap-wrap">{r.notes}</div>}
      {r.photos.length > 0 && (
        <div className="co-thumbs">
          {r.photos.map((p, i) => {
            const url = `/photo?b=clean&p=${encodeURIComponent(p)}`;
            const room = r.photo_rooms?.[i];
            return <a key={p} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`${room || "Clean"} photo ${i + 1}, open full size`} loading="lazy" />{room && <small>{room}</small>}</a>;
          })}
        </div>
      )}
      {r.damage && <p style={{ margin: "8px 0" }}><Link className="ap-link" href={`/maintenance?report=${r.clean_id}`}>Log a repair for this</Link></p>}
      {!r.acked_at && <button type="button" className="ghost small" disabled={busy} onClick={() => run(() => ackCloseout(r.clean_id))}>{busy ? "Saving…" : "Got it"}</button>}
      {problem}
    </div>
  );
}
