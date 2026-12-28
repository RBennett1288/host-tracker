"use client";

import { useState } from "react";
import { addCleaner } from "@/app/actions";
import { useSave } from "@/app/useSave";

/** Adds one cleaner ; `invite` says where to find their invite button. */
export default function AddCleaner({ homes, ws, invite = "above" }: { invite?: string; homes: { id: string; name: string }[]; ws: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""), [email, setEmail] = useState("");
  const [off, setOff] = useState<string[]>([]); // homes they don't clean
  const [added, setAdded] = useState("");
  const { busy, run, problem } = useSave();
  if (!open) {
    return (
      <div className="add-c">
        {added && <p role="status" className="ok">{added} is added. Now send their invite {invite}.</p>}
        <button type="button" className="soft" onClick={() => { setAdded(""); setOpen(true); }}>Add a cleaner</button>
      </div>
    );
  }
  return (
    <form className="card add-c" onSubmit={(e) => {
      e.preventDefault();
      run(() => addCleaner(name, email, homes.filter((h) => !off.includes(h.id)).map((h) => h.id), ws), () => { setAdded(name.trim()); setName(""); setEmail(""); setOff([]); setOpen(false); });
    }}>
      <label className="su-f">Cleaner&apos;s name<input required autoFocus maxLength={80} autoComplete="off" placeholder="e.g. Jess" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="su-f">Their email<small>They sign in with this one</small><input required type="email" maxLength={254} autoComplete="off" autoCapitalize="none" placeholder="jess@email.com" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {homes.length > 1 && (
        <fieldset className="add-h">
          <legend>Homes they clean</legend>
          {homes.map((h) => <label key={h.id} className="rv-m"><input type="checkbox" checked={!off.includes(h.id)} onChange={() => setOff(off.includes(h.id) ? off.filter((x) => x !== h.id) : [...off, h.id])} /> {h.name}</label>)}
        </fieldset>
      )}
      {problem}
      <div className="rv-b">
        <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save cleaner"}</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
