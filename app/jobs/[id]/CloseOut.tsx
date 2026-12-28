"use client";

import { useState } from "react";
import { useSave } from "@/app/useSave";
import { shrink } from "@/lib/shrink";
import GuestCheck, { type Found } from "@/app/GuestCheck";
import { MAX_EXTRA, missingPhotos, type Room } from "@/lib/rooms";
import { missingAnswers, type Form, type Question } from "@/lib/report";
import { addCleanPhoto, closeJob } from "../actions";

const PER_ROOM = 3;
type Photo = { key: string; room: string | null; url: string; blob: Blob; path?: string };

export default function CloseOut({ id, folder, property, host, stock, rooms, form: on, questions, preview }: {
  rooms: Room[]; id: string; folder: string; property: string; host: string; stock: string[]; form: Form; questions: Question[];
  /** The host is trying it out, so nothing is sent. */ preview?: boolean;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const [found, setFound] = useState<Found>({ condition: "", ticks: [] });
  const [guestNote, setGuestNote] = useState("");
  const [low, setLow] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [damage, setDamage] = useState(false);
  const [damageText, setDamageText] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoNote, setPhotoNote] = useState("");
  const { busy, run, problem } = useSave();

  const asked = rooms.filter((r) => r.ask_photo), of = (room: string | null) => photos.filter((p) => p.room === room);
  async function add(files: File[], room: string | null) {
    const left = (room ? PER_ROOM : MAX_EXTRA) - of(room).length;
    setPhotoNote(files.length > left ? `Up to ${room ? `${PER_ROOM} photos for a room` : `${MAX_EXTRA} photos`}.` : "");
    for (const file of files.slice(0, left)) {
      try {
        const blob = await shrink(file);
        setPhotos((p) => [...p, { key: crypto.randomUUID(), room, url: URL.createObjectURL(blob), blob }]);
      } catch {
        setPhotoNote("One photo couldn't be read. Try another one.");
      }
    }
  }

  const send = () => run(async () => {
    setTried(false);
    if (on.damage && damage && !damageText.trim()) return { error: "Say what's damaged and where." };
    const missing = missingPhotos(rooms, photos);
    if (missing.length) return { error: `Add a photo of: ${missing.map((r) => r.title).join(", ")}.` };
    const unsaid = missingAnswers(questions, answers);
    if (unsaid.length) return { error: `Still to answer: ${unsaid.map((q) => q.label).join(" ")}` };
    if (preview) { setTried(true); return {}; }
    const paths: { path: string; room: string | null }[] = [];
    for (const p of photos) {
      // Photos that made it up stay up, so a second try only sends the rest.
      if (!p.path) {
        const form = new FormData();
        form.set("photo", p.blob, "photo.jpg");
        form.set("folder", folder);
        const r = await addCleanPhoto(form);
        if ("error" in r) return r;
        p.path = r.path;
      }
      paths.push({ path: p.path, room: p.room });
    }
    return closeJob(id, { restock: [...low, ...other.split(",")], damage, damageText, notes, photos: paths, ...found, guestNote, answers });
  });

  const drop = (p: Photo) => { URL.revokeObjectURL(p.url); setPhotos((all) => all.filter((x) => x !== p)); };
  const thumbs = (list: Photo[], name: string) => list.length > 0 && (
    <div className="co-thumbs">
      {list.map((p, i) => (
        <button type="button" key={p.key} className="ap-thumb" disabled={busy} aria-label={`Remove ${name} photo ${i + 1}`} onClick={() => drop(p)}><img src={p.url} alt="" /><span aria-hidden="true">✕</span></button>
      ))}
    </div>
  );

  return (
    <section id="close">
      <div className="card">
        <form className="coform ap-close" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <h4>Your report: {property}</h4>
          {on.guests && <>
          <span className="co-l">How did the guests leave it?</span>
          <GuestCheck name="How did the guests leave it?" value={found} onChange={setFound} />
          <input type="text" maxLength={300} aria-label="Anything else about the guests" placeholder="Anything else? (optional)" value={guestNote} onChange={(e) => setGuestNote(e.target.value)} />
          <span className="muted">Only {host} sees this.</span>
          </>}
          {on.restock && <>
          <span className="co-l">What needs restocking?</span>
          {stock.length > 0 && (
            <div className="co-chk">
              {stock.map((x, i) => <label key={i}><input type="checkbox" checked={low.includes(x)} onChange={(e) => setLow(e.target.checked ? [...low, x] : low.filter((y) => y !== x))} /> {x}</label>)}
            </div>
          )}
          <input type="text" maxLength={400} aria-label="Anything else to restock" placeholder={`${stock.length ? "Anything else? " : ""}e.g. sponges, bin liners`} value={other} onChange={(e) => setOther(e.target.value)} />
          </>}
          {on.damage && <>
          <span className="co-l">Any damage?</span>
          <div className="co-chk">
            <label><input type="radio" name="dm" checked={!damage} onChange={() => setDamage(false)} /> No damage</label>
            <label><input type="radio" name="dm" checked={damage} onChange={() => setDamage(true)} /> Yes, report it</label>
          </div>
          {damage && <textarea rows={3} required maxLength={1000} aria-label="What's damaged and where?" placeholder="What's damaged and where?" value={damageText} onChange={(e) => setDamageText(e.target.value)} />}
          </>}
          {questions.map((q) => {
            const set = (a: string) => setAnswers({ ...answers, [q.id]: a });
            return (
              <div key={q.id} className="co-q">
                <span className="co-l">{q.label}{!q.required && <small> (optional)</small>}</span>
                {q.kind === "yesno" ? (
                  <div className="seg" role="group" aria-label={q.label}>
                    {["Yes", "No"].map((a) => <button type="button" key={a} className={answers[q.id] === a ? "on" : ""} aria-pressed={answers[q.id] === a} onClick={() => set(answers[q.id] === a ? "" : a)}>{a}</button>)}
                  </div>
                ) : <input type="text" maxLength={500} aria-label={q.label} value={answers[q.id] ?? ""} onChange={(e) => set(e.target.value)} />}
              </div>
            );
          })}
          {asked.length > 0 && <span className="co-l">Photos {host} needs</span>}
          {asked.map((r) => (
            <div key={r.id} className={`co-room${of(r.id).length ? " has" : ""}`}>
              <b>{of(r.id).length ? "✓ " : ""}{r.title}</b>
              {of(r.id).length < PER_ROOM && <AddPhoto label={of(r.id).length ? "Add another" : "Add photo"} name={r.title} busy={busy} add={(files) => add(files, r.id)} />}
              {thumbs(of(r.id), r.title)}
            </div>
          ))}
          {on.photos && <>
          <span className="co-l">{asked.length ? "Any other photos" : "Photos"}</span>
          {of(null).length < MAX_EXTRA && <AddPhoto big label="Tap to add photos" name="Other" busy={busy} add={(files) => add(files, null)} />}
          {thumbs(of(null), "other")}
          </>}
          {photoNote && <p className="ap-err" role="alert">{photoNote}</p>}
          {on.notes && <textarea rows={2} maxLength={1000} aria-label={`Notes for ${host}`} placeholder={`Notes for ${host} (optional)`} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          <button type="submit" className="co-sub" disabled={busy}>{busy ? (photos.length ? "Sending your photos…" : "Sending…") : "Send report"}</button>
          {tried && <p role="status" className="ok" style={{ margin: 0 }}>That would send. This is only a preview, so nothing went anywhere.</p>}
          {problem}
        </form>
      </div>
    </section>
  );
}

function AddPhoto({ label, name, big, busy, add }: { label: string; name: string; big?: boolean; busy: boolean; add: (files: File[]) => void }) {
  return (
    <label className={`co-photo${big ? "" : " sm"}`}>{label}
      <input type="file" accept="image/*" multiple className="ap-file" aria-label={`${label}: ${name}`} disabled={busy} onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
    </label>
  );
}
