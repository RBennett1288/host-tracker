"use client";

import { daysBetween, longMonth, niceDate, whenText } from "@/lib/dates";
import { nextDue, payoutDate, payouts, type Stay } from "@/lib/stays";
import { setPaid } from "./actions";
import { useMoney } from "./Region";
import { useSave } from "./useSave";

/** Expected and paid payouts, for one home or all of them (then each line names its home). */
export default function Payouts({ stays, today, places }: { stays: Stay[]; today: string; places?: Record<string, string> }) {
  const { dollars } = useMoney();
  const { paid, months, paidTotal, expectedTotal } = payouts(stays, today);
  return (
    <>
      <div className="card ap-total">
        <span>Total from guests</span>
        <b>{dollars(paidTotal + expectedTotal)}</b>
        <small>{dollars(paidTotal)} paid, {dollars(expectedTotal)} expected</small>
      </div>
      <details className="card fold" open={months.length > 0 || undefined}>
        <summary><span>Expected income</span><b>{dollars(expectedTotal)}</b></summary>
        <p className="muted" style={{ margin: "8px 0" }}>Tick each payout when it lands in your bank.</p>
        <div className="rows">
          {months.map(([month, list]) => (
            <details key={month} className="month" open={month === today.slice(0, 7) || undefined}>
              <summary><span><strong>{longMonth(month)} {month.slice(0, 4)}</strong></span><b>{dollars(list.reduce((n, s) => n + s.payout!, 0))}</b></summary>
              {list.map((s) => <PayRow key={s.id} stay={s} today={today} place={places?.[s.propertyId]} />)}
            </details>
          ))}
          {!months.length && <p className="muted" style={{ margin: 0 }}>No payouts expected.</p>}
        </div>
      </details>
      <details className="card fold">
        <summary><span>Paid income</span><b style={{ color: "var(--good)" }}>{dollars(paidTotal)}</b></summary>
        <p className="muted" style={{ margin: "8px 0" }}>Money already in your bank</p>
        <div className="rows">
          {paid.map((s) => <PayRow key={s.id} stay={s} today={today} place={places?.[s.propertyId]} />)}
          {!paid.length && <p className="muted" style={{ margin: 0 }}>Nothing paid yet.</p>}
        </div>
      </details>
    </>
  );
}

function PayRow({ stay, today, place }: { stay: Stay; today: string; place?: string }) {
  const { dollars } = useMoney();
  const { busy, run, problem } = useSave();
  const date = payoutDate(stay), isPaid = !!stay.paidOn;
  return (
    <>
      <label className={`row payrow${isPaid ? " pd" : ""}`}>
        <input type="checkbox" checked={busy ? !isPaid : isPaid} disabled={busy} onChange={() => run(() => setPaid(stay.id, !isPaid))} />
        <span style={{ flex: 1 }}><strong>{stay.name}</strong><br /><span className="muted">{place && `${place}, `}{isPaid ? `paid ${niceDate(stay.paidOn!)}` : date < today ? `expected ${niceDate(date)}, not ticked off yet` : `about ${niceDate(date)}`}</span></span>
        <span className={isPaid ? "in" : ""} style={isPaid ? undefined : { fontWeight: 700 }}>{isPaid && "+"}{dollars(stay.payout!)}</span>
      </label>
      {problem}
    </>
  );
}

export function Mortgage({ amount, day, today }: { amount: number; day: number; today: string }) {
  const { dollars } = useMoney();
  const due = nextDue(day, today);
  return (
    <div className="card">
      <div className="mn-top"><h3 style={{ margin: 0 }}>Mortgage</h3><span className="mn-days">{whenText(daysBetween(today, due))}</span></div>
      <p style={{ margin: "6px 0 0" }}><b>{dollars(amount)}</b> due {niceDate(due)}</p>
      <p className="muted" style={{ margin: "6px 0 0" }}>Logging payments and part payments arrives with the Money step.</p>
    </div>
  );
}
