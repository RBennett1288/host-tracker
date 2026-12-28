"use client";

import { markMessage } from "@/app/actions";
import Site from "@/app/Site";
import { useSave } from "@/app/useSave";
import { daysBetween, niceDate, whenText } from "@/lib/dates";
import type { Due, Place } from "@/lib/messages";
import Draft from "./Draft";

/** One message for one guest. */
export default function MessageCard({ item: { stay, template, due, about, moved }, place, host, today }: { item: Due; place: Place; host: string; today: string }) {
  const { busy, run, problem } = useSave();
  const mark = (skipped: boolean) => run(() => markMessage(stay.id, template.id, about, skipped));
  const away = daysBetween(today, due);
  return (
    <details className="card rv">
      <summary>
        <span><b>{template.title} for {stay.name}</b><small>{place.name}, {niceDate(stay.checkin)} to {niceDate(stay.checkout)} <Site stay={stay} /></small></span>
        <span className="pill">{away > 0 ? whenText(away) : "Check it"}</span>
        {moved && <span className="heads">Their dates changed since you last dealt with this.</span>}
      </summary>
      <div className="msg-d">
        <Draft body={template.body} stay={stay} place={place} host={host} />
        <div className="rv-b">
          <button type="button" className="soft" disabled={busy} onClick={() => mark(false)}>{busy ? "Saving…" : "I've sent it"}</button>
          <button type="button" className="ghost" disabled={busy} onClick={() => mark(true)}>Skip</button>
        </div>
        {problem}
      </div>
    </details>
  );
}
