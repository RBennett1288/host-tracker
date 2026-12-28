"use client";

import { useEffect, useState } from "react";
import { useMoney } from "@/app/Region";
import { useSave } from "@/app/useSave";
import { COSTS, INCOMES, type Item, type ItemForm as Form } from "@/lib/money";
import { shrink } from "@/lib/shrink";
import { saveItem } from "./actions";

export type Place = { id: string; name: string };
export type Tax = { name: string; rate: number | null };
type Props = { item?: Item; start?: Partial<Form>; homes: Place[]; home: string; today: string; tax: Tax; ws: string; done: (saved: boolean) => void };

/** Add or change one cost or bit of income, with a photo of the receipt. */
export default function ItemForm({ item, start, homes, home, today, tax, ws, done }: Props) {
  const [f, setF] = useState<Form>({
    id: item?.id, clean: "", kind: item?.kind ?? "cost", home: item ? item.property_id ?? "" : home, what: item?.what ?? "",
    category: item?.category ?? "", amount: item ? String(item.amount) : "", date: item?.on_date ?? today, hasTax: item?.tax != null, ...start,
  });
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [drop, setDrop] = useState(false);
  const [reading, setReading] = useState(false);
  const [bad, setBad] = useState("");
  const { symbol } = useMoney();
  const { busy, run, problem } = useSave();
  const set = (part: Partial<Form>) => setF((o) => ({ ...o, ...part }));
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBad("");
    setReading(true);
    try {
      // Bigger than other photos, so the small print can be read.
      const blob = await shrink(file, 2000);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch {
      setBad("That photo couldn't be read. Try another one.");
    }
    setReading(false);
  }
  const kept = item?.receipt_path && !drop ? `/photo?b=receipt&p=${encodeURIComponent(item.receipt_path)}` : "";
  const shown = photo?.url ?? kept;
  const list = f.kind === "income" ? INCOMES : COSTS;
  // Tax that was typed in before the rate was turned off stays put unless they untick it.
  const rate = tax.rate;

  return (
    <form className="mo-f" onSubmit={(e) => {
      e.preventDefault();
      let form: FormData | null = null;
      if (photo) { form = new FormData(); form.set("photo", photo.blob, "receipt.jpg"); }
      run(() => saveItem(f, form, drop, ws), () => done(true));
    }}>
      {!f.clean && <div className="su-seg">
        <button type="button" aria-pressed={f.kind === "cost"} className={f.kind === "cost" ? "on" : ""} onClick={() => set({ kind: "cost", category: "" })}>Cost</button>
        <button type="button" aria-pressed={f.kind === "income"} className={f.kind === "income" ? "on" : ""} onClick={() => set({ kind: "income", category: "" })}>Money in</button>
      </div>}
      <label className="rcpt-shot">
        <input type="file" accept="image/*" disabled={reading} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {shown && <img src={shown} alt="Receipt" />}
        <span>{reading ? "Reading photo…" : shown ? "Change photo" : "Tap to add a photo of the receipt"}</span>
      </label>
      {shown && <button type="button" className="ghost small" onClick={() => { setPhoto(null); setDrop(true); }}>Remove photo</button>}
      {bad && <p className="ap-err" role="alert">{bad}</p>}
      <div className="su-g2">
        <label className="su-f">Amount ({symbol})<input required type="number" min={0.01} step="0.01" inputMode="decimal" placeholder="e.g. 45.50" value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></label>
        <label className="su-f">Date<input required type="date" max={today} value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
      </div>
      <label className="su-f">What was it for?<input required maxLength={120} placeholder={f.kind === "income" ? "e.g. Refund for returned towels" : "e.g. Pool chlorine"} value={f.what} onChange={(e) => set({ what: e.target.value })} /></label>
      <div className={homes.length > 1 ? "su-g2" : ""}>
        <label className="su-f">Category<select required value={f.category} onChange={(e) => set({ category: e.target.value })}>
          <option value="" disabled>Pick one</option>
          {list.map((c) => <option key={c} value={c}>{c}</option>)}
        </select></label>
        {homes.length > 1 && <label className="su-f">Home<select value={f.home} onChange={(e) => set({ home: e.target.value })}>
          {homes.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          <option value="">All homes (shared)</option>
        </select></label>}
      </div>
      {f.kind === "cost" && !!rate && <label className="rv-m"><input type="checkbox" checked={f.hasTax} onChange={(e) => set({ hasTax: e.target.checked })} /> The price includes {rate}% {tax.name || "tax"}</label>}
      {problem}
      <div className="rv-b">
        <button type="submit" className="go" disabled={busy || reading}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => done(false)}>Cancel</button>
      </div>
    </form>
  );
}
