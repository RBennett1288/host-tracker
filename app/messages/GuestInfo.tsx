"use client";

import { useEffect, useRef, useState } from "react";
import { saveGuestInfo } from "@/app/actions";
import { useSave } from "@/app/useSave";
import type { Info, Place } from "@/lib/messages";

const NEEDED = [["address", "address"], ["getting_in", "getting in"], ["wifi_name", "Wi-Fi name"], ["wifi_password", "Wi-Fi password"]] as const;

/** What guests need to know about one home. Typed once, used in every message. */
export default function GuestInfo({ place }: { place: Place }) {
  const [f, setF] = useState<Info>(place.info);
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useSave();
  const el = useRef<HTMLDetailsElement>(null);
  const id = `guests-${place.id}`;
  // A "save it once" link opens the right home.
  useEffect(() => {
    const look = () => { if (location.hash === `#${id}` && el.current) { el.current.open = true; el.current.scrollIntoView(); } };
    look();
    addEventListener("hashchange", look);
    return () => removeEventListener("hashchange", look);
  }, [id]);
  const set = (part: Partial<Info>) => { setSaved(false); setF({ ...f, ...part }); };
  const missing = NEEDED.filter(([k]) => !place.info[k]).map(([, label]) => label);
  return (
    <details className="card rv" id={id} ref={el}>
      <summary><span><b>{place.name}</b><small>{missing.length ? `Missing: ${missing.join(", ")}` : "All filled in"}</small></span><span className="pill">{missing.length ? "Fill in" : "Edit"}</span></summary>
      <form className="msg-d" onSubmit={(e) => { e.preventDefault(); run(() => saveGuestInfo(place.id, f), () => setSaved(true)); }}>
        <label className="su-f">Address<input maxLength={200} autoComplete="off" value={f.address} onChange={(e) => set({ address: e.target.value })} /></label>
        <label className="su-f">Getting in<small>As guests should read it, with any key or door code</small><textarea rows={3} maxLength={1000} value={f.getting_in} onChange={(e) => set({ getting_in: e.target.value })} /></label>
        <div className="su-g2">
          <label className="su-f">Wi-Fi name<input maxLength={80} autoComplete="off" autoCapitalize="none" value={f.wifi_name} onChange={(e) => set({ wifi_name: e.target.value })} /></label>
          <label className="su-f">Wi-Fi password<input maxLength={80} autoComplete="off" autoCapitalize="none" spellCheck={false} value={f.wifi_password} onChange={(e) => set({ wifi_password: e.target.value })} /></label>
        </div>
        <label className="su-f">Parking<textarea rows={2} maxLength={500} value={f.parking} onChange={(e) => set({ parking: e.target.value })} /></label>
        <label className="su-f">Good to know<small>Optional: the spa, the neighbours, the tricky tap</small><textarea rows={2} maxLength={1000} value={f.good_to_know} onChange={(e) => set({ good_to_know: e.target.value })} /></label>
        <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        {saved && <p role="status" className="ok">Saved.</p>}
        {problem}
      </form>
    </details>
  );
}
