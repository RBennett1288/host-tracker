"use client";

import { ask } from "@/app/ask";
import Link from "next/link";
import { useState } from "react";
import Payouts from "@/app/Payouts";
import { useMoney, useRegion } from "@/app/Region";
import { useSave } from "@/app/useSave";
import { longMonth, niceDate } from "@/lib/dates";
import { byCategory, cleansToPay, csv, forOtherMonths, moneyLines, periodDates, PERIODS, sums, total, within, type Books, type Line, type Period, type Rate } from "@/lib/money";
import type { Stay } from "@/lib/stays";
import { deleteItem } from "./actions";
import ItemForm, { type Place, type Tax } from "./ItemForm";
import Mortgage from "./Mortgage";

export type MoneyHome = Place & { hidden?: boolean; mortgage: { amount: number; day: number } | null };
export type MoneyProps = { books: Books; tax: Tax; ws: string; pay: Rate; cleaners: Place[] };

/** The money for one home, or for all of them side by side. */
export default function View({ books, stays, homes, today, tax, ws, pay, cleaners, adding = false, tell }: MoneyProps & { stays: Stay[]; homes: MoneyHome[]; today: string; adding?: boolean; tell?: React.ReactNode }) {
  const { dollars } = useMoney(), { country } = useRegion();
  const [period, setPeriod] = useState<Period>("month");
  const [open, setOpen] = useState(adding);
  const [saved, setSaved] = useState(false);
  const many = homes.length > 1, names = Object.fromEntries(homes.map((h) => [h.id, h.name]));
  const dates = periodDates(period, today, country), all = moneyLines(books, stays, today), oneMonth = period === "month" || period === "last";
  const lines = within(all, dates, oneMonth), s = sums(lines), elsewhere = oneMonth ? forOtherMonths(all, dates) : [];
  const label: Record<Period, string> = { month: longMonth(today), last: longMonth(periodDates("last", today, country)[0]), year: "This tax year", prev: "Last tax year", all: "All time" };
  const costs = lines.filter((l) => l.type === "cost"), other = lines.filter((l) => l.type === "income");
  const row = (l: Line) => <Entry key={l.key} line={l} place={many ? (l.home ? names[l.home] : "All homes") : ""} homes={homes} today={today} tax={tax} ws={ws} />;
  const bills = homes.filter((h) => h.mortgage);

  function download() {
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv(lines, names, tax.name)], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `money-${period === "all" ? `to-${today}` : `${dates[0]}-to-${dates[1] < today ? dates[1] : today}`}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const left = (
    <div>
      <section className="mo-t">
        <label className="mo-p"><span className="sr">Show</span><select aria-label="Which dates to show" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>{PERIODS.map((p) => <option key={p} value={p}>{label[p]}</option>)}</select></label>
        <div className="card mo-s">
          <div><span>Money in</span><b>{dollars(s.income)}</b></div>
          <div><span>Costs</span><b>{dollars(s.costs && -s.costs)}</b></div>
          {(bills.length > 0 || s.mortgage > 0) && <div><span>Mortgage or rent</span><b>{dollars(s.mortgage && -s.mortgage)}</b></div>}
          <div className={`mo-l${s.left < 0 ? " neg" : ""}`}><span>Left over</span><b>{dollars(s.left)}</b></div>
          {elsewhere.map(([m, n]) => <p key={m} className="muted">You also paid {dollars(n)} towards {longMonth(m)}&apos;s mortgage or rent. It counts in {longMonth(m)}.</p>)}
          {s.tax > 0 && <p className="muted">Costs include {dollars(s.tax)} {tax.name || "tax"}.</p>}
        </div>
      </section>
      {open ? <div className="card"><ItemForm homes={homes} home={many ? "" : homes[0].id} start={many ? { home: homes[0].id } : undefined} today={today} tax={tax} ws={ws} done={(ok) => { setOpen(false); setSaved(ok); }} /></div>
        : <><button type="button" className="go mo-a" onClick={() => { setSaved(false); setOpen(true); }}>Add a cost or receipt</button>{saved && <p role="status" className="ok">Saved.</p>}</>}
      <ToPay stays={stays} books={books} pay={pay} cleaners={cleaners} homes={homes} today={today} tax={tax} ws={ws} />
      {bills.map((h) => <Mortgage key={h.id} home={h.id} name={many ? h.name : undefined} {...h.mortgage!} payments={books.payments.filter((p) => p.property_id === h.id)} today={today} ws={ws} />)}
      {!bills.length && <p className="muted">Paying off a home? <Link href="/settings/mortgage" className="ap-link">Add your mortgage or rent</Link></p>}
      <details className="card fold" open={costs.length > 0 && costs.length < 9 || undefined}>
        <summary><span>Costs</span><b>{dollars(s.costs)}</b></summary>
        {costs.length > 1 && <div className="chips mo-c">{byCategory(costs).map(([c, n]) => <span key={c} className="chip">{c} {dollars(n)}</span>)}</div>}
        <div className="rows">{costs.map(row)}{!costs.length && <p className="muted">No costs for these dates.</p>}</div>
      </details>
      {other.length > 0 && <details className="card fold"><summary><span>Other money in</span><b>{dollars(total(other.map((l) => l.amount)))}</b></summary><div className="rows">{other.map(row)}</div></details>}
      {lines.length > 0 && <p><button type="button" className="soft" onClick={download}>Download for your accountant</button></p>}
    </div>
  );
  const right = (
    <div>
      {tell}
      <Payouts stays={stays} today={today} places={many ? names : undefined} mortgage={total(bills.map((h) => h.mortgage!.amount))} />
      {many && <>
        <h2>By home</h2>
        <div className="card rows">
          {homes.map((h) => { const own = lines.filter((l) => l.home === h.id), x = sums(own); return h.hidden && !own.length ? null : <Link key={h.id} href={`/p/${h.id}?tab=money`} className="row ap-row"><span><strong>{h.name}</strong>{h.hidden && <span className="muted"> (hidden)</span>}<br /><span className="muted">{dollars(x.income)} in, {dollars(total([x.costs, x.mortgage]))} out</span></span><b>{dollars(x.left)}</b></Link>; })}
          {lines.some((l) => !l.home) && <div className="row ap-row"><span><strong>Shared by all homes</strong></span><b>{dollars(sums(lines.filter((l) => !l.home)).left)}</b></div>}
        </div>
        <p className="muted">What&apos;s left over for {label[period] === "All time" ? "all time" : label[period].replace("This", "this").replace("Last", "last")}.</p>
      </>}
    </div>
  );
  return <div className="cols">{left}{right}</div>;
}

function Entry({ line: l, place, homes, today, tax, ws }: { line: Line; place: string; homes: Place[]; today: string; tax: Tax; ws: string }) {
  const [editing, setEditing] = useState(false);
  const { dollars } = useMoney();
  const { busy, run, problem } = useSave();
  if (editing) return <div className="mo-e"><ItemForm item={l.item} homes={homes} home="" today={today} tax={tax} ws={ws} done={() => setEditing(false)} /></div>;
  return (
    <div className="mo-r">
      <div><strong>{l.what}</strong><b className={l.type === "income" ? "in" : ""}>{l.type === "income" && "+"}{dollars(l.amount)}</b></div>
      <p className="muted">{[niceDate(l.date), l.category, place].filter(Boolean).join(", ")}</p>
      <p className="mo-x">
        {l.receipt && <a href={`/photo?b=receipt&p=${encodeURIComponent(l.receipt)}`} target="_blank" rel="noopener noreferrer">See receipt</a>}
        {l.item && <button type="button" className="ap-link" onClick={() => setEditing(true)}>Edit</button>}
        {l.item && <button type="button" className="ap-link" disabled={busy} onClick={() => ask(`Delete "${l.what}"${l.receipt ? " and its receipt photo" : ""}? This can't be undone.`).then((ok) => ok && run(() => deleteItem(l.item!.id)))}>Delete</button>}
        {l.href && <Link href={l.href}>{l.href === "/maintenance" ? "Open in Maintenance" : "Open in Cleaning"}</Link>}
      </p>
      {problem}
    </div>
  );
}

function ToPay({ stays, books, pay, cleaners, homes, today, tax, ws }: { stays: Stay[]; books: Books; pay: Rate; cleaners: Place[]; homes: Place[]; today: string; tax: Tax; ws: string }) {
  const [on, setOn] = useState("");
  const { dollars } = useMoney();
  const due = cleansToPay(stays, books.items, today, books.invoices);
  const waiting = (books.invoices ?? []).filter((x) => !x.paid_on && !x.returned_at);
  if (!due.length && !waiting.length) return null;
  const home = (id: string) => homes.find((h) => h.id === id)?.name ?? "";
  return (
    <div className="card">
      <h3>Cleaners to pay</h3>
      {waiting.length > 0 && <Link href="/cleaning/pay" className="row ap-row"><span><strong>{waiting.length} invoice{waiting.length === 1 ? "" : "s"} to pay</strong><br /><span className="muted">{dollars(total(waiting.map((x) => x.amount)))}</span></span><span className="muted">Open</span></Link>}
      {due.length > 0 && <p className="muted">Finished cleans you haven&apos;t marked as paid, or had an invoice for. Marking one adds it to your costs.</p>}
      <div className="rows">{due.map((s) => {
        const who = cleaners.find((c) => c.id === s.cleanerId)?.name ?? "Your cleaner", hours = pay.hours[s.propertyId], guess = pay.rate ? total([pay.rate * hours]) : 0;
        if (on === s.cleanId) return <div key={s.id} className="mo-e"><ItemForm homes={homes} home={s.propertyId} start={{ clean: s.cleanId, home: s.propertyId, what: `${who}, clean on ${niceDate(s.checkout)}`, category: "Cleaning", amount: guess ? String(guess) : "" }} today={today} tax={tax} ws={ws} done={() => setOn("")} /></div>;
        return <div key={s.id} className="row"><span><strong>{who}</strong>{guess > 0 && `, about ${dollars(guess)}`}<br /><span className="muted">{[niceDate(s.checkout), homes.length > 1 && home(s.propertyId), guess > 0 && `${hours} hours`].filter(Boolean).join(", ")}</span></span><button type="button" className="soft small" onClick={() => setOn(s.cleanId)}>Mark paid</button></div>;
      })}</div>
    </div>
  );
}
