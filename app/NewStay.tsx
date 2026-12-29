"use client";

import Link from "next/link";
import type { Home } from "@/lib/board";
import { niceDate } from "@/lib/dates";
import { plural, type Stay } from "@/lib/stays";
import { ackBooking } from "./actions";
import { Kept } from "./bookings/Cancel";
import { useMoney } from "./Region";
import Site from "./Site";
import { useSave } from "./useSave";

const span = (s: Stay) => `${niceDate(s.checkin)} → ${niceDate(s.checkout)} · ${plural(s.nights, "night")}${s.guests ? ` · ${plural(s.guests, "guest")}` : ""}`;

/** A booking that has just come in, or been cancelled, until the host ticks it off. */
export default function NewStay({ stay, home, today, place }: { stay: Stay; home: Home; today: string; place?: string }) {
  const { dollars } = useMoney();
  const { busy, run, problem } = useSave();
  return (
    <div className={`tnew${stay.cancelled ? " ap-gone" : ""}`} aria-busy={busy}>
      <span className="tnew-tag">{stay.cancelled ? "BOOKING CANCELLED" : "NEW BOOKING"}</span>
      <strong>{stay.name}{stay.dog && " 🐕"} <Site stay={stay} /></strong>
      {place && <span>{place}</span>}
      <span>{span(stay)}</span>
      {!!stay.payout && <b>{dollars(stay.payout)}</b>}
      <Link className="ap-link" href={`/bookings?home=${home.id}&open=${stay.id}`}>{stay.cancelled ? "Open this booking" : "Add the guest's name and payout"}</Link>
      {stay.cancelled && <div className="cx-t"><Kept stay={stay} home={home} today={today} /></div>}
      <label className="tnew-ack"><input type="checkbox" checked={busy} disabled={busy} onChange={() => run(() => ackBooking(stay.id))} /> {stay.cancelled ? "Got it: clear this" : "Got it"}</label>
      {problem}
    </div>
  );
}
