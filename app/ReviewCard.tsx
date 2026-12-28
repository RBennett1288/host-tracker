"use client";

import { ask } from "@/app/ask";
import { useState } from "react";
import { niceDate } from "@/lib/dates";
import { badThings, COMMS, draftReview, isTrouble, type Comms } from "@/lib/review";
import { plural, type Stay } from "@/lib/stays";
import { saveReview } from "./actions";
import GuestCheck, { type Found } from "./GuestCheck";
import Site from "./Site";
import { useSave } from "./useSave";

/** One guest review, drafted from the cleaner's ticks. The host always has the last word. */
export default function ReviewCard({ stay, home, daysLeft }: { stay: Stay; home: string; daysLeft: number | null }) {
  const saved = stay.review;
  const [found, setFound] = useState<Found>(saved?.condition ? saved : { condition: stay.found?.condition ?? "", ticks: stay.found?.ticks ?? [] });
  const [comms, setComms] = useState<Comms>(saved?.comms ?? "");
  const [mention, setMention] = useState(false);
  const [version, setVersion] = useState(() => [...stay.id].reduce((n, c) => n + c.charCodeAt(0), 0));
  const [typed, setTyped] = useState<string | null>(saved?.body || null);
  const [copied, setCopied] = useState(false);
  const { busy, run, problem } = useSave();

  const trouble = isTrouble(found.condition, found.ticks, stay.damage);
  const draft = draftReview({ name: stay.typedName, guests: stay.guests, ...found, comms, damage: stay.damage, mention, version });
  const body = typed ?? draft;
  const change = (f: () => void) => { f(); setTyped(null); setCopied(false); };
  const save = (done: boolean) => run(() => saveReview(stay.id, { ...found, comms, body, done }));
  const seen = [found.condition === "messy" ? "left messy" : found.condition === "very_messy" ? "left very messy" : "", ...badThings(found.ticks), stay.damage ? "damage reported" : ""].filter(Boolean).join(", ");
  const first = stay.typedName.trim().split(/\s+/)[0];

  return (
    <details className="card rv">
      <summary>
        <span><b>Review for {first || stay.name}</b><small>{home}, left {niceDate(stay.checkout)}{daysLeft !== null && `. ${plural(daysLeft, "day")} left to post`} <Site stay={stay} /></small></span>
        <span className="pill">{body ? "Check it" : "Start"}</span>
        {trouble && <span className="heads">Read this first: {seen}</span>}
        {!trouble && body && <q>{body}</q>}
      </summary>

      <p className="rv-l">How did they leave it?{stay.found?.condition && <small>{stay.closedBy} ticked this after the clean</small>}</p>
      <GuestCheck name="How did they leave it?" value={found} onChange={(v) => change(() => setFound(v))} />
      {stay.found?.note && <p className="rv-n">{stay.closedBy} added: {stay.found.note}</p>}

      <p className="rv-l">How was their communication?</p>
      <div className="seg three" role="group" aria-label="How was their communication?">
        {COMMS.map((c) => <button type="button" key={c.key} className={comms === c.key ? "on" : ""} aria-pressed={comms === c.key} onClick={() => change(() => setComms(comms === c.key ? "" : c.key))}>{c.label}</button>)}
      </div>

      {(trouble || comms === "hard") && found.condition && (
        <label className="rv-m"><input type="checkbox" checked={mention} onChange={(e) => change(() => setMention(e.target.checked))} /> Mention the problems in the review. It&apos;s public, so leave this off if you&apos;d rather not.</label>
      )}

      {body || typed !== null ? (
        <>
          <p className="rv-l">Your review</p>
          <textarea rows={5} maxLength={1000} aria-label="Your review" value={body} onChange={(e) => { setTyped(e.target.value); setCopied(false); }} />
          <div className="rv-b">
            <button type="button" className="go" onClick={async () => {
              try { await navigator.clipboard.writeText(body); setCopied(true); } catch { prompt("Copy your review", body); }
            }}>{copied ? "Copied" : "Copy review"}</button>
            <button type="button" className="soft" onClick={() => change(() => setVersion(version + 1))}>Different words</button>
          </div>
          <p className="muted">{stay.from ? `Paste it into ${stay.from}, then tap Posted.` : "Paste it into your booking site, then tap Posted."}</p>
        </>
      ) : <p className="muted">Pick how they left it and your review writes itself.</p>}
      <div className="rv-b">
        {body && <button type="button" className="soft" disabled={busy} onClick={() => save(true)}>{busy ? "Saving…" : "Posted"}</button>}
        {body && <button type="button" className="ghost" disabled={busy} onClick={() => save(false)}>Save for later</button>}
        <button type="button" className="ghost" disabled={busy} onClick={() => ask("Skip this review? It will leave your list.").then((ok) => ok && save(true))}>Skip</button>
      </div>
      {problem}
    </details>
  );
}
