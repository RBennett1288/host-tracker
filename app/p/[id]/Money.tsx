"use client";

import View from "@/app/money/View";
import { liveStays } from "@/lib/stays";
import type { TabProps } from "./Property";

export default function Money({ home, today, money, go }: TabProps) {
  const missing = liveStays(home.stays).filter((s) => s.payout == null && s.checkout >= today).length;
  return (
    <section>
      <h2>Money</h2>
      <View {...money} stays={home.stays} homes={[{ id: home.id, name: home.name, mortgage: home.mortgage }]} today={today} tell={missing > 0 && (
        <div className="card">
          <p style={{ margin: 0 }}><b>{missing} upcoming {missing === 1 ? "stay has" : "stays have"} no payout yet.</b> Calendar links only share dates, so type in the amount from your booking site.</p>
          <button type="button" className="ap-link" onClick={() => go("bookings")}>Open Bookings</button>
        </div>
      )} />
    </section>
  );
}
