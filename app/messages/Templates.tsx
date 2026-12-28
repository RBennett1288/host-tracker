"use client";

import { ask } from "@/app/ask";
import { useRef, useState } from "react";
import { deleteTemplate, saveTemplate } from "@/app/actions";
import { useSave } from "@/app/useSave";
import { EVENTS, FILL_KEYS, whenLabel, type Template, type TemplateForm } from "@/lib/messages";

export default function Templates({ list, ws }: { list: Template[]; ws: string }) {
  const [open, setOpen] = useState(""); // a template's id, or "new"
  const close = () => setOpen("");
  return (
    <div className="card rows">
      {list.map((t) => open === t.id
        ? <Editor key={t.id} ws={ws} template={t} done={close} />
        : <button key={t.id} type="button" className="row ap-row" onClick={() => setOpen(t.id)}><span><strong>{t.title}</strong><br /><span className="muted">{whenLabel(t)}</span></span><span className="muted">Edit</span></button>)}
      {open === "new" ? <Editor ws={ws} done={close} /> : <button type="button" className="soft msg-add" onClick={() => setOpen("new")}>Add a message</button>}
    </div>
  );
}

function Editor({ template: t, ws, done }: { template?: Template; ws: string; done: () => void }) {
  const [f, setF] = useState<TemplateForm>({
    id: t?.id, title: t?.title ?? "", body: t?.body ?? "Hi {first name},\n\n\n\n{your name}", event: t?.event ?? "ask",
    days: t?.days ? String(Math.abs(t.days)) : "1", side: !t || t.days < 0 ? "before" : t.days ? "after" : "on",
  });
  const box = useRef<HTMLTextAreaElement>(null);
  const { busy, run, problem } = useSave();
  const set = (part: Partial<TemplateForm>) => setF((old) => ({ ...old, ...part }));
  const dated = f.event === "checkin" || f.event === "checkout";
  const insert = (key: string) => {
    const el = box.current, slot = `{${key}}`;
    const at = el?.selectionStart ?? f.body.length, end = el?.selectionEnd ?? at;
    set({ body: f.body.slice(0, at) + slot + f.body.slice(end) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + slot.length, at + slot.length); });
  };
  return (
    <form className="msg-e" onSubmit={(e) => { e.preventDefault(); run(() => saveTemplate(f, ws), done); }}>
      <label className="su-f">Name<input required maxLength={60} placeholder="e.g. Pool instructions" value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <label className="su-f">When to send it
        <select value={f.event} onChange={(e) => set({ event: e.target.value })}>{EVENTS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>
      </label>
      {dated && (
        <div className="msg-w">
          {f.side !== "on" && <input inputMode="numeric" aria-label="Number of days" maxLength={2} value={f.days} onChange={(e) => set({ days: e.target.value })} />}
          <select aria-label="Before or after" value={f.side} onChange={(e) => set({ side: e.target.value as TemplateForm["side"] })}>
            <option value="before">days before</option><option value="on">on the day</option><option value="after">days after</option>
          </select>
        </div>
      )}
      <label className="su-f">Message<textarea ref={box} required rows={11} maxLength={3000} value={f.body} onChange={(e) => set({ body: e.target.value })} /></label>
      <p className="muted">Tap to add a part that fills itself in for each guest:</p>
      <div className="ticks">{FILL_KEYS.map((k) => <button key={k} type="button" onClick={() => insert(k)}>{k}</button>)}</div>
      {problem}
      <div className="rv-b">
        <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save message"}</button>
        <button type="button" className="ghost" disabled={busy} onClick={done}>Cancel</button>
        {t && <button type="button" className="ghost" disabled={busy} onClick={() => ask(`Delete "${t.title}"? This can't be undone.`).then((ok) => ok && run(() => deleteTemplate(t.id), done))}>Delete</button>}
      </div>
    </form>
  );
}
