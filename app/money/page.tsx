import type { Metadata } from "next";
import Link from "next/link";
import Payouts, { Mortgage } from "@/app/Payouts";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { longMonth } from "@/lib/dates";
import { moneyFormat } from "@/lib/region";
import { liveStays, paidInMonth, plural } from "@/lib/stays";

export const metadata: Metadata = { title: "Money · Host Tracker" };

export default async function Page() {
  const { region, workspace, homes, today } = await loadBoard(undefined, true);
  const { wholeDollars } = moneyFormat(region), month = today.slice(0, 7);
  const missing = (h: (typeof homes)[number]) => liveStays(h.stays).filter((s) => s.payout == null && s.checkout >= today).length;
  return (
    <Shell on="money" region={region} title="Money" sub={`${wholeDollars(homes.reduce((n, h) => n + paidInMonth(h.stays, month), 0))} paid in during ${longMonth(today)}`}>
      <div className="cols">
        <div><Payouts stays={homes.flatMap((h) => h.stays)} today={today} places={homes.length > 1 ? Object.fromEntries(homes.map((h) => [h.id, h.name])) : undefined} /></div>
        <div>
          {workspace.mortgage_amount && workspace.mortgage_due_day ? <Mortgage amount={Number(workspace.mortgage_amount)} day={workspace.mortgage_due_day} today={today} /> : null}
          <h2>By home</h2>
          <div className="card rows">{homes.map((h) => <Link key={h.id} href={`/p/${h.id}?tab=money`} className="row ap-row"><span><strong>{h.name}</strong>{missing(h) > 0 && <><br /><span className="muted">{plural(missing(h), "upcoming stay")} without a payout</span></>}</span><b>{wholeDollars(paidInMonth(h.stays, month))}</b></Link>)}</div>
          <p className="muted">Costs, receipt photos and profit arrive with the Money step.</p>
        </div>
      </div>
    </Shell>
  );
}
