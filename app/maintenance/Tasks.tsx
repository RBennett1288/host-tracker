"use client";

import { useState } from "react";
import { deleteTask, finishTask, saveTask, undoTask } from "@/app/actions";
import { useSave } from "@/app/useSave";
import { niceDate } from "@/lib/dates";
import { addMonths, dueText, everyText, IDEAS, lastDone, type Task, type TaskForm } from "@/lib/upkeep";

type Place = { id: string; name: string };
const year = (iso: string, today: string) => `${niceDate(iso)}${iso.slice(0, 4) === today.slice(0, 4) ? "" : ` ${iso.slice(0, 4)}`}`;

export function TaskRow({ task: t, places, today, ws }: { task: Task; places: Place[]; today: string; ws: string }) {
  const [editing, setEditing] = useState(false);
  const [on, setOn] = useState(today);
  const { busy, run, problem } = useSave();
  if (editing) return <div className="card"><Fields task={t} places={places} home={t.property_id} today={today} ws={ws} done={() => setEditing(false)} /></div>;
  const log = [...t.upkeep_log].sort((a, b) => b.done_on.localeCompare(a.done_on) || b.created_at.localeCompare(a.created_at)), last = lastDone(t);
  return (
    <details className="card rv up">
      <summary>
        <span><b>{t.title}</b><small>{places.length > 1 && `${places.find((p) => p.id === t.property_id)?.name}. `}{year(t.due_on, today)}</small></span>
        <span className={`pill${t.due_on < today ? " late" : ""}`}>{dueText(t.due_on, today)}</span>
      </summary>
      <p className="up-f">{everyText(t.every_months)}. {last ? `Last done ${year(last, today)}.` : "Not done yet."}</p>
      {(t.who || t.phone) && <p className="up-f">{t.who}{t.who && t.phone && ", "}{t.phone && <a href={`tel:${t.phone.replace(/[^\d+]/g, "")}`}>{t.phone}</a>}</p>}
      {t.notes && <p className="up-f ap-wrap">{t.notes}</p>}
      <div className="up-d">
        <label className="su-f">Done on<input type="date" max={today} value={on} onChange={(e) => setOn(e.target.value)} /></label>
        <button type="button" className="go" disabled={busy || !on} onClick={() => run(() => finishTask(t.id, on))}>{busy ? "Saving…" : "Mark as done"}</button>
      </div>
      {on && <p className="up-f muted">Next one will be due {year(addMonths(on, t.every_months), today)}.</p>}
      {log.length > 1 && <p className="up-f muted">Before that: {log.slice(1, 6).map((l) => year(l.done_on, today)).join(", ")}</p>}
      <div className="rv-b">
        <button type="button" className="soft" disabled={busy} onClick={() => setEditing(true)}>Edit</button>
        {log.some((l) => l.was_due) && <button type="button" className="ghost" disabled={busy} onClick={() => confirm("Take back the last time you marked this done?") && run(() => undoTask(t.id))}>Undo last done</button>}
        <button type="button" className="ghost" disabled={busy} onClick={() => confirm(`Delete "${t.title}" and its history? This can't be undone.`) && run(() => deleteTask(t.id))}>Delete</button>
      </div>
      {problem}
    </details>
  );
}

export function AddTask({ places, home, today, ws }: { places: Place[]; home: string; today: string; ws: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="soft up-add" onClick={() => setOpen(true)}>Add a regular job</button>;
  return <div className="card"><Fields places={places} home={home} today={today} ws={ws} done={() => setOpen(false)} /></div>;
}

function Fields({ task: t, places, home, today, ws, done }: { task?: Task; places: Place[]; home: string; today: string; ws: string; done: () => void }) {
  const [f, setF] = useState<TaskForm>({
    id: t?.id, propertyId: home, title: t?.title ?? "", every: String(t?.every_months ?? 6), last: "", due: t?.due_on ?? "",
    who: t?.who ?? "", phone: t?.phone ?? "", notes: t?.notes ?? "", remind: t?.remind ?? true,
  });
  const { busy, run, problem } = useSave();
  const set = (part: Partial<TaskForm>) => setF({ ...f, ...part });
  // Works itself out until they pick a date of their own.
  const n = Number(f.every), due = f.due || (Number.isInteger(n) && n >= 1 && n <= 120 ? addMonths(f.last || today, n) : "");
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => saveTask({ ...f, due }, ws), done); }}>
      {!t && <div className="up-i" aria-label="Ideas">{IDEAS.map(([title, m]) => <button key={title} type="button" className={f.title === title ? "on" : ""} aria-pressed={f.title === title} onClick={() => set({ title, every: String(m) })}>{title}</button>)}</div>}
      <label className="su-f">What needs doing?<input required maxLength={80} placeholder="e.g. Pest spray" value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
      {places.length > 1 && <label className="su-f">Home<select value={f.propertyId} onChange={(e) => set({ propertyId: e.target.value })}>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      <div className="su-g2">
        <label className="su-f">Every how many months?<input required type="number" min={1} max={120} inputMode="numeric" value={f.every} onChange={(e) => set({ every: e.target.value })} /></label>
        {!t && <label className="su-f">Last done, if you know<input type="date" max={today} value={f.last} onChange={(e) => set({ last: e.target.value })} /></label>}
        <label className="su-f">Next due<input required type="date" value={due} onChange={(e) => set({ due: e.target.value })} /></label>
      </div>
      <div className="su-g2">
        <label className="su-f">Who does it?<input maxLength={80} autoComplete="off" placeholder="e.g. You, or a tradie's name" value={f.who} onChange={(e) => set({ who: e.target.value })} /></label>
        <label className="su-f">Their phone<input type="tel" maxLength={30} autoComplete="off" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
      </div>
      <label className="su-f">Notes<textarea rows={2} maxLength={1000} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      <label className="rv-m"><input type="checkbox" checked={f.remind} onChange={(e) => set({ remind: e.target.checked })} /> Email a reminder a week before</label>
      {problem}
      <div className="rv-b"><button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save job"}</button><button type="button" className="ghost" disabled={busy} onClick={done}>Cancel</button></div>
    </form>
  );
}
