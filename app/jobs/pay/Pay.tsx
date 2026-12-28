"use client";

import { ask } from "@/app/ask";
import { useState } from "react";
import { useSave } from "@/app/useSave";
import { niceDate } from "@/lib/dates";
import { NO_DETAILS, payWords, type Details, type InvoiceForm, type PayHost, type SentInvoice } from "@/lib/pay";
import { moneyFormat } from "@/lib/region";
import { shrink } from "@/lib/shrink";
import { saveDetails, sendInvoice, withdrawInvoice } from "./actions";

export default function Pay({ host: h, known, title, viewing }: { host: PayHost; known: Details | null; title: boolean; /** a host is looking as this cleaner */ viewing?: boolean }) {
  const [open, setOpen] = useState(false), [sent, setSent] = useState(false);
  return (
    <>
      {title && <h2>{h.host || "Your host"}</h2>}
      <section className="pf-sec">
        <h3>Invoices</h3>
        {open ? <Send host={h} done={(ok) => { setOpen(false); setSent(ok); }} />
          : <><button type="button" className="go" onClick={() => { setSent(false); setOpen(true); }}>Send an invoice</button>{sent && <p role="status" className="ok">Sent to {h.host || "your host"}.</p>}</>}
        <div className="rows">{h.invoices.map((i) => <Sent key={i.id} i={i} host={h} />)}</div>
        {!h.invoices.length && !open && <p className="muted">You&apos;ll see here when each one is paid.</p>}
      </section>
      {viewing && !h.details
        ? <section className="pf-sec"><h3>Your payment details</h3><p className="muted">{h.name} hasn&apos;t added these yet.</p></section>
        : <DetailsCard host={h} known={known} />}
    </>
  );
}

function Sent({ i, host }: { i: SentInvoice; host: PayHost }) {
  const { busy, run, problem } = useSave(), { dollars } = moneyFormat(host);
  return (
    <div className="mo-r">
      <div><strong>{i.number ? `Invoice ${i.number}` : "Invoice"}</strong><b>{dollars(i.amount)}</b></div>
      <p className="muted">{[niceDate(i.date), i.cleans > 0 && `${i.cleans} clean${i.cleans === 1 ? "" : "s"}`, i.note].filter(Boolean).join(", ")}</p>
      <p>{i.paid_on ? <span className="py-t ok">✓ Paid {niceDate(i.paid_on)}</span> : i.returned ? <span className="py-t bad">Sent back</span> : <span className="py-t">Waiting to be paid</span>}</p>
      {i.returned && <p>Your host says: &ldquo;{i.returned_note}&rdquo;<br />Remove this one, then send a new one.</p>}
      <p className="mo-x">
        {i.file && <a href={`/photo?b=invoice&p=${encodeURIComponent(i.file)}`} target="_blank" rel="noopener noreferrer">See invoice</a>}
        {!i.paid_on && <button type="button" className="ap-link" disabled={busy} onClick={() => ask("Remove this invoice? Your host won't see it any more.").then((ok) => ok && run(() => withdrawInvoice(i.id)))}>Remove</button>}
      </p>
      {problem}
    </div>
  );
}

function Send({ host: h, done }: { host: PayHost; done: (sent: boolean) => void }) {
  const [f, setF] = useState<InvoiceForm>({ number: "", amount: "", date: h.today, note: "", cleans: [] });
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);
  const [reading, setReading] = useState(false), [bad, setBad] = useState("");
  const { busy, run, problem } = useSave(), { symbol } = moneyFormat(h);
  const set = (part: Partial<InvoiceForm>) => setF((o) => ({ ...o, ...part }));

  async function pick(x: File | undefined) {
    if (!x) return;
    setBad("");
    if (x.type === "application/pdf") {
      if (x.size > 3.5e6) return setBad("That PDF is too big. Send one under 3.5 MB, or a photo of it.");
      return setFile({ blob: x, name: x.name });
    }
    setReading(true);
    try { setFile({ blob: await shrink(x, 2000), name: "Photo added" }); } catch { setBad("That couldn't be read. Try a photo or a PDF."); }
    setReading(false);
  }

  return (
    <form className="mo-f" onSubmit={(e) => {
      e.preventDefault();
      let form: FormData | null = null;
      if (file) { form = new FormData(); form.set("file", file.blob, file.blob.type === "application/pdf" ? "invoice.pdf" : "invoice.jpg"); }
      run(() => sendInvoice(h.id, f, form), () => done(true));
    }}>
      {h.cleans.length > 0 && <fieldset className="py-c">
        <legend>Which cleans is it for?</legend>
        {h.cleans.map((c) => <label key={c.id} className="rv-m"><input type="checkbox" checked={f.cleans.includes(c.id)} onChange={(e) => set({ cleans: e.target.checked ? [...f.cleans, c.id] : f.cleans.filter((x) => x !== c.id) })} /> {niceDate(c.date)}, {c.property}</label>)}
      </fieldset>}
      <div className="su-g2">
        <label className="su-f">Total ({symbol})<input required type="number" min={0.01} step="0.01" inputMode="decimal" placeholder="e.g. 180" value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></label>
        <label className="su-f">Date<input required type="date" max={h.today} value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
      </div>
      <label className="rcpt-shot">
        <input type="file" accept="image/*,application/pdf" disabled={reading} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        <span>{reading ? "Reading…" : file ? `✓ ${file.name}. Tap to change` : "Tap to add your invoice (photo or PDF, optional)"}</span>
      </label>
      {file && <button type="button" className="ghost small" onClick={() => setFile(null)}>Remove file</button>}
      {bad && <p className="ap-err" role="alert">{bad}</p>}
      <label className="su-f">Invoice number (optional)<input maxLength={40} value={f.number} onChange={(e) => set({ number: e.target.value })} /></label>
      <label className="su-f">Note (optional)<input maxLength={500} placeholder="e.g. Includes washing the towels" value={f.note} onChange={(e) => set({ note: e.target.value })} /></label>
      {!h.details && <p className="muted">Add your payment details below too, so your host knows where to pay.</p>}
      {problem}
      <div className="rv-b">
        <button type="submit" className="go" disabled={busy || reading}>{busy ? "Sending…" : "Send invoice"}</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => done(false)}>Cancel</button>
      </div>
    </form>
  );
}

function DetailsCard({ host: h, known }: { host: PayHost; known: Details | null }) {
  const [open, setOpen] = useState(!h.details), [saved, setSaved] = useState(false);
  const [f, setF] = useState<Details>(h.details ?? known ?? NO_DETAILS);
  const { busy, run, problem } = useSave(), w = payWords(h.country), d = h.details;
  const box = (k: keyof Details, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <label className="su-f">{label}<input value={f[k]} onChange={(e) => setF((o) => ({ ...o, [k]: e.target.value }))} {...extra} /></label>;
  return (
    <section className="pf-sec">
      <h3>Your payment details</h3>
      <p className="muted">Only {h.host || "your host"} and anyone who helps run their homes can see these.</p>
      {!open && d ? <>
        <dl className="py-d">
          {([["Name", d.pay_name], [w.tax, d.tax_id], ["Phone", d.phone], ["Account name", d.account_name], [w.code, d.bank_code], [w.number, d.account_number]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <button type="button" className="soft" onClick={() => { setSaved(false); setF(d); setOpen(true); }}>Change details</button>
        {saved && <p role="status" className="ok">Saved.</p>}
      </> : (
        <form onSubmit={(e) => { e.preventDefault(); run(() => saveDetails(h.id, f), () => { setOpen(false); setSaved(true); }); }}>
          {box("pay_name", "Your name or business name", { maxLength: 120, autoComplete: "name" })}
          <div className="su-g2">{box("tax_id", `${w.tax} (optional)`, { maxLength: 30 })}{box("phone", "Phone (optional)", { type: "tel", maxLength: 30, autoComplete: "tel" })}</div>
          {box("account_name", "Name on the bank account", { required: true, maxLength: 120, autoComplete: "off" })}
          <div className="su-g2">{box("bank_code", w.code, { maxLength: 20, autoComplete: "off", required: h.country === "AU" })}{box("account_number", w.number, { required: true, maxLength: 40, autoComplete: "off" })}</div>
          <p className="muted">Never type a card number or a password here.</p>
          {problem}
          <div className="rv-b"><button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save details"}</button>{d && <button type="button" className="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>}</div>
        </form>
      )}
    </section>
  );
}
