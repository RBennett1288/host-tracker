"use client";

import { useState, useTransition } from "react";
import type { Result } from "./actions";

/** Runs a save, keeps the button busy until the page has the new details, and holds any problem to show. */
export function useSave() {
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const run = (job: () => Promise<Result>, done?: () => void) =>
    start(async () => {
      setError("");
      try {
        const r = await job();
        if (r.error) setError(r.error);
        else done?.();
      } catch (e) {
        // Next uses a thrown signal to move to another page (e.g. signed out).
        if (typeof (e as { digest?: unknown }).digest === "string" && (e as { digest: string }).digest.startsWith("NEXT_REDIRECT")) throw e;
        setError("That didn't save. Check your connection and try again.");
      }
    });
  return { busy, error, run, problem: error ? <p className="ap-err" role="alert">{error}</p> : null };
}
