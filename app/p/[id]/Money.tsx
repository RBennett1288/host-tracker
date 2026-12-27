"use client";

import Payouts, { Mortgage } from "@/app/Payouts";
import { liveStays } from "@/lib/stays";
import type { TabProps } from "./Property";

export default function Money({ home, today, mortgage, go }: TabProps) {
  const missing = liveStays(home.stays).filter((s) => s.payout == null && s.checkout >= today).length;
  return (
    <section>
      <h2>Money</h2>
      {missing > 0 && (
        <div className="card">
          <p style={{ margin: 0 }}><b>{missing} upcoming {missing === 1 ? "stay has" : "stays have"} no payout yet.</b> Calendar links only share dates, so type in the amount from your booking site.</p>
          <button type="button" className="ap-link" onClick={() => go("bookings")}>Open Bookings</button>
        </div>
      )}
      <Payouts stays={home.stays} today={today} />
      {mortgage && <Mortgage {...mortgage} today={today} />}
    </section>
  );
}
