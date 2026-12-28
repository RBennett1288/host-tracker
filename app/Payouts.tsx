"use client";

import { longMonth, niceDate } from "@/lib/dates";
import { earns, payoutDate, payouts, worth, type Stay } from "@/lib/stays";
import { setPaid } from "./actions";
import Site from "./Site";
import { useMoney } from "./Region";
import { useSave } from "./useSave";

/** Expected and paid payouts, for one home or all of them (then each line names its home). */
export default function Payouts({ stays, today, places, mortgage = 0 }: { stays: Stay[]; today: string; places?: Record<string, string>; mortgage?: number }) {
  const { dollars } = useMoney();
  const { paid, months, paidTotal, expectedTotal } = payouts(stays, today);
  const late = stays.filter((s) => earns(s) && !s.paidOn && payoutDate(s) < today.slice(0, 7)).reduce((n, s) => n + worth(s), 0);
  // Whether a month's guests cover the mortgage, counting payouts already in.
  const covers = (month: string) => {
    const all = stays.filter((s) => earns(s) && (s.paidOn ?? payoutDate(s)).startsWith(month)).reduce((n, s) => n + worth(s), 0) + (month === today.slice(0, 7) ? late : 0);
    return all >= mortgage ? <span className="chip good">Covers the mortgage</span> : <span className="chip short">{dollars(mortgage - all)} short of the mortgage</span>;
  };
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
              <summary><span><strong>{longMonth(month)} {month.slice(0, 4)}</strong>{mortgage > 0 && <><br />{covers(month)}</>}</span><b>{dollars(list.reduce((n, s) => n + worth(s), 0))}</b></summary>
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
        <span style={{ flex: 1 }}><strong>{stay.name}</strong> <Site stay={stay} /><br /><span className="muted">{stay.cancelled && "Cancellation fee, "}{place && `${place}, `}{isPaid ? `paid ${niceDate(stay.paidOn!)}` : date < today ? `expected ${niceDate(date)}, not ticked off yet` : `about ${niceDate(date)}`}</span></span>
        <span className={isPaid ? "in" : ""} style={isPaid ? undefined : { fontWeight: 700 }}>{isPaid && "+"}{dollars(worth(stay))}</span>
      </label>
      {problem}
    </>
  );
}
