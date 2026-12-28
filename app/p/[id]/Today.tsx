"use client";

import { useState } from "react";
import { ackBooking } from "@/app/actions";
import BinIcon from "@/app/BinIcon";
import { useMoney, useRegion } from "@/app/Region";
import { useSave } from "@/app/useSave";
import { BINS } from "@/lib/bins";
import { daysBetween, niceDate, whenText } from "@/lib/dates";
import { alertsFor, liveStays, nextClean, nextIn, payoutDate, payouts, plural, stayingNow, whoText, worth, type Stay } from "@/lib/stays";
import Site from "@/app/Site";
import ItemForm from "@/app/money/ItemForm";
import { dueIn } from "@/app/money/Mortgage";
import { mortgageMonths, nextMortgage } from "@/lib/money";
import type { Home } from "@/lib/board";
import { Kept } from "./Cancel";
import type { TabProps } from "./Property";

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const span = (s: Stay) => `${niceDate(s.checkin)} → ${niceDate(s.checkout)} · ${plural(s.nights, "night")}${s.guests ? ` · ${plural(s.guests, "guest")}` : ""}`;

export default function Today({ home, today, cleaners, bin, money, lists, warningDays, go }: TabProps) {
  const { dollars } = useMoney(), { country } = useRegion();
  const [show, setShow] = useState<"" | "receipt" | "bins">("");
  const [added, setAdded] = useState(false);
  const live = liveStays(home.stays);
  const next = nextIn(live, today), clean = nextClean(live, today), now = stayingNow(live, today);
  const fresh = home.stays.filter((s) => s.isNew && !s.hidden && s.checkout >= today).sort((a, b) => a.checkin.localeCompare(b.checkin));
  const low = home.stock.filter((x) => x.have <= x.low);
  // New bookings and stock have their own cards below, so they aren't repeated here.
  const alerts = alertsFor({ ...home, today, warningDays, outOfStock: [] }).filter((a) => a.title !== "New booking" && a.title !== "Booking cancelled");
  const { paid, expected, months } = payouts(home.stays, today);
  const paidMonth = paid.filter((s) => s.paidOn!.startsWith(today.slice(0, 7))).reduce((n, s) => n + worth(s), 0);
  const toArrive = (months.find(([m]) => m === today.slice(0, 7))?.[1] ?? []).reduce((n, s) => n + worth(s), 0);
  const late = expected.filter((s) => daysBetween(payoutDate(s), today) > 5);
  const reminders = lists.filter((x) => x.kind === "reminder").length;
  const bill = home.mortgage && nextMortgage(mortgageMonths(home.mortgage.amount, home.mortgage.day, money.books.payments, today));
  const binDays = bin ? daysBetween(today, bin.night) : -1;
  const binNames = bin?.bins.map((k) => BINS[k].label.split(" ")[0].toLowerCase()).join(" + ");

  const binCard = bin && (
    <div className="tbin">
      <div className="tbin-bins">{bin.bins.map((k) => <BinIcon key={k} kind={k} />)}</div>
      <div>
        <strong>{binDays <= 1 ? `Bin night ${binDays ? "tomorrow" : "tonight"}` : `Next bin night: ${niceDate(bin.night)}`}</strong><br />
        {cap(binNames!)} out on the roadside {binDays ? `${niceDate(bin.night).split(" ")[0]} night` : "tonight"}. Collected {niceDate(bin.collection)}.
        {now && binDays <= 1 && <><br /><span className="muted">Guests are in: remind them, or put them out yourself.</span></>}
      </div>
    </div>
  );

  return (
    <>
      <div className="qbar">
        <button type="button" className={`qb${show === "receipt" ? " on" : ""}`} aria-expanded={show === "receipt"} onClick={() => setShow(show === "receipt" ? "" : "receipt")}><span className="qb-i">📷</span><b>Receipt</b><small>Snap a photo</small></button>
        <button type="button" className="qb" onClick={() => go("clean")}><span className="qb-i">🧽</span><b>Next clean</b><small>{clean ? (daysBetween(today, clean.checkout) < 0 ? "Not finished" : daysBetween(today, clean.checkout) <= 1 ? cap(whenText(daysBetween(today, clean.checkout))) : niceDate(clean.checkout)) : "None booked"}</small></button>
        <button type="button" className={`qb${show === "bins" ? " on" : ""}`} aria-expanded={show === "bins"} onClick={() => setShow(show === "bins" ? "" : "bins")}><span className="qb-i">🗑️</span><b>Bins</b><small>{bin ? `${binDays <= 1 ? cap(whenText(binDays)) : niceDate(bin.night)} · ${binNames}` : "Not set"}</small></button>
      </div>
      {show === "receipt" && <div className="card"><ItemForm homes={[home]} home={home.id} today={today} tax={money.tax} ws={money.ws} done={(ok) => { setShow(""); setAdded(ok); }} /></div>}
      {added && show === "" && <p role="status" className="ok">Saved. You'll find it under Money.</p>}
      {show === "bins" && (binCard ?? <div className="card ap-soon">Set your bin day in Settings.</div>)}

      {fresh.map((s) => <NewStay key={s.id} stay={s} home={home} today={today} open={() => go("bookings", s.id)} />)}
      {show !== "bins" && bin && binDays <= 1 && binCard}
      {alerts.map((a) => (
        <div key={a.key} className="talert"><strong>{a.title}</strong>{a.text}. <button type="button" className="ap-link" onClick={() => go(a.tab)}>{a.tab === "clean" ? "Open the clean" : "Open Bookings"}</button></div>
      ))}
      {late.map((s) => (
        <div key={s.id} className="talert"><strong>Payout not ticked off:</strong> {dollars(worth(s))} for {s.name}, expected {niceDate(payoutDate(s))}. <button type="button" className="ap-link" onClick={() => go("money")}>Check it</button></div>
      ))}

      {next ? (
        <button type="button" className="tnext" onClick={() => go("bookings", next.id)}>
          <span className="tnext-tag">NEXT CHECK-IN</span>
          <div className="tnext-top"><strong>{next.name}{next.dog && " 🐕"}</strong><b>{cap(whenText(daysBetween(today, next.checkin)))}</b></div>
          <span>{niceDate(next.checkin)}, {home.checkinText} → {niceDate(next.checkout)} · {plural(next.nights, "night")}{next.guests ? ` · ${plural(next.guests, "guest")}` : ""}</span>
          {clean && clean.checkout <= next.checkin && <span>Clean before: {whoText(clean, cleaners) || "no one yet"} · {niceDate(clean.checkout)}</span>}
        </button>
      ) : (
        <button type="button" className="tnext" onClick={() => go("bookings")}>
          <span className="tnext-tag">NEXT CHECK-IN</span>
          <div className="tnext-top"><strong>None booked</strong></div>
          <span>Bookings from your calendars show up here. You can also add one by hand.</span>
        </button>
      )}

      {low.length > 0 && (
        <details className="card restock">
          <summary><span>Items to restock</span><b>{plural(low.length, "item")}</b></summary>
          {country === "AU" && <p className="muted" style={{ fontSize: 13, margin: "8px 0 0" }}>Tap <b>Coles</b> to find that item on Coles and add it to your cart.</p>}
          <div className="rows">
            {low.map((x) => (
              <div className="row" key={x.id}>
                <span>{x.name}<br /><small style={{ color: "var(--bad)", fontWeight: 600 }}>{x.have ? `Low · ${x.have} left` : "Out"}</small></span>
                {country === "AU" && <a className="coles" target="_blank" rel="noopener noreferrer" href={`https://www.coles.com.au/search/products?q=${encodeURIComponent(x.name)}`}>Coles ›</a>}
              </div>
            ))}
          </div>
          <div className="restock-acts"><CopyList names={low.map((x) => x.name)} /><button type="button" className="ap-link" onClick={() => go("house")}>Open the restock list</button></div>
        </details>
      )}

      <div className="tgrid">
        <button type="button" className="tstat ap-wide" onClick={() => go("money")}><span>Paid in this month</span><b style={{ color: "var(--good)" }}>{dollars(paidMonth)}</b><span>{toArrive ? `${dollars(toArrive)} still to arrive` : "Nothing outstanding"}</span></button>
      </div>
      {(bill || reminders > 0) && (
        <div className="card"><div className="rows">
          {bill && <button type="button" className="row ap-row" onClick={() => go("money")}><span>Mortgage {bill.paid ? `${dollars(bill.left)} to go` : dollars(bill.owed)}</span><span className={bill.due < today ? "ap-bad" : ""}>{dueIn(bill.due, today)}</span></button>}
          {reminders > 0 && <button type="button" className="row ap-row" onClick={() => go("house")}><span>Reminders</span><span>{reminders} to do</span></button>}
        </div></div>
      )}
    </>
  );
}

function NewStay({ stay, home, today, open }: { stay: Stay; home: Home; today: string; open: () => void }) {
  const { dollars } = useMoney();
  const { busy, run, problem } = useSave();
  return (
    <div className={`tnew${stay.cancelled ? " ap-gone" : ""}`} aria-busy={busy}>
      <span className="tnew-tag">{stay.cancelled ? "BOOKING CANCELLED" : "NEW BOOKING"}</span>
      <strong>{stay.name}{stay.dog && " 🐕"} <Site stay={stay} /></strong>
      <span>{span(stay)}</span>
      <b>{stay.payout ? dollars(stay.payout) : ""}</b>
      {!stay.cancelled && <button type="button" className="ap-link" onClick={open}>Add the guest&apos;s name and payout</button>}
      {stay.cancelled && <div className="cx-t"><Kept stay={stay} home={home} today={today} /></div>}
      <label className="tnew-ack"><input type="checkbox" checked={busy} disabled={busy} onChange={() => run(() => ackBooking(stay.id))} /> {stay.cancelled ? "Got it: clear this" : "Got it: move to Bookings"}</label>
      {problem}
    </div>
  );
}

function CopyList({ names }: { names: string[] }) {
  const [label, setLabel] = useState("Copy shopping list");
  return (
    <button type="button" className="ghost small" onClick={async () => {
      try {
        await navigator.clipboard.writeText("Shopping list:\n" + names.map((n) => "• " + n).join("\n"));
        setLabel("✓ Copied");
      } catch {
        setLabel("Couldn't copy");
      }
      setTimeout(() => setLabel("Copy shopping list"), 2000);
    }}>{label}</button>
  );
}
