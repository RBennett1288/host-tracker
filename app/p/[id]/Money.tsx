"use client";

import { setPaid } from "@/app/actions";
import { useSave } from "@/app/useSave";
import { daysBetween, niceDate, whenText } from "@/lib/dates";
import { dollars, liveStays, nextDue, payoutDate, payouts, type Stay } from "@/lib/stays";
import type { TabProps } from "./Property";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function Money({ home, today, mortgage, go }: TabProps) {
  const { paid, months, paidTotal, expectedTotal } = payouts(home.stays, today);
  const missing = liveStays(home.stays).filter((s) => s.payout == null && s.checkout >= today).length;
  const due = mortgage && nextDue(mortgage.day, today);
  return (
    <section>
      <h2>Money</h2>
      <div className="card ap-total">
        <span>Total from guests · paid + expected</span>
        <b>{dollars(paidTotal + expectedTotal)}</b>
        <small>{dollars(paidTotal)} paid · {dollars(expectedTotal)} expected</small>
      </div>
      {missing > 0 && (
        <div className="card">
          <p style={{ margin: 0 }}><b>{missing} upcoming {missing === 1 ? "stay has" : "stays have"} no payout yet.</b> Calendar links only share dates, so type in the amount from your booking site.</p>
          <button type="button" className="ap-link" onClick={() => go("bookings")}>Open Bookings</button>
        </div>
      )}
      {mortgage && due && (
        <div className="card">
          <div className="mn-top"><h3 style={{ margin: 0 }}>🏠 Mortgage</h3><span className="mn-days">{whenText(daysBetween(today, due))}</span></div>
          <div className="stat" style={{ marginTop: 10 }}><span>Monthly repayment</span><b>{dollars(mortgage.amount)}</b></div>
          <p className="muted" style={{ margin: "10px 0 0" }}>Next due {niceDate(due)}. Logging payments and part payments arrives with the Money step.</p>
        </div>
      )}
      <details className="card fold" style={{ borderColor: "#d5ddda" }}>
        <summary><span>⏳ Expected income</span><b style={{ color: "var(--accent)" }}>{dollars(expectedTotal)}</b></summary>
        <p className="muted" style={{ margin: "8px 0" }}>Tick each payout when it lands in your bank.</p>
        <div className="rows">
          {months.map(([month, list]) => (
            <details key={month} className="month" open={month === today.slice(0, 7) || undefined}>
              <summary><span><strong>{MONTHS[+month.slice(5) - 1]} {month.slice(0, 4)}</strong></span><b>{dollars(list.reduce((n, s) => n + s.payout!, 0))}</b></summary>
              {list.map((s) => <PayRow key={s.id} stay={s} today={today} />)}
            </details>
          ))}
          {!months.length && <p className="muted" style={{ margin: 0 }}>No payouts expected.</p>}
        </div>
      </details>
      <details className="card fold" style={{ borderColor: "#d3ded2" }}>
        <summary><span>✓ Paid income</span><b style={{ color: "var(--good)" }}>{dollars(paidTotal)}</b></summary>
        <p className="muted" style={{ margin: "8px 0" }}>Money already in your bank</p>
        <div className="rows">
          {paid.map((s) => <PayRow key={s.id} stay={s} today={today} />)}
          {!paid.length && <p className="muted" style={{ margin: 0 }}>Nothing paid yet.</p>}
        </div>
      </details>
      <div className="card"><p className="muted" style={{ margin: 0 }}>🧾 Costs, receipt photos and profit arrive with the Money step.</p></div>
    </section>
  );
}

function PayRow({ stay, today }: { stay: Stay; today: string }) {
  const { busy, run, problem } = useSave();
  const date = payoutDate(stay), isPaid = !!stay.paidOn;
  return (
    <>
      <label className={`row payrow${isPaid ? " pd" : ""}`}>
        <input type="checkbox" checked={busy ? !isPaid : isPaid} disabled={busy} onChange={() => run(() => setPaid(stay.id, !isPaid))} />
        <span style={{ flex: 1 }}><strong>{stay.name}</strong><br /><span className="muted">{isPaid ? `Paid ${niceDate(stay.paidOn!)}` : date < today ? `Expected ${niceDate(date)} · not ticked off yet` : `About ${niceDate(date)}`}</span></span>
        <span className={isPaid ? "in" : ""} style={isPaid ? undefined : { color: "var(--accent)", fontWeight: 600 }}>{isPaid && "+"}{dollars(stay.payout!)}</span>
      </label>
      {problem}
    </>
  );
}
