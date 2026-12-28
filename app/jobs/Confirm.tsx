"use client";

import { ask } from "@/app/ask";
import { useSave } from "../useSave";
import { confirmJob } from "./actions";

/** Yes, I'll be there. Or hand it back. */
export default function Confirm({ id, confirmed }: { id: string; confirmed?: boolean }) {
  const { busy, run, problem } = useSave();
  const back = () => ask("Give this clean back? Your host will be told it needs someone else.").then((ok) => ok && run(() => confirmJob(id, false)));
  return (
    <>
      {confirmed ? <button type="button" className="ap-link" disabled={busy} onClick={back}>I can&apos;t do it any more</button> : (
        <div className="jbtns cf">
          <button type="button" className="on" disabled={busy} onClick={() => run(() => confirmJob(id, true))}>{busy ? "Saving…" : "✓ Confirm"}</button>
          <button type="button" className="ghost" disabled={busy} onClick={back}>✕ I can&apos;t do it</button>
        </div>
      )}
      {problem}
    </>
  );
}
