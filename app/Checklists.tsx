"use client";

import { useState } from "react";
import { addChecklistItem, removeRow } from "./actions";
import { tick } from "./jobs/actions";
import type { CheckItem } from "./jobs/types";
import { useSave } from "./useSave";

const LISTS = [
  { kind: "quick", title: "Quick clean (every changeover)", note: "" },
  { kind: "deep", title: "Deep clean", note: "Do everything in the quick clean, plus:" },
] as const;

/** The two lists for one clean. The host can also change them (pass the property). */
export default function Checklists({ cleanId, items, ticks, propertyId, wait }: {
  /** Why it can't be ticked yet. */ wait?: string;
  cleanId: string; items: CheckItem[]; ticks: string[]; propertyId?: string;
}) {
  return (
    <section>
      <h2>Checklists</h2>
      <p className="muted" style={{ margin: "0 0 6px" }}>{wait ?? (cleanId ? "Tick as you go. Ticks save, so you can pick up where you left off. Each clean starts with a fresh list." : "You can tick these off once there's a clean coming up.")}</p>
      {LISTS.map((l) => <List key={l.kind} {...l} cleanId={cleanId} items={items.filter((i) => i.kind === l.kind)} ticks={ticks} propertyId={propertyId} />)}
    </section>
  );
}

function List({ kind, title, note, cleanId, items, ticks, propertyId }: {
  kind: "quick" | "deep"; title: string; note: string; cleanId: string; items: CheckItem[]; ticks: string[]; propertyId?: string;
}) {
  // Ticks show at once; each one is saved behind the scenes and undone if that fails.
  const [taps, setTaps] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const on = (id: string) => taps[id] ?? ticks.includes(id);
  const count = items.filter((i) => on(i.id)).length;
  const sections = [...new Set(items.map((i) => i.section))];

  async function save(change: Record<string, boolean>, item: string | null, done: boolean) {
    setError("");
    const before = Object.fromEntries(Object.keys(change).map((id) => [id, on(id)]));
    setTaps((t) => ({ ...t, ...change }));
    const r = await tick(cleanId, item, kind, done).catch(() => ({ error: "That tick didn't save. Check your connection and try again." }));
    if (r?.error) { setTaps((t) => ({ ...t, ...before })); setError(r.error); }
  }

  return (
    <details className="card fold">
      <summary><span>{title}</span><b className="muted">{count}/{items.length}</b></summary>
      {note && <p className="muted" style={{ margin: "8px 0 0" }}>{note}</p>}
      {error && <p className="ap-err" role="alert">{error}</p>}
      {sections.map((s) => (
        <div key={s}>
          <h3 className="clh">{s}</h3>
          {items.filter((i) => i.section === s).map((i) => editing ? <EditRow key={i.id} item={i} /> : (
            <label key={i.id} className={`ci${on(i.id) ? " on" : ""}`}>
              <input type="checkbox" checked={on(i.id)} disabled={!cleanId} onChange={(e) => save({ [i.id]: e.target.checked }, i.id, e.target.checked)} />
              <span>{i.body}</span>
            </label>
          ))}
        </div>
      ))}
      {!items.length && <p className="muted">Nothing on this list.</p>}
      {editing && propertyId && <AddItem propertyId={propertyId} kind={kind} sections={sections} />}
      <div className="ap-pair">
        {propertyId && <button type="button" className="ghost small" onClick={() => setEditing(!editing)}>{editing ? "Done changing" : "Change this list"}</button>}
        {!editing && count > 0 && <button type="button" className="ghost small" onClick={() => save(Object.fromEntries(items.map((i) => [i.id, false])), null, false)}>Reset checklist</button>}
      </div>
    </details>
  );
}

function EditRow({ item }: { item: CheckItem }) {
  const { busy, run, problem } = useSave();
  return (
    <div className="ci" style={{ cursor: "default", alignItems: "center", opacity: busy ? 0.4 : 1 }}>
      <span style={{ flex: 1 }}>{item.body}{problem}</span>
      <button type="button" className="ghost small ap-x" aria-label={`Remove ${item.body}`} disabled={busy} onClick={() => run(() => removeRow("checklist_items", item.id))}>✕</button>
    </div>
  );
}

function AddItem({ propertyId, kind, sections }: { propertyId: string; kind: "quick" | "deep"; sections: string[] }) {
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState("");
  const { busy, run, problem } = useSave();
  const options = [...new Set([...sections, "Other"])];
  const section = options.includes(picked) ? picked : options[0];
  return (
    <form className="grid2" style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); run(() => addChecklistItem(propertyId, kind, section, body), () => setBody("")); }}>
      <label className="f full">Add a job<input type="text" required maxLength={200} placeholder="e.g. skim the pool" value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <label className="f full">Under<select value={section} onChange={(e) => setPicked(e.target.value)}>{options.map((s) => <option key={s}>{s}</option>)}</select></label>
      <button type="submit" className="full" disabled={busy}>{busy ? "Saving…" : "Add"}</button>
      {problem}
    </form>
  );
}
