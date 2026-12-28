"use client";

import { ask } from "@/app/ask";
import { useState } from "react";
import { deleteJob, finishJob, saveJob, setClaim } from "@/app/actions";
import { useMoney } from "@/app/Region";
import { useSave } from "@/app/useSave";
import { niceDate } from "@/lib/dates";
import type { Stay } from "@/lib/stays";
import { claimDays, claimWords, type Job, type JobForm } from "@/lib/upkeep";

type Place = { id: string; name: string };
export type Guest = Pick<Stay, "name" | "checkin" | "checkout" | "source"> & { id: string; home: string };
type Start = { home: string; guest: string; title: string; claim: boolean };

export function JobRow({ job: j, guests, places, today, ws, host }: { job: Job; guests: Guest[]; places: Place[]; today: string; ws: string; host: string }) {
  const [editing, setEditing] = useState(false);
  const { dollars } = useMoney();
  const { busy, run, problem } = useSave();
  if (editing) return <div className="card"><Fields job={j} guests={guests} places={places} home={j.property_id} ws={ws} done={() => setEditing(false)} /></div>;
  const guest = guests.find((g) => g.id === j.booking_id), home = places.find((p) => p.id === j.property_id)?.name ?? "";
  const tag = !j.done_on ? "To do" : { todo: "To claim", asked: "Waiting", paid: "Paid back", refused: "Not paid", none: "Done" }[j.claim];
  return (
    <details className="card rv up">
      <summary>
        <span><b>{j.title}</b><small>{[places.length > 1 && home, guest && `${guest.name}, ${niceDate(guest.checkin)} to ${niceDate(guest.checkout)}`, `Added ${niceDate(j.logged_on)}`].filter(Boolean).join(". ")}</small></span>
        <span className="pill">{tag}</span>
      </summary>
      {j.cost != null && <p className="up-f">Cost {dollars(j.cost)}</p>}
      {j.notes && <p className="up-f ap-wrap">{j.notes}</p>}
      {j.claim !== "none" && <ClaimBox job={j} guest={guest} home={home} host={host} today={today} />}
      <div className="rv-b">
        <button type="button" className={j.done_on ? "ghost" : "go"} disabled={busy} onClick={() => run(() => finishJob(j.id, !j.done_on))}>{j.done_on ? "Not done yet" : "Job done"}</button>
        <button type="button" className="soft" disabled={busy} onClick={() => setEditing(true)}>Edit</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => ask(`Delete "${j.title}"? This can't be undone.`).then((ok) => ok && run(() => deleteJob(j.id)))}>Delete</button>
      </div>
      {problem}
    </details>
  );
}

function ClaimBox({ job: j, guest, home, host, today }: { job: Job; guest?: Guest; home: string; host: string; today: string }) {
  const { dollars, symbol } = useMoney();
  const { busy, run, problem } = useSave();
  const [copied, setCopied] = useState(false);
  const [got, setGot] = useState(j.claim_amount == null ? "" : String(j.claim_amount));
  const left = claimDays(j, guest, today), sum = j.claim_amount == null ? "" : dollars(j.claim_amount);
  // "Airbnb guest" is our stand-in for a name we don't have.
  const name = guest && !/ guest$|^Guest$/.test(guest.name) ? guest.name.split(" ")[0] : "there";
  const text = claimWords({ name, home, title: j.title, amount: sum, host: host.trim() });
  return (
    <div className="up-c">
      <b>{j.claim === "paid" ? `${dollars(j.claim_got ?? 0)} paid back` : `Claim ${sum || "the cost"} from ${guest?.name ?? "the guest"}`}</b>
      {j.claim === "todo" && <>
        {left != null && <p className={left < 4 ? "ap-bad" : "muted"}>{left < 0 ? "Airbnb's usual 14 days to ask have passed. Try asking the guest directly." : left === 0 ? "Last day to ask through Airbnb's Resolution Centre." : `${left} day${left === 1 ? "" : "s"} left to ask through Airbnb's Resolution Centre.`}</p>}
        <p className="ap-wrap up-q">{text}</p>
        <div className="rv-b">
          <button type="button" className="go" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => prompt("Copy this request", text))}>{copied ? "✓ Copied" : "Copy request"}</button>
          <button type="button" className="soft" disabled={busy} onClick={() => run(() => setClaim(j.id, "asked", ""))}>I&apos;ve asked</button>
          <button type="button" className="ghost" disabled={busy} onClick={() => run(() => setClaim(j.id, "none", ""))}>Don&apos;t claim</button>
        </div>
      </>}
      {j.claim === "asked" && <form onSubmit={(e) => { e.preventDefault(); run(() => setClaim(j.id, "paid", got)); }}>
        {j.claim_on && <p className="muted">Asked {niceDate(j.claim_on)}</p>}
        <label className="su-f">Amount they paid ({symbol})<input required type="number" min={0} step="0.01" inputMode="decimal" value={got} onChange={(e) => setGot(e.target.value)} /></label>
        <div className="rv-b"><button type="submit" className="go" disabled={busy}>They&apos;ve paid</button><button type="button" className="ghost" disabled={busy} onClick={() => run(() => setClaim(j.id, "refused", ""))}>They won&apos;t pay</button></div>
      </form>}
      {j.claim === "refused" && <p className="muted">They didn&apos;t pay.</p>}
      {j.claim !== "todo" && <button type="button" className="ghost small" disabled={busy} onClick={() => run(() => setClaim(j.id, j.claim === "asked" ? "todo" : "asked", ""))}>Go back a step</button>}
      {problem}
    </div>
  );
}

export function AddJob({ places, home, guests, start, ws }: { places: Place[]; home: string; guests: Guest[]; start?: Start; ws: string }) {
  const [open, setOpen] = useState(!!start);
  const [first, setFirst] = useState(start);
  const close = () => { setOpen(false); setFirst(undefined); if (start) window.history.replaceState(null, "", "/maintenance"); };
  if (!open) return <button type="button" className="soft up-add" onClick={() => setOpen(true)}>Add an extra job</button>;
  return <div className="card" ref={first ? (el) => { el?.scrollIntoView({ block: "center" }); } : undefined}><Fields places={places} home={first?.home ?? home} guests={guests} start={first} ws={ws} done={close} /></div>;
}

function Fields({ job: j, places, home, guests, start, ws, done }: { job?: Job; places: Place[]; home: string; guests: Guest[]; start?: Start; ws: string; done: () => void }) {
  const text = (n?: number | null) => (n == null ? "" : String(n));
  const [f, setF] = useState<JobForm>({
    id: j?.id, propertyId: home, bookingId: j?.booking_id ?? start?.guest ?? "", title: j?.title ?? start?.title ?? "", notes: j?.notes ?? "", done: !!j?.done_on,
    cost: text(j?.cost), claim: j ? j.claim !== "none" : !!start?.claim, amount: j && j.claim_amount !== j.cost ? text(j.claim_amount) : "",
  });
  const { symbol } = useMoney();
  const { busy, run, problem } = useSave();
  const set = (part: Partial<JobForm>) => setF({ ...f, ...part });
  const list = guests.filter((g) => g.home === f.propertyId);
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => saveJob(f, ws), done); }}>
      <label className="su-f">What&apos;s the job?<input required maxLength={120} placeholder="e.g. Fix broken blind" value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
      {places.length > 1 && <label className="su-f">Home<select value={f.propertyId} onChange={(e) => set({ propertyId: e.target.value, bookingId: "", claim: false })}>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      <label className="su-f">Which guest?<select value={f.bookingId} onChange={(e) => set({ bookingId: e.target.value, ...(!e.target.value && { claim: false }) })}>
        <option value="">Not down to a guest</option>
        {list.map((g) => <option key={g.id} value={g.id}>{g.name}, {niceDate(g.checkin)} to {niceDate(g.checkout)}</option>)}
      </select></label>
      <label className="su-f">Cost ({symbol}), if you know<input type="number" min={0} step="0.01" inputMode="decimal" value={f.cost} onChange={(e) => set({ cost: e.target.value })} /></label>
      {f.bookingId && <label className="rv-m"><input type="checkbox" checked={f.claim} onChange={(e) => set({ claim: e.target.checked })} /> Claim this from the guest</label>}
      {f.claim && <label className="su-f">Amount to claim ({symbol})<input type="number" min={0} step="0.01" inputMode="decimal" placeholder={f.cost || "Same as the cost"} value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></label>}
      <label className="su-f">Notes<textarea rows={2} maxLength={1000} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      <label className="rv-m"><input type="checkbox" checked={f.done} onChange={(e) => set({ done: e.target.checked })} /> It&apos;s already done</label>
      {problem}
      <div className="rv-b"><button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save job"}</button><button type="button" className="ghost" disabled={busy} onClick={done}>Cancel</button></div>
    </form>
  );
}
