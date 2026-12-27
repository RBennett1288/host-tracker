"use client";

import { unmarkMessage } from "@/app/actions";
import { useSave } from "@/app/useSave";

export default function Undo({ booking, template }: { booking: string; template: string }) {
  const { busy, run, problem } = useSave();
  return <span><button type="button" className="ap-link" disabled={busy} onClick={() => run(() => unmarkMessage(booking, template))}>{busy ? "…" : "Undo"}</button>{problem}</span>;
}
