"use client";

import { useEffect, useRef, useState } from "react";
import { syncNow } from "./actions";

/** Checks the booking calendars once when they're new or overdue. */
export default function AutoSync({ due, first }: { due: boolean; first: boolean }) {
  const ran = useRef(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!due || ran.current) return;
    ran.current = true;
    setBusy(true);
    syncNow().catch(() => {}).finally(() => setBusy(false));
  }, [due]);
  return busy && first ? <p className="ap-sync" role="status">Bringing in your bookings…</p> : null;
}
