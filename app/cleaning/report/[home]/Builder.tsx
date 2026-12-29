"use client";

import Link from "next/link";
import { useState } from "react";
import { addStock, removeRow, type Result } from "@/app/actions";
import { ask } from "@/app/ask";
import CloseOut from "@/app/jobs/[id]/CloseOut";
import { useSave } from "@/app/useSave";
import { PARTS, QUESTION_IDEAS, type Form, type Question } from "@/lib/report";
import { ROOM_IDEAS, type Room } from "@/lib/rooms";
import { saveRoom } from "../../guide/actions";
import { askPhoto, deleteQuestion, saveQuestion, setPart } from "../actions";

type Props = { ws: string; home: { id: string; name: string }; host: string; form: Form; questions: Question[]; rooms: Room[]; stock: { id: string; name: string }[] };

/** The host sets up the report on one side, and tries it the way the cleaner will on the other. */
export default function Builder({ ws, home, host, form, questions, rooms, stock }: Props) {
  const asked = new Set(questions.map((q) => q.label.toLowerCase())), named = new Set(rooms.map((r) => r.title.toLowerCase()));
  return (
    <>
    <p className="rb-j"><a className="ap-link" href="#preview">See what your cleaner sees</a></p>
    <div className="cols">
      <div>
        <section>
          <h2>What to ask</h2>
          <div className="card">
            {PARTS.map((p) => <Tick key={p.key} on={form[p.key]} label={p.label} hint={p.hint} save={(on) => setPart(home.id, p.key, on, ws)} />)}
          </div>
        </section>
        <section>
          <h2>Your own questions</h2>
          <div className="card">
            {questions.map((q) => <QuestionRow key={q.id} q={q} home={home.id} ws={ws} />)}
            <AddQuestion home={home.id} ws={ws} />
            <Ideas label="Or tap one to add it" ideas={QUESTION_IDEAS.filter((q) => !asked.has(q.label.toLowerCase())).map((q) => ({ name: q.label, add: () => saveQuestion(home.id, q, ws) }))} />
          </div>
        </section>
        <section>
          <h2>Photos they must take</h2>
          <div className="card">
            <p className="muted" style={{ marginTop: 0 }}>They can&apos;t send the report until each ticked room has a photo.</p>
            {rooms.map((r) => <Tick key={r.id} on={r.ask_photo} label={r.title} save={(on) => askPhoto(r.id, on, ws)} />)}
            <AddOne label="Add a room or spot" button="Add" placeholder="e.g. Oven" max={60} add={(title) => saveRoom(home.id, { title, body: "", photos: [], ask_photo: true }, ws)} />
            <Ideas label="Or tap one to add it" ideas={ROOM_IDEAS.filter((r) => !named.has(r.title.toLowerCase())).map((r) => ({ name: r.title, add: () => saveRoom(home.id, { title: r.title, body: "", photos: [], ask_photo: true }, ws) }))} />
            <p className="muted" style={{ marginBottom: 0 }}>Show them how each room should look in the <Link className="ap-link" href={`/cleaning/guide/${home.id}`}>room guide</Link>.</p>
          </div>
        </section>
        {form.restock && (
          <section>
            <h2>Restock list</h2>
            <div className="card">
              <p className="muted" style={{ marginTop: 0 }}>What they can tick as running low. It&apos;s the same list as Restock in <Link className="ap-link" href={`/house?home=${home.id}#restock`}>Lists and keys</Link>.</p>
              {stock.map((s) => <Item key={s.id} name={s.name} remove={() => removeRow("stock_items", s.id)} warning={`Remove ${s.name}? It comes off your Restock list too.`} />)}
              <AddOne label="Add an item" button="Add" placeholder="e.g. paper towel" max={80} add={(name) => addStock(home.id, name, "", "0", "1")} />
            </div>
          </section>
        )}
      </div>
      <div className="rb-p" id="preview">
        <h2>What your cleaner sees</h2>
        <p className="muted lead">Have a go. It works like the real one, but nothing gets sent.</p>
        <CloseOut preview id="" folder="" property={home.name} host={host} stock={stock.map((s) => s.name)} rooms={rooms} form={form} questions={questions} />
      </div>
    </div>
    </>
  );
}

function Tick({ on, label, hint, save }: { on: boolean; label: string; hint?: string; save: (on: boolean) => Promise<Result> }) {
  const { busy, run, problem } = useSave();
  return (
    <>
      <label className="rm-ask"><input type="checkbox" checked={busy ? !on : on} disabled={busy} onChange={(e) => { const next = e.target.checked; run(() => save(next)); }} /> <span><b>{label}</b>{hint && <small>{hint}</small>}</span></label>
      {problem}
    </>
  );
}

function Item({ name, remove, warning }: { name: string; remove: () => Promise<Result>; warning: string }) {
  const { busy, run, problem } = useSave();
  return <><div className="rb-r"><span>{name}</span><button type="button" className="ghost small" disabled={busy} aria-label={`Remove ${name}`} onClick={() => ask(warning).then((ok) => ok && run(remove))}>Remove</button></div>{problem}</>;
}

function AddOne({ label, button, placeholder, max, add }: { label: string; button: string; placeholder: string; max: number; add: (text: string) => Promise<Result> }) {
  const [text, setText] = useState("");
  const { busy, run, problem } = useSave();
  return (
    <form className="rb-a" onSubmit={(e) => { e.preventDefault(); if (text.trim()) run(() => add(text), () => setText("")); }}>
      <label className="su-f">{label}<input maxLength={max} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button type="submit" disabled={busy}>{busy ? "Adding…" : button}</button>
      {problem}
    </form>
  );
}

function Ideas({ label, ideas }: { label: string; ideas: { name: string; add: () => Promise<Result> }[] }) {
  const { busy, run, problem } = useSave();
  if (!ideas.length) return null;
  return <div className="rb-i"><p className="muted">{label}</p><div className="ticks">{ideas.map((x) => <button key={x.name} type="button" disabled={busy} onClick={() => run(x.add)}>+ {x.name}</button>)}</div>{problem}</div>;
}

function QuestionRow({ q, home, ws }: { q: Question; home: string; ws: string }) {
  const [editing, setEditing] = useState(false);
  const { busy, run, problem } = useSave();
  if (editing) return <QuestionForm start={q} home={home} ws={ws} done={() => setEditing(false)} />;
  return (
    <>
      <div className="rb-r">
        <span className="ap-wrap"><b>{q.label}</b><small>{q.kind === "yesno" ? "Yes or no" : "They type an answer"}{q.required ? ", must answer" : ", optional"}</small></span>
        <button type="button" className="ghost small" onClick={() => setEditing(true)} aria-label={`Edit: ${q.label}`}>Edit</button>
        <button type="button" className="ghost small" disabled={busy} aria-label={`Remove: ${q.label}`} onClick={() => ask("Remove this question? Reports you already have keep their answers.").then((ok) => ok && run(() => deleteQuestion(q.id, ws)))}>Remove</button>
      </div>
      {problem}
    </>
  );
}

function AddQuestion({ home, ws }: { home: string; ws: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <QuestionForm start={{ label: "", kind: "yesno", required: false }} home={home} ws={ws} done={() => setOpen(false)} />;
  return <button type="button" className="go" onClick={() => setOpen(true)}>Add a question</button>;
}

function QuestionForm({ start, home, ws, done }: { start: Omit<Question, "id"> & { id?: string }; home: string; ws: string; done: () => void }) {
  const [q, setQ] = useState(start);
  const { busy, run, problem } = useSave();
  return (
    <form className="rb-q" onSubmit={(e) => { e.preventDefault(); run(() => saveQuestion(home, q, ws), done); }}>
      <label className="su-f">Your question<input autoFocus maxLength={120} placeholder="e.g. Is the BBQ gas low?" value={q.label} onChange={(e) => setQ({ ...q, label: e.target.value })} /></label>
      <div className="seg" role="group" aria-label="How they answer">
        {([["yesno", "Yes or no"], ["text", "They type it"]] as const).map(([k, l]) => <button key={k} type="button" className={q.kind === k ? "on" : ""} aria-pressed={q.kind === k} onClick={() => setQ({ ...q, kind: k })}>{l}</button>)}
      </div>
      <label className="rm-ask"><input type="checkbox" checked={q.required} onChange={(e) => setQ({ ...q, required: e.target.checked })} /> <span><b>They must answer this</b><small>The report won&apos;t send without it</small></span></label>
      <div className="rv-b"><button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save question"}</button><button type="button" className="ghost" onClick={done}>Cancel</button></div>
      {problem}
    </form>
  );
}
