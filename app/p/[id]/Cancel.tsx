"use client";

import { useState } from "react";
import { cancelBooking, restoreBooking, saveKept } from "@/app/actions";
import { useMoney } from "@/app/Region";
import { useSave } from "@/app/useSave";
import type { Home } from "@/lib/board";
import { guessAirbnb, suggestKept } from "@/lib/cancel";
import { niceDate } from "@/lib/dates";
import type { Stay } from "@/lib/stays";

type Props = { stay: Stay; home: Home; today: string };
const plain = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** Where the amount comes from: the host's own policy, or the booking site's. */
function Why({ stay, home, on }: { stay: Stay; home: Home; on: string }) {
  const { dollars } = useMoney(), s = suggestKept(home.policy, stay, home.cleanFee, on);
  const a = guessAirbnb(home.policy, stay, home.cleanFee, on);
  if (a) return <p className="muted">This is a guess from your {a.name} policy on Airbnb, {a.days} day{a.days === 1 ? "" : "s"} before check-in{!!home.cleanFee && a.kept > 0 && `, with the ${dollars(home.cleanFee)} cleaning fee given back`}. If they cancelled within 24 hours of booking, it&apos;s usually nothing. Check the amount on Airbnb and change it here if it&apos;s different.</p>;
  if (stay.source === "airbnb" && !(stay.nights >= 28 ? home.policy?.airbnbLong : home.policy?.airbnb)) return <p className="muted">Check the booking on Airbnb, then type in what you&apos;ll be paid. Or <a href="/settings/cancellation" className="ap-link">tell us your Airbnb policy</a> and this fills in a guess next time.</p>;
  if (stay.source !== "manual") return <p className="muted">{stay.from}&apos;s own policy decides the refund. Check the booking there, then type in what you&apos;ll be paid. Leave it blank if it&apos;s nothing.</p>;
  if (!home.policy) return <p className="muted"><a href="/settings/cancellation" className="ap-link">Set your cancellation policy</a> and this fills itself in. Leave it blank if you&apos;re giving everything back.</p>;
  if (!s) return <p className="muted">There&apos;s no payout on this booking, so type in what you&apos;re keeping, or leave it blank for nothing.</p>;
  return (
    <p className="muted">Your policy: {s.days > 0 ? `${s.days} day${s.days === 1 ? "" : "s"} before check-in` : "check-in day or later"} means {s.refund === 100 ? "a full refund" : s.refund ? `a ${s.refund}% refund` : "no refund"}{s.cleanBack && `, plus the ${dollars(home.cleanFee!)} cleaning fee back`}. So you keep {dollars(s.kept)} of {dollars(stay.payout!)}. Change it if you&apos;ve agreed something else.</p>
  );
}

function Amount({ kept, setKept, paid, setPaid }: { kept: string; setKept: (t: string) => void; paid: boolean; setPaid: (p: boolean) => void }) {
  const { symbol } = useMoney();
  return (
    <>
      <label className="su-f">What you&apos;re keeping ({symbol})<input type="number" min="0" step="0.01" inputMode="decimal" placeholder="0" value={kept} onChange={(e) => setKept(e.target.value)} /></label>
      {Number(kept) > 0 && <label className="rv-m"><input type="checkbox" checked={paid} onChange={() => setPaid(!paid)} /> It&apos;s already in my bank</label>}
    </>
  );
}

const first = (stay: Stay, home: Home, on: string) => {
  const n = stay.kept ?? (suggestKept(home.policy, stay, home.cleanFee, on) ?? guessAirbnb(home.policy, stay, home.cleanFee, on))?.kept;
  return n ? plain(n) : "";
};

/** Cancelling a booking the host typed in. */
export function CancelForm({ stay, home, today, close, said }: Props & { close: () => void; said?: (t: string) => void }) {
  const [kept, setKept] = useState(() => first(stay, home, today)), [paid, setPaid] = useState(!!stay.paidOn);
  const { busy, run, problem } = useSave();
  return (
    <form className="cx" onSubmit={(e) => { e.preventDefault(); run(() => cancelBooking(stay.id, kept, paid && Number(kept) > 0), () => said?.(`${stay.name}'s booking is cancelled. It's under Past and cancelled stays, below.`)); }}>
      <b>Cancel {stay.name}&apos;s booking</b>
      <p className="muted">The dates open up again and the clean is taken off. If a cleaner was booked, they&apos;re told.</p>
      <Amount {...{ kept, setKept, paid, setPaid }} />
      <Why stay={stay} home={home} on={today} />
      {problem}
      <div className="rv-b">
        <button type="submit" className="go" disabled={busy}>{busy ? "Cancelling…" : "Cancel this booking"}</button>
        <button type="button" className="ghost" disabled={busy} onClick={close}>Keep it</button>
      </div>
    </form>
  );
}

/** What was kept from a cancelled stay, and changing it. */
export function Kept({ stay, home, today }: Props) {
  const { dollars } = useMoney();
  const on = stay.cancelledOn || today;
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState(() => first(stay, home, on)), [paid, setPaid] = useState(!!stay.paidOn);
  const { busy, run, problem } = useSave();
  if (open) {
    return (
      <form className="cx" onSubmit={(e) => { e.preventDefault(); run(() => saveKept(stay.id, kept, paid && Number(kept) > 0), () => setOpen(false)); }}>
        <Amount {...{ kept, setKept, paid, setPaid }} />
        <Why stay={stay} home={home} on={on} />
        {problem}
        <div className="rv-b">
          <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="ghost" disabled={busy} onClick={() => setOpen(false)}>Not now</button>
        </div>
      </form>
    );
  }
  const now = stay.kept ? `You keep ${dollars(stay.kept)}${stay.paidOn ? `, paid ${niceDate(stay.paidOn)}` : ", not paid yet"}.`
    : stay.kept === 0 ? "You kept nothing from this one."
      : stay.paidOn && stay.payout ? `Money still counts ${dollars(stay.payout)} for this stay. Did you give any back?`
        : "Do you keep any of the money?";
  return (
    <p className="cx-k">{now} <button type="button" className="ap-link" onClick={() => { setKept(first(stay, home, on)); setPaid(!!stay.paidOn); setOpen(true); }}>{stay.kept == null ? "Add the amount" : "Change"}</button></p>
  );
}

export function PutBack({ stay }: { stay: Stay }) {
  const { busy, run, problem } = useSave();
  return <><button type="button" className="ghost small" disabled={busy} onClick={() => run(() => restoreBooking(stay.id))}>Not cancelled after all</button>{problem}</>;
}
