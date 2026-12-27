"use client";

import { useState } from "react";
import { useSave } from "@/app/useSave";
import { shrink } from "@/lib/shrink";
import GuestCheck, { type Found } from "@/app/GuestCheck";
import { addCleanPhoto, closeJob } from "../actions";

const MAX = 10;
type Photo = { key: string; url: string; blob: Blob; path?: string };

export default function CloseOut({ id, folder, property, host, stock }: { id: string; folder: string; property: string; host: string; stock: string[] }) {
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

  async function add(files: File[]) {
    setPhotoNote(photos.length + files.length > MAX ? `Up to ${MAX} photos.` : "");
    for (const file of files.slice(0, MAX - photos.length)) {
      try {
        const blob = await shrink(file);
        setPhotos((p) => [...p, { key: crypto.randomUUID(), url: URL.createObjectURL(blob), blob }].slice(0, MAX));
      } catch {
        setPhotoNote("One photo couldn't be read. Try another one.");
      }
    }
  }

  const send = () => run(async () => {
    if (damage && !damageText.trim()) return { error: "Say what's damaged and where." };
    const paths: string[] = [];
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
      paths.push(p.path);
    }
    return closeJob(id, { restock: [...low, ...other.split(",")], damage, damageText, notes, photos: paths, ...found, guestNote });
  });

  return (
    <section id="close">
      <div className="card">
        <form className="coform ap-close" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <h4>Close out: {property}</h4>
          <span className="co-l">How did the guests leave it?</span>
          <GuestCheck name="How did the guests leave it?" value={found} onChange={setFound} />
          <input type="text" maxLength={300} aria-label="Anything else about the guests" placeholder="Anything else? (optional)" value={guestNote} onChange={(e) => setGuestNote(e.target.value)} />
          <span className="muted">Only {host} sees this.</span>
          <span className="co-l">What needs restocking?</span>
          {stock.length > 0 && (
            <div className="co-chk">
              {stock.map((x, i) => <label key={i}><input type="checkbox" checked={low.includes(x)} onChange={(e) => setLow(e.target.checked ? [...low, x] : low.filter((y) => y !== x))} /> {x}</label>)}
            </div>
          )}
          <input type="text" maxLength={400} aria-label="Anything else to restock" placeholder={`${stock.length ? "Anything else? " : ""}e.g. sponges, bin liners`} value={other} onChange={(e) => setOther(e.target.value)} />
          <span className="co-l">Any damage?</span>
          <div className="co-chk">
            <label><input type="radio" name="dm" checked={!damage} onChange={() => setDamage(false)} /> No damage</label>
            <label><input type="radio" name="dm" checked={damage} onChange={() => setDamage(true)} /> Yes, report it</label>
          </div>
          {damage && <textarea rows={3} required maxLength={1000} aria-label="What's damaged and where?" placeholder="What's damaged and where?" value={damageText} onChange={(e) => setDamageText(e.target.value)} />}
          <span className="co-l">Photos</span>
          {photos.length < MAX && (
            <label className="co-photo">Tap to add photos
              <input type="file" accept="image/*" multiple className="ap-file" disabled={busy} onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
            </label>
          )}
          {photoNote && <p className="ap-err" role="alert">{photoNote}</p>}
          {photos.length > 0 && (
            <div className="co-thumbs">
              {photos.map((p, i) => (
                <button type="button" key={p.key} className="ap-thumb" disabled={busy} aria-label={`Remove photo ${i + 1}`} onClick={() => { URL.revokeObjectURL(p.url); setPhotos(photos.filter((x) => x !== p)); }}>
                  <img src={p.url} alt="" /><span aria-hidden="true">✕</span>
                </button>
              ))}
            </div>
          )}
          <textarea rows={2} maxLength={1000} aria-label={`Notes for ${host}`} placeholder={`Notes for ${host} (optional)`} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <button type="submit" className="co-sub" disabled={busy}>{busy ? (photos.length ? "Sending your photos…" : "Sending…") : "Submit close-out"}</button>
          {problem}
        </form>
      </div>
    </section>
  );
}
