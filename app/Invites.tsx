"use client";

import { useState } from "react";
import { saveHostName } from "./actions";
import { useSave } from "./useSave";

type Member = { id: string; name: string; email: string; joined: boolean; homes: string[] };

/** Shown on the dashboard until every cleaner has joined. */
export default function Invites({ hostName, owner, ws, team, homes, link }: {
  owner: boolean; ws: string; hostName: string; team: Member[]; homes: { id: string; name: string }[]; link: string;
}) {
  const [name, setName] = useState(hostName);
  const [editing, setEditing] = useState(!hostName);
  const { busy, run, problem } = useSave();
  const host = name.trim();
  const waiting = team.filter((c) => !c.joined);
  if (!waiting.length) return null;
  return (
    <div className="invites">
      <h2>Invite your cleaners</h2>
      {editing ? (
        <form onSubmit={(e) => { e.preventDefault(); run(() => saveHostName(name, ws), () => setEditing(false)); }}>
          <label className="su-f">{owner ? "Your name, as your cleaners know you" : "The host's name, as cleaners know them"}
            <input required maxLength={80} autoComplete="given-name" placeholder="e.g. Mel" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" className="ap-copy" disabled={busy}>{busy ? "Saving…" : "Save name"}</button>
          {problem}
        </form>
      ) : (
        <>
          <p className="muted" style={{ fontSize: 13, margin: "-4px 0 10px" }}>Invites come from {host}. <button type="button" className="ap-link" style={{ fontSize: 13 }} onClick={() => setEditing(true)}>Change</button></p>
          {waiting.map((c) => <InviteRow key={c.id} c={c} host={host} link={link} places={homes.filter((h) => c.homes.includes(h.id)).map((h) => h.name)} />)}
        </>
      )}
    </div>
  );
}

function InviteRow({ c, host, link, places }: { c: Member; host: string; link: string; places: string[] }) {
  const [copied, setCopied] = useState(false);
  const where = places.length > 1 ? `${places.slice(0, -1).join(", ")} and ${places.at(-1)}` : places[0];
  const subject = `You're invited to clean for ${host}`;
  const body = `Hi ${c.name},

I've added you as a cleaner for ${where} on Host Tracker. You'll see the cleans you can pick up and your checklists.

1. Open ${link}
2. Sign in with this email address: ${c.email}
3. Type in the 6-digit code it emails you, then tap Accept invite.

There's no password, and nothing to install.

${host}`;
  return (
    <div className="job">
      <b>{c.name}</b> <span className="muted" style={{ fontSize: 13 }}>· hasn&apos;t joined yet</span><br />
      <span className="muted" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{c.email}</span>
      {where ? (
        <div className="jbtns">
          <a className="on" href={`mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>Email invite</a>
          <button type="button" onClick={() => navigator.clipboard.writeText(`${subject}\n\n${body}`).then(() => setCopied(true), () => prompt("Copy this invite", body))}>{copied ? "✓ Copied" : "Copy invite"}</button>
        </div>
      ) : <p className="jwarn" style={{ margin: "6px 0 0" }}>Tick which properties they clean in Settings first.</p>}
    </div>
  );
}
