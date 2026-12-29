"use client";

import { ask } from "@/app/ask";
import Link from "next/link";
import { useState } from "react";
import { useSave } from "@/app/useSave";
import { ROOM_IDEAS, ROOM_PHOTOS, type Room } from "@/lib/rooms";
import { shrink } from "@/lib/shrink";
import { addRoomPhoto, deleteRoom, moveRoom, saveNotes, saveRoom, type RoomForm } from "../actions";

const photoUrl = (path: string) => `/photo?p=${encodeURIComponent(path)}`;

export default function Editor({ ws, home, notes, rooms }: { ws: string; home: { id: string; name: string }; notes: string; rooms: Room[] }) {
  const [adding, setAdding] = useState<{ title: string; body: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const have = new Set(rooms.map((r) => r.title.toLowerCase()));
  const add = (x: { title: string; body: string }) => { setSaved(false); setAdding(x); };
  return (
    <div className="cols ge">
      <div>
        <Notes ws={ws} home={home.id} notes={notes} />
        <div className="card">
          <h2>What your cleaner gets</h2>
          <ol className="steps3">
            <li>They&apos;re told they have the clean, and tap to confirm.</li>
            <li>They see these notes, and how each room should look.</li>
            <li>On the day, they get the checklist and how to get in.</li>
            <li>They send you a report, with photos of the rooms you ask for.</li>
            <li>No report a day later? You both hear about it.</li>
          </ol>
          <p className="muted" style={{ marginBottom: 0 }}>The tick-off list is in <Link className="ap-link" href={`/cleaning/home/${home.id}`}>this home&apos;s cleaning page</Link>. Choose what the report asks in <Link className="ap-link" href={`/cleaning/report/${home.id}`}>Clean report</Link>.</p>
        </div>
      </div>
      <div>
        <h2>Rooms at {home.name}</h2>
        <p className="muted lead">Add a photo of each room looking its best, so every clean ends up the same.</p>
        {rooms.map((r, i) => <RoomCard key={r.id} r={r} home={home.id} ws={ws} first={!i} last={i === rooms.length - 1} />)}
        {!rooms.length && !adding && <div className="card"><p className="muted" style={{ margin: 0 }}>No rooms yet. Pick one below to start.</p></div>}
        <section>
          <h2>Add a room</h2>
          {adding ? <div className="card"><RoomEdit home={home.id} ws={ws} start={{ ...adding, photos: [], ask_photo: false }} done={(ok) => { setAdding(null); setSaved(ok); }} /></div> : (
            <>
              {saved && <p role="status" className="ok">Added.</p>}
              <div className="ticks">
                {ROOM_IDEAS.filter((x) => !have.has(x.title.toLowerCase())).map((x) => <button key={x.title} type="button" onClick={() => add(x)}>{x.title}</button>)}
                <button type="button" onClick={() => add({ title: "", body: "" })}>+ Another room</button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Notes({ ws, home, notes }: { ws: string; home: string; notes: string }) {
  const [text, setText] = useState(notes);
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useSave();
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(() => saveNotes(home, text, ws), () => setSaved(true)); }}>
      <h2><label htmlFor="cg-notes">Notes for every clean</label></h2>
      <p className="muted">Where the linen and products are, where to park, what to do with lost property. Door codes go in this home&apos;s settings, and only show on the day.</p>
      <textarea id="cg-notes" rows={7} maxLength={3000} value={text} onChange={(e) => { setSaved(false); setText(e.target.value); }} />
      <div className="rv-b"><button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save notes"}</button></div>
      {saved && <p role="status" className="ok">Saved.</p>}
      {problem}
    </form>
  );
}

function RoomCard({ r, home, ws, first, last }: { r: Room; home: string; ws: string; first: boolean; last: boolean }) {
  const [editing, setEditing] = useState(false);
  const { busy, run, problem } = useSave();
  if (editing) return <div className="card"><RoomEdit home={home} ws={ws} start={r} done={() => setEditing(false)} /></div>;
  return (
    <div className="card ge-s">
      <div><h3>{r.title}</h3>{r.ask_photo && <span className="pill">Photo needed</span>}</div>
      <Photos paths={r.photos} title={r.title} />
      {r.body && <p className="muted">{r.body}</p>}
      <div className="rv-b">
        <button type="button" className="soft small" onClick={() => setEditing(true)} aria-label={`Edit ${r.title}`}>Edit</button>
        <button type="button" className="soft small" disabled={busy || first} onClick={() => run(() => moveRoom(home, r.id, -1))} aria-label={`Move ${r.title} up`}>↑</button>
        <button type="button" className="soft small" disabled={busy || last} onClick={() => run(() => moveRoom(home, r.id, 1))} aria-label={`Move ${r.title} down`}>↓</button>
        <button type="button" className="ap-link ge-x" disabled={busy} onClick={() => ask(`Delete ${r.title} and its photos? This can't be undone.`).then((ok) => ok && run(() => deleteRoom(r.id)))} aria-label={`Delete ${r.title}`}>Delete</button>
      </div>
      {problem}
    </div>
  );
}

function Photos({ paths, title }: { paths: string[]; title: string }) {
  if (!paths.length) return null;
  return <div className="rm-p">{paths.map((p, i) => <a key={p} href={photoUrl(p)} target="_blank" rel="noreferrer"><img src={photoUrl(p)} alt={`${title}, photo ${i + 1}, open full size`} loading="lazy" /></a>)}</div>;
}

function RoomEdit({ home, ws, start, done }: { home: string; ws: string; start: RoomForm; done: (saved: boolean) => void }) {
  const [f, setF] = useState<RoomForm>(start);
  const [photo, setPhoto] = useState({ busy: false, error: "" });
  const { busy, run, problem } = useSave();
  async function pick(files: File[]) {
    const room = ROOM_PHOTOS - f.photos.length;
    setPhoto({ busy: true, error: "" });
    let error = files.length > room ? `Up to ${ROOM_PHOTOS} photos for a room.` : "";
    for (const file of files.slice(0, room)) {
      try {
        const form = new FormData();
        form.set("photo", await shrink(file), "photo.jpg");
        const r = await addRoomPhoto(form);
        if ("error" in r) error = r.error;
        else setF((x) => ({ ...x, photos: [...x.photos, r.path] }));
      } catch {
        error = "One photo couldn't be added. Try another one.";
      }
    }
    setPhoto({ busy: false, error });
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => saveRoom(home, { id: f.id, title: f.title, body: f.body, photos: f.photos, ask_photo: f.ask_photo }, ws), () => done(true)); }}>
      <label className="su-f">Room<input maxLength={60} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label className="su-f">How it should look<small>One thing on each line</small><textarea rows={5} maxLength={1000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
      {f.photos.length > 0 && (
        <div className="co-thumbs">
          {f.photos.map((p, i) => (
            <button type="button" key={p} className="ap-thumb" aria-label={`Remove photo ${i + 1}`} onClick={() => setF({ ...f, photos: f.photos.filter((x) => x !== p) })}>
              <img src={photoUrl(p)} alt="" /><span aria-hidden="true">✕</span>
            </button>
          ))}
        </div>
      )}
      {f.photos.length < ROOM_PHOTOS && <div className="rv-b"><label className="filebtn ge-f">{photo.busy ? "Adding photos…" : "Add photos"}<input type="file" accept="image/*" multiple disabled={photo.busy} onChange={(e) => { pick([...(e.target.files ?? [])]); e.target.value = ""; }} /></label></div>}
      {photo.error && <p className="ap-err" role="alert">{photo.error}</p>}
      <label className="rm-ask"><input type="checkbox" checked={f.ask_photo} onChange={(e) => setF({ ...f, ask_photo: e.target.checked })} /> <span><b>Ask for a photo of this room</b><small>The cleaner can&apos;t send their report without one</small></span></label>
      <div className="rv-b"><button type="submit" className="go" disabled={busy || photo.busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className="ghost" onClick={() => done(false)}>Cancel</button></div>
      {problem}
    </form>
  );
}
