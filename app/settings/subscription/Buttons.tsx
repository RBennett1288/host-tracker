"use client";

import { ask } from "@/app/ask";
import { useSave } from "@/app/useSave";
import { changeCard, setEnding, startPlan } from "./actions";

export function Plans({ plans }: { plans: { id: string; name: string; price: string; per: string; note: string }[] }) {
  const { busy, run, problem } = useSave();
  return <>
    <div className="sb-p">
      {plans.map((p) => (
        <div key={p.id} className="card">
          <h3>{p.name}</h3>
          <p><strong>{p.price}</strong> a {p.per}</p>
          <p className="muted">{p.note}</p>
          <button type="button" className="go" disabled={busy} onClick={() => run(() => startPlan(p.id))}>{busy ? "Opening Stripe…" : `Choose ${p.name.toLowerCase()}`}</button>
        </div>
      ))}
    </div>
    {problem}
  </>;
}

export function CardButton() {
  const { busy, run, problem } = useSave();
  return <div><button type="button" className="soft" disabled={busy} onClick={() => run(changeCard)}>{busy ? "Opening Stripe…" : "Change card"}</button>{problem}</div>;
}

export function EndButton({ ending, until, late }: { ending: boolean; until: string; late: boolean }) {
  const { busy, run, problem } = useSave();
  return <div>
    {ending
      ? <button type="button" className="go" disabled={busy} onClick={() => run(() => setEnding(false))}>{busy ? "Saving…" : "Keep my subscription"}</button>
      : <button type="button" className="soft danger" disabled={busy} onClick={() => ask(`Cancel your subscription? You can keep using the app until ${until}, ${late ? "but the payment that's already due still stands" : "and you won't be charged again"}.`).then((ok) => ok && run(() => setEnding(true)))}>{busy ? "Cancelling…" : "Cancel subscription"}</button>}
    {problem}
  </div>;
}
