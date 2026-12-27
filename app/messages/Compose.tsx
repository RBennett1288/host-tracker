"use client";

import { useState } from "react";
import { niceDate } from "@/lib/dates";
import type { Place, Template } from "@/lib/messages";
import type { Stay } from "@/lib/stays";
import Draft from "./Draft";

/** Any template, for any guest, any time: the quick replies. */
export default function Compose({ stays, templates, places, host }: { stays: Stay[]; templates: Template[]; places: Place[]; host: string }) {
  const [who, setWho] = useState(""), [which, setWhich] = useState("");
  const stay = stays.find((s) => s.id === who), template = templates.find((t) => t.id === which);
  const place = places.find((p) => p.id === stay?.propertyId);
  if (!stays.length || !templates.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>{stays.length ? "Add a template first." : "When you have a guest booked, you can write to them here."}</p></div>;
  return (
    <div className="card">
      <label className="su-f">Guest
        <select value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Pick a guest</option>
          {stays.map((s) => <option key={s.id} value={s.id}>{s.name}, {places.length > 1 ? `${places.find((p) => p.id === s.propertyId)?.name}, ` : ""}{niceDate(s.checkin)}</option>)}
        </select>
      </label>
      <label className="su-f">Message
        <select value={which} onChange={(e) => setWhich(e.target.value)}>
          <option value="">Pick a message</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      </label>
      {stay && template && place && <Draft key={stay.id + template.id} body={template.body} stay={stay} place={place} host={host} />}
    </div>
  );
}
