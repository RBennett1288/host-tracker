"use client";

import { ask } from "@/app/ask";
import { useState } from "react";
import CopyButton from "@/app/guide/CopyButton";
import { useMoney, useRegion } from "@/app/Region";
import { useSave } from "@/app/useSave";
import { daysBetween, niceDate, todayIn } from "@/lib/dates";
import { payWords, type Details } from "@/lib/pay";
import { payInvoice, returnInvoice, unpayInvoice } from "./actions";

export type Pay = Details & { cleaner_id: string; bank_changed_at: string | null };
export type Card = {
  id: string; cleaner_id: string | null; cleaner_name: string; number: string; amount: number; on_date: string; note: string; file_path: string | null;
  paid_on: string | null; returned_at: string | null; returned_note: string; cleans: string[]; count: number;
};

export function DetailsList({ pay: d }: { pay: Pay }) {
  const { country, zone } = useRegion(), w = payWords(country);
  const changed = d.bank_changed_at && todayIn(zone, new Date(d.bank_changed_at));
  return <>
    {changed && daysBetween(changed, todayIn(zone)) <= 60 && <p className="ap-err">Bank details changed on {niceDate(changed)}. Call your cleaner to check before you pay.</p>}
    <dl className="py-d">
      {([["Name", d.pay_name], [w.tax, d.tax_id], ["Phone", d.phone], ["Account name", d.account_name], [w.code, d.bank_code, 1], [w.number, d.account_number, 1]] as const).filter(([, v]) => v).map(([k, v, copy]) => <div key={k}><dt>{k}</dt><dd>{v} {copy && <CopyButton text={v} />}</dd></div>)}
    </dl>
  </>;
}

export default function Invoice({ i, pay, today }: { i: Card; pay: Pay | null; today: string }) {
  const [mode, setMode] = useState<"" | "pay" | "back">(""), [date, setDate] = useState(today), [why, setWhy] = useState("");
  const { dollars } = useMoney(), { busy, run, problem } = useSave();
  return (
    <div className="card">
      <div className="py-h"><strong>{i.cleaner_name}</strong><b>{dollars(i.amount)}</b></div>
      <p className="muted">{[i.number && `Invoice ${i.number}`, niceDate(i.on_date), i.paid_on && i.count > 0 && `${i.count} clean${i.count === 1 ? "" : "s"}`].filter(Boolean).join(", ")}</p>
      {i.cleans.length > 0 && <ul className="py-l">{i.cleans.map((c) => <li key={c}>{c}</li>)}</ul>}
      {i.note && <p>{i.note}</p>}
      {i.file_path && <p><a className="ap-link" href={`/photo?b=invoice&p=${encodeURIComponent(i.file_path)}`} target="_blank" rel="noopener noreferrer">See invoice</a></p>}
      {i.paid_on ? (
        <div className="py-h"><span className="py-t ok">✓ Paid {niceDate(i.paid_on)}</span><button type="button" className="ap-link" disabled={busy} onClick={() => ask("Mark this as not paid? It comes out of your costs too.").then((ok) => ok && run(() => unpayInvoice(i.id)))}>Undo</button></div>
      ) : i.returned_at ? <p><span className="py-t bad">Sent back</span> {i.returned_note}</p> : mode === "pay" ? (
        <form className="up-c" onSubmit={(e) => { e.preventDefault(); run(() => payInvoice(i.id, date), () => setMode("")); }}>
          {pay ? <DetailsList pay={pay} /> : <p>No payment details from this cleaner yet.</p>}
          <label className="su-f">Date you paid<input type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <div className="rv-b"><button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "I've paid it"}</button><button type="button" className="ghost" disabled={busy} onClick={() => setMode("")}>Cancel</button></div>
        </form>
      ) : mode === "back" ? (
        <form className="up-c" onSubmit={(e) => { e.preventDefault(); run(() => returnInvoice(i.id, why), () => setMode("")); }}>
          <label className="su-f">What needs fixing?<input required maxLength={500} placeholder="e.g. The total should be for 2 cleans" value={why} onChange={(e) => setWhy(e.target.value)} /></label>
          <div className="rv-b"><button type="submit" className="go" disabled={busy}>{busy ? "Sending…" : "Send back"}</button><button type="button" className="ghost" disabled={busy} onClick={() => setMode("")}>Cancel</button></div>
        </form>
      ) : <div className="rv-b"><button type="button" className="go" onClick={() => setMode("pay")}>Pay this</button><button type="button" className="ghost" onClick={() => setMode("back")}>Send back</button></div>}
      {problem}
    </div>
  );
}
