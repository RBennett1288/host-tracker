"use client";

import { useState } from "react";
import { codeOnLock, setStayCode } from "@/app/actions";
import { useSave } from "@/app/useSave";
import type { Home } from "@/lib/board";
import { codeMessage } from "@/lib/door";
import type { Stay } from "@/lib/stays";

/** How this guest gets in, ready to send. */
export default function DoorCode({ stay, home }: { stay: Stay; home: Home }) {
  const own = !!home.door?.everyStay;
  const [edit, setEdit] = useState(false);
  const [code, setCode] = useState(stay.doorCode);
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const { busy, run, problem } = useSave();
  if (!home.door || (!own && !stay.doorCode)) return null;
  const words = codeMessage(stay, home.name, home.times.checkin);
  return (
    <div className="dc">
      <div className="dc-t"><span>Door code<small>{own ? "Just for this stay" : "The same for every guest"}</small></span>{stay.doorCode && <b className="code">{stay.doorCode}</b>}</div>
      {edit ? (
        <form className="dc-e" onSubmit={(e) => { e.preventDefault(); run(() => setStayCode(stay.id, code), () => setEdit(false)); }}>
          <input aria-label="Door code for this stay" type="text" inputMode="numeric" autoComplete="off" maxLength={20} required value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="ghost" onClick={() => setEdit(false)}>Cancel</button>
        </form>
      ) : (
        <div className="ap-acts">
          {stay.doorCode && <button type="button" className="ghost small" onClick={() => navigator.clipboard.writeText(words).then(() => setCopied("yes"), () => setCopied("no"))}>{copied === "yes" ? "✓ Copied" : "Copy message for guest"}</button>}
          {own && <button type="button" className="ghost small" onClick={() => { setCode(stay.doorCode); setCopied(""); setEdit(true); }}>{stay.doorCode ? "Change" : "Add a code"}</button>}
        </div>
      )}
      {copied === "no" && <p className="bk-notes">{words}</p>}
      {own && stay.doorCode && !edit && <label className="dc-c"><input type="checkbox" checked={stay.doorSet} disabled={busy} onChange={(e) => { const on = e.target.checked; run(() => codeOnLock(stay.id, on)); }} /> This code is on the lock</label>}
      {problem}
    </div>
  );
}
