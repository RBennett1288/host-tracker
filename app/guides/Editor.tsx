"use client";

import { ask } from "@/app/ask";
import Link from "next/link";
import { useState } from "react";
import CopyButton from "@/app/guide/CopyButton";
import GuestInfo from "@/app/messages/GuestInfo";
import { useSave } from "@/app/useSave";
import { IDEAS, PARTS, type Part } from "@/lib/guide";
import { SHOW_MESSAGES } from "@/lib/features";
import type { Place } from "@/lib/messages";
import { shrink } from "@/lib/shrink";
import { addGuidePhoto, copySections, deleteSection, moveSection, newLink, saveContact, saveSection, setLive, setPart, type SectionForm } from "./actions";

export type Settings = { live: boolean; welcome: string; off: Part[]; asks: string };
export type Section = { id: string; title: string; body: string; photo_path: string | null };
type Props = { ws: string; place: Place; link: string; guide: Settings; says: Record<Part, string>; phone: string; sections: Section[]; others: { id: string; name: string }[] };

export default function Editor({ ws, place, link, guide, says, phone, sections, others }: Props) {
  const [adding, setAdding] = useState<{ title: string; body: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const live = useSave();
  const have = new Set(sections.map((s) => s.title.toLowerCase()));
  const toggle = (on: boolean) => live.run(() => setLive(place.id, on, ws));
  const add = (x: { title: string; body: string }) => { setSaved(false); setAdding(x); };
  return (
    <div className="cols ge">
      <div>
        <div className="card">
          <h2>{guide.live ? "Your guide is on" : "Your guide is off"}</h2>
          <p className="muted">{guide.live ? "Anyone with this link can read it, with no sign-in. Send it to guests before they arrive." : "Look it over first. Guests can't open it until you turn it on."}</p>
          <div className="rv-b">
            {guide.live ? <><CopyButton big text={link} label="Copy link" /><a className="btnlink ghostlink" href={link} target="_blank" rel="noopener noreferrer">Open it</a></>
              : <><button type="button" className="go" disabled={live.busy} onClick={() => toggle(true)}>Turn it on</button><Link className="btnlink ghostlink" href={`/guides/preview/${place.id}`}>See how it looks</Link></>}
          </div>
          {guide.live && <details className="add">
            <summary>More about the link</summary>
            {SHOW_MESSAGES && <p className="muted">To drop it into a message, tap &quot;guest guide&quot; when you edit one in <Link href="/messages">Messages</Link>.</p>}
            <div className="rv-b">
              <button type="button" className="soft small" disabled={live.busy} onClick={() => toggle(false)}>Turn it off</button>
              <button type="button" className="soft small" disabled={live.busy} onClick={() => ask("Make a new link? The old one stops working, even for guests you've already sent it to.").then((ok) => ok && live.run(() => newLink(place.id, ws)))}>Make a new link</button>
            </div>
          </details>}
          {live.problem}
        </div>

        <section>
          <h2>Filled in for you</h2>
          <p className="muted lead">These come from what you&apos;ve already saved, and change when you change it. Turn off any you don&apos;t want.</p>
          <div className="card rows">{PARTS.map((p) => <PartRow key={p.key} home={place.id} ws={ws} part={p} says={says[p.key]} on={!guide.off.includes(p.key)} />)}</div>
        </section>
        <section>
          <h2>Change those details</h2>
          <GuestInfo place={place} />
          <Contact home={place.id} ws={ws} guide={guide} phone={phone} />
          <p className="muted">Times, bins and dogs are in <Link className="ap-link" href={`/settings/home/${place.id}`}>this home&apos;s settings</Link>.</p>
        </section>
      </div>

      <div>
        <h2>Your own sections</h2>
        <p className="muted lead">Only what&apos;s listed here shows up. Delete anything you don&apos;t need.</p>
        {sections.map((s, i) => <SectionCard key={s.id} s={s} home={place.id} ws={ws} first={!i} last={i === sections.length - 1} />)}
        {!sections.length && <div className="card"><p className="muted" style={{ margin: 0 }}>Nothing added yet.</p></div>}
        <section>
          <h2>Add a section</h2>
          {adding ? <div className="card"><SectionForm key={adding.title} home={place.id} ws={ws} start={{ ...adding, photo: null }} done={(ok) => { setAdding(null); setSaved(ok); }} /></div> : (
            <>
              {saved && <p role="status" className="ok">Added.</p>}
              <p className="muted lead">All optional. Pick one for wording you can change, or write your own.</p>
              <div className="ticks">
                {IDEAS.filter((x) => !have.has(x.title.toLowerCase())).map((x) => <button key={x.title} type="button" onClick={() => add(x)}>{x.title}</button>)}
                <button type="button" onClick={() => add({ title: "", body: "" })}>+ Write my own</button>
              </div>
            </>
          )}
        </section>
        {others.length > 0 && sections.length > 0 && <CopyTo from={place.id} ws={ws} others={others} />}
      </div>
    </div>
  );
}

function PartRow({ home, ws, part, says, on }: { home: string; ws: string; part: (typeof PARTS)[number]; says: string; on: boolean }) {
  const { busy, run, problem } = useSave();
  return (
    <div className="row ge-p">
      <label><input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => { const show = e.target.checked; run(() => setPart(home, part.key, show, ws)); }} />
        <span><strong>{part.label}</strong><small>{part.key === "entry" && !on ? "Off. " + part.from : says || "Nothing saved yet, so it won't show"}</small></span></label>
      {problem}
    </div>
  );
}

function Contact({ home, ws, guide, phone }: { home: string; ws: string; guide: Settings; phone: string }) {
  const [f, setF] = useState({ welcome: guide.welcome, phone, asks: guide.asks });
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useSave();
  const set = (part: Partial<typeof f>) => { setSaved(false); setF({ ...f, ...part }); };
  return (
    <details className="card rv">
      <summary><span><b>Welcome and contact</b><small>{phone ? "Your hello, mobile and quick requests" : "Missing: your mobile"}</small></span><span className="pill">{phone ? "Edit" : "Fill in"}</span></summary>
      <form className="msg-d" onSubmit={(e) => { e.preventDefault(); run(() => saveContact(home, f, ws), () => setSaved(true)); }}>
        <label className="su-f">Welcome<small>Optional. A line or two at the top</small><textarea rows={3} maxLength={600} value={f.welcome} onChange={(e) => set({ welcome: e.target.value })} /></label>
        <label className="su-f">Your mobile for guests<small>Used in the guide for every home</small><input type="tel" maxLength={30} autoComplete="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
        <label className="su-f">Quick requests<small>One on each line. Guests tap one to send it to you on WhatsApp</small><textarea rows={4} maxLength={1000} value={f.asks} onChange={(e) => set({ asks: e.target.value })} /></label>
        <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        {saved && <p role="status" className="ok">Saved.</p>}
        {problem}
      </form>
    </details>
  );
}

const photoUrl = (path: string) => `/photo?p=${encodeURIComponent(path)}`;

function SectionCard({ s, home, ws, first, last }: { s: Section; home: string; ws: string; first: boolean; last: boolean }) {
  const [editing, setEditing] = useState(false);
  const { busy, run, problem } = useSave();
  if (editing) return <div className="card"><SectionForm home={home} ws={ws} start={{ id: s.id, title: s.title, body: s.body, photo: s.photo_path }} done={() => setEditing(false)} /></div>;
  return (
    <div className="card ge-s">
      <div><h3>{s.title}</h3>{/* eslint-disable-next-line @next/next/no-img-element */}
        {s.photo_path && <img src={photoUrl(s.photo_path)} alt="" />}</div>
      <p className="muted">{s.body}</p>
      <div className="rv-b">
        <button type="button" className="soft small" onClick={() => setEditing(true)} aria-label={`Edit ${s.title}`}>Edit</button>
        <button type="button" className="soft small" disabled={busy || first} onClick={() => run(() => moveSection(home, s.id, -1))} aria-label={`Move ${s.title} up`}>↑</button>
        <button type="button" className="soft small" disabled={busy || last} onClick={() => run(() => moveSection(home, s.id, 1))} aria-label={`Move ${s.title} down`}>↓</button>
        <button type="button" className="ap-link ge-x" disabled={busy} onClick={() => ask(`Delete "${s.title}" from the guide? This can't be undone.`).then((ok) => ok && run(() => deleteSection(s.id)))} aria-label={`Delete ${s.title}`}>Delete</button>
      </div>
      {problem}
    </div>
  );
}

function SectionForm({ home, ws, start, done }: { home: string; ws: string; start: SectionForm; done: (saved: boolean) => void }) {
  const [f, setF] = useState(start);
  const [photo, setPhoto] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  const { busy, run, problem } = useSave();
  async function pick(file: File | undefined) {
    if (!file) return;
    setPhoto({ busy: true, error: "" });
    let error = "";
    try {
      const form = new FormData();
      form.set("photo", await shrink(file), "photo.jpg");
      const r = await addGuidePhoto(form);
      if ("error" in r) error = r.error;
      else setF((x) => ({ ...x, photo: r.path }));
    } catch {
      error = "That photo couldn't be added. Try another one.";
    }
    setPhoto({ busy: false, error });
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => saveSection(home, f, ws), () => done(true)); }}>
      <label className="su-f">Heading<input maxLength={60} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label className="su-f">Instructions<small>Start a line with a dash for a dot point, or a number for steps</small><textarea rows={7} maxLength={3000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {f.photo && <img className="ge-i" src={photoUrl(f.photo)} alt="The photo for this section" />}
      <div className="rv-b">
        <label className="filebtn ge-f">{photo.busy ? "Adding photo…" : f.photo ? "Change photo" : "Add a photo"}<input type="file" accept="image/*" disabled={photo.busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {f.photo && <button type="button" className="ap-link" onClick={() => setF({ ...f, photo: null })}>Remove photo</button>}
      </div>
      {photo.error && <p className="ap-err" role="alert">{photo.error}</p>}
      <div className="rv-b"><button type="submit" className="go" disabled={busy || photo.busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className="ghost" onClick={() => done(false)}>Cancel</button></div>
      {problem}
    </form>
  );
}

function CopyTo({ from, ws, others }: { from: string; ws: string; others: { id: string; name: string }[] }) {
  const [to, setTo] = useState(others[0].id);
  const [said, setSaid] = useState("");
  const { busy, run, problem } = useSave();
  return (
    <details className="card fold">
      <summary><span>Copy these sections to another home</span></summary>
      <p className="muted">Headings that home already has are left alone.</p>
      <div className="rv-b">
        <select aria-label="Copy to" value={to} onChange={(e) => { setTo(e.target.value); setSaid(""); }}>{others.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
        <button type="button" className="soft" disabled={busy} onClick={() => run(async () => { const r = await copySections(from, to, ws); if (!r.error) setSaid(r.copied ? `Copied ${r.copied}.` : "It already has all of these."); return r; })}>Copy</button>
      </div>
      {said && <p role="status" className="ok">{said}</p>}
      {problem}
    </details>
  );
}
