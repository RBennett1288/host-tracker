"use client";

import { ask } from "@/app/ask";
import Link from "next/link";
import { useState } from "react";
import { useMoney } from "@/app/Region";
import { useSave } from "@/app/useSave";
import { daysBetween, longMonth, niceDate } from "@/lib/dates";
import { mortgageMonths, nextMortgage, type Payment } from "@/lib/money";
import { addMonths } from "@/lib/upkeep";
import { addPayment, removePayment } from "./actions";

const monthText = (m: string) => `${longMonth(m)} ${m.slice(0, 4)}`;
export const dueIn = (due: string, today: string) => {
  const n = daysBetween(today, due);
  return n < 0 ? `${-n} day${n === -1 ? "" : "s"} overdue` : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due in ${n} days`;
};

/** One home's mortgage: what's left this month, part payments, and the months before. */
export default function Mortgage({ home, name, amount, day, payments, today, ws }: { home: string; name?: string; amount: number; day: number; payments: Payment[]; today: string; ws: string }) {
  const { dollars, symbol } = useMoney();
  const { busy, run, problem } = useSave();
  const months = mortgageMonths(amount, day, payments, today), now = nextMortgage(months);
  const [sum, setSum] = useState(""), [date, setDate] = useState(today), [month, setMonth] = useState("");
  const to = month || now.month;
  // Two earlier months, for someone who starts part-way or is catching up.
  const choices = [addMonths(months[0].month, -2), addMonths(months[0].month, -1), ...months.map((m) => m.month)].reverse();
  const late = now.due < today;
  const pay = (f: { amount: string; date: string; month: string }, after?: () => void) => run(() => addPayment(home, f, ws), after);
  return (
    <div className="card mo-m">
      <div className="mn-top"><h3>Mortgage or rent{name && <small>{name}</small>}</h3><Link href="/settings/mortgage" className="ap-link">Change amount</Link></div>
      <p className="mo-d"><b>{monthText(now.month)}</b>, due {niceDate(now.due)} <span className={`chip${late ? " short" : ""}`}>{dueIn(now.due, today)}</span></p>
      <div className="mn-owe"><div><span>Paid so far</span><b>{dollars(now.paid)}</b></div><div><span>Still to pay</span><b className="left">{dollars(now.left)}</b></div></div>
      <div className="mn-bar" role="img" aria-label={`${Math.round((now.paid / now.owed) * 100)}% paid`}><span style={{ width: `${Math.min(100, (now.paid / now.owed) * 100)}%` }} /></div>
      {now.payments.length > 0 && <div className="mn-pays">{now.payments.map((p) => <PaidRow key={p.id} p={p} />)}</div>}
      <form onSubmit={(e) => { e.preventDefault(); pay({ amount: sum, date, month: to }, () => { setSum(""); setMonth(""); setDate(today); }); }}>
        <div className="su-g2">
          <label className="su-f">Amount sent ({symbol})<input required type="number" min={0.01} step="0.01" inputMode="decimal" placeholder="e.g. 500" value={sum} onChange={(e) => setSum(e.target.value)} /></label>
          <label className="su-f">Date sent<input required type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <label className="su-f">Towards<select value={to} onChange={(e) => setMonth(e.target.value)}>{choices.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}</select></label>
        {problem}
        <div className="rv-b">
          <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Add payment"}</button>
          <button type="button" className="soft" disabled={busy} onClick={() => pay({ amount: String(now.left), date: today, month: now.month })}>Paid in full</button>
        </div>
      </form>
      {months.length > 1 && (
        <details className="add">
          <summary>All months ({months.filter((m) => !m.left).length} of {months.length} paid)</summary>
          <div className="rows">{[...months].reverse().map((m) => (
            <details key={m.month} className="month">
              <summary><span><strong>{monthText(m.month)}</strong> <span className={`chip${m.left ? (m.due < today ? " short" : "") : " good"}`}>{!m.left ? "Paid" : m.paid ? `${dollars(m.left)} to go` : m.due < today ? "Overdue" : "Due"}</span></span><b>{dollars(m.owed)}</b></summary>
              {m.payments.map((p) => <PaidRow key={p.id} p={p} />)}
              {!m.payments.length && <p className="muted">Nothing sent yet.</p>}
            </details>
          ))}</div>
        </details>
      )}
    </div>
  );
}

function PaidRow({ p }: { p: Payment }) {
  const { dollars } = useMoney();
  const { busy, run, problem } = useSave();
  return <>
    <div className="row"><span>Sent {niceDate(p.paid_on)}</span><b>{dollars(p.amount)}</b><button type="button" className="ghost small" disabled={busy} aria-label={`Remove the ${dollars(p.amount)} payment sent ${niceDate(p.paid_on)}`} onClick={() => ask(`Remove this ${dollars(p.amount)} payment?`).then((ok) => ok && run(() => removePayment(p.id)))}>Remove</button></div>
    {problem}
  </>;
}
