"use client";

import { ask } from "@/app/ask";
import { useState } from "react";
import { addManager, removeManager, testEmail } from "@/app/actions";
import { useSave } from "@/app/useSave";

type Manager = { id: string; name: string; email: string; joined: boolean };

export function Managers({ list, ws, host, link }: { list: Manager[]; ws: string; host: string; link: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const { busy, run, problem } = useSave();
  return (
    <div className="card">
      <p className="muted" style={{ marginTop: 0 }}>A manager sees and changes everything you can: bookings, cleans, money and settings. Only you can add or remove managers.</p>
      {list.map((m) => <Row key={m.id} m={m} host={host} link={link} />)}
      <form onSubmit={(e) => { e.preventDefault(); run(() => addManager(name, email, ws), () => { setName(""); setEmail(""); }); }}>
        <div className="su-g2">
          <label className="su-f">Name<input required maxLength={80} autoComplete="off" placeholder="e.g. Alex" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="su-f">Email<input required type="email" autoCapitalize="none" autoComplete="off" placeholder="alex@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        </div>
        <button type="submit" className="soft" disabled={busy}>{busy ? "Saving…" : "Add manager"}</button>
        {problem}
      </form>
    </div>
  );
}

function Row({ m, host, link }: { m: Manager; host: string; link: string }) {
  const { busy, run, problem } = useSave();
  const [copied, setCopied] = useState(false);
  const subject = `${host || "I"} would like your help running our homes`;
  const body = `Hi ${m.name},

I've added you as a manager on Host Tracker. You'll see the bookings, cleans and money for my homes.

1. Open ${link}
2. Sign in with this email address: ${m.email}
3. Type in the 6-digit code it emails you, then tap Accept invite.

There's no password, and nothing to install.${host ? `\n\n${host}` : ""}`;
  return (
    <div className="mgr">
      <div className="row"><span><strong>{m.name}</strong><br /><span className="muted" style={{ overflowWrap: "anywhere" }}>{m.email}{!m.joined && " · hasn't joined yet"}</span></span>
        <button type="button" className="ap-link" disabled={busy} onClick={() => ask(`Remove ${m.name}? They lose access straight away.`).then((ok) => ok && run(() => removeManager(m.id)))}>Remove</button></div>
      {!m.joined && (
        <div className="jbtns">
          <a className="on" href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>Email invite</a>
          <button type="button" onClick={() => navigator.clipboard.writeText(`${subject}\n\n${body}`).then(() => setCopied(true), () => prompt("Copy this invite", body))}>{copied ? "✓ Copied" : "Copy invite"}</button>
        </div>
      )}
      {problem}
    </div>
  );
}

export function EmailCheck({ ready, email }: { ready: boolean; email: string }) {
  const { busy, run, problem } = useSave();
  const [sent, setSent] = useState(false);
  return (
    <div className="card">
      {ready ? <>
        <p style={{ marginTop: 0 }}><b>On.</b> <span className="muted">When you give a cleaner a job, they get an email with a calendar invite. If the date changes or the booking is cancelled, they&apos;re told too.</span></p>
        <button type="button" className="soft" disabled={busy} onClick={() => run(testEmail, () => setSent(true))}>{busy ? "Sending…" : "Send me a test"}</button>
        {sent && !busy && !problem && <p role="status" className="ok">Sent to {email}. Check your spam folder if you can&apos;t see it.</p>}
        {problem}
      </> : <p className="muted" style={{ margin: 0 }}>Not switched on yet. Cleaners still see their jobs when they sign in.</p>}
    </div>
  );
}
