"use client";

import { ask } from "@/app/ask";
import { useState } from "react";
import type { Laundry } from "@/lib/board";
import { addDays, niceDate } from "@/lib/dates";
import { monthCost, plural } from "@/lib/stays";
import { addLaundry, moveLaundry, removeRow } from "./actions";
import { useMoney } from "./Region";
import { useSave } from "./useSave";

const STATUS = {
  booked: ["Pickup booked", "#54707a"],
  out: ["At the laundry", "#0d6470"],
  back: ["Back ✓", "#1f7a55"],
} as const;

export function LaundryRow({ row, today, home }: { row: Laundry; today: string; home?: string }) {
  const { wholeDollars, symbol } = useMoney();
  const { busy, run, problem } = useSave();
  const [label, colour] = row.status === "out" && row.due_on < today ? ["Overdue", "#b93a24"] : STATUS[row.status];
  return (
    <div className="ld-row">
      <div style={{ flex: 1 }}>
        <b>{home && `${home} · `}{row.label}&apos;s clean</b><br />
        <span className="muted" style={{ fontSize: 13 }}>{plural(row.bags, "bag")} · {row.items}</span><br />
        <span className="muted" style={{ fontSize: 13 }}>{row.status === "booked" ? "Pickup" : "Sent"} {niceDate(row.sent_on)} · back {niceDate(row.due_on)}</span>
        {problem}
      </div>
      <div className="ld-r">
        <span className="ld-st" style={{ background: colour }}>{label}</span>
        <b>{row.cost == null ? `${symbol} –` : wholeDollars(row.cost)}</b>
        {row.status !== "back" && (
          <button type="button" className="ghost small" disabled={busy} onClick={() => run(() => moveLaundry(row.id, row.status === "booked" ? "out" : "back"))}>
            {row.status === "booked" ? "Picked up" : "Mark back"}
          </button>
        )}
        {!home && (
          <button type="button" className="ghost small" disabled={busy} aria-label={`Remove ${row.label}'s laundry`}
            onClick={() => ask(`Remove ${row.label}'s laundry from the list?`).then((ok) => ok && run(() => removeRow("laundry", row.id)))}>Remove</button>
        )}
      </div>
    </div>
  );
}

export function LaundrySection({ propertyId, rows, today, name, bagCost }: {
  propertyId: string; rows: Laundry[]; today: string; name: string; bagCost: number | null;
}) {
  const blank = { label: "", bags: "2", items: "", sentOn: today, dueOn: addDays(today, 2), cost: "" };
  const { wholeDollars, symbol } = useMoney();
  const [f, setF] = useState(blank);
  const [open, setOpen] = useState(false);
  const { busy, run, problem } = useSave();
  const box = (key: keyof typeof blank) => ({ value: f[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [key]: e.target.value }) });
  const usual = bagCost != null && +f.bags > 0 ? String(bagCost * +f.bags) : "";
  const out = rows.filter((x) => x.status === "out").reduce((n, x) => n + x.bags, 0);
  return (
    <section>
      <h2>Laundry service{name && <span className="ap-side">{name}</span>}</h2>
      <div className="ld-sum">
        <div><span>Out now</span><b>{plural(out, "bag")}</b></div>
        <div><span>This month</span><b>{wholeDollars(monthCost(rows, today))}</b></div>
      </div>
      <div className="card">
        {rows.map((x) => <LaundryRow key={x.id} row={x} today={today} />)}
        {!rows.length && <p className="muted" style={{ margin: 0 }}>Nothing sent yet.</p>}
        <details className="add" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>+ Log a laundry pickup</summary>
          <form className="grid2" onSubmit={(e) => {
            e.preventDefault();
            run(() => addLaundry({ ...f, propertyId, cost: f.cost || usual }), () => { setF(blank); setOpen(false); });
          }}>
            <label className="f">Guest / clean<input type="text" required maxLength={120} placeholder="e.g. Priya" {...box("label")} /></label>
            <label className="f">Bags<input type="number" min="1" max="99" inputMode="numeric" required {...box("bags")} /></label>
            <label className="f full">What&apos;s in it<input type="text" maxLength={300} placeholder="e.g. 4 sheet sets, 10 towels" {...box("items")} /></label>
            <label className="f">Pickup<input type="date" required {...box("sentOn")} /></label>
            <label className="f">Back by<input type="date" required {...box("dueOn")} /></label>
            <label className="f full">Cost ({symbol})<input type="number" step="0.01" min="0" inputMode="decimal" placeholder={usual ? `Usually ${usual}` : "e.g. 80"} {...box("cost")} /></label>
            <button type="submit" className="full" disabled={busy}>{busy ? "Saving…" : "Save pickup"}</button>
          </form>
          {problem}
        </details>
      </div>
    </section>
  );
}
