"use client";

import { useSave } from "@/app/useSave";
import { finishJob } from "../actions";

export default function Finish({ id }: { id: string }) {
  const { busy, run, problem } = useSave();
  return (
    <>
      <button type="button" className="filebtn" disabled={busy} onClick={() => confirm("Finished this clean? Your host will see it's done.") && run(() => finishJob(id))}>{busy ? "Saving…" : "✓ Clean finished"}</button>
      {problem}
    </>
  );
}
