"use client";

import { CONDITIONS, TICKS, type Condition } from "@/lib/review";

export type Found = { condition: Condition; ticks: string[] };

/** "How did the guests leave it?" A few taps, shared by the cleaner's close-out and the host's review. */
export default function GuestCheck({ value, onChange, name }: { value: Found; onChange: (v: Found) => void; name: string }) {
  const flip = (k: string) => onChange({ ...value, ticks: value.ticks.includes(k) ? value.ticks.filter((x) => x !== k) : [...value.ticks, k] });
  return (
    <div className="gcheck">
      <div className="seg" role="group" aria-label={name}>
        {CONDITIONS.map((c) => (
          <button type="button" key={c.key} className={value.condition === c.key ? "on" : ""} aria-pressed={value.condition === c.key}
            onClick={() => onChange({ ...value, condition: value.condition === c.key ? "" : c.key })}>{c.label}</button>
        ))}
      </div>
      <div className="ticks">
        {TICKS.map((t) => (
          <button type="button" key={t.key} className={`${value.ticks.includes(t.key) ? "on" : ""}${t.good ? "" : " bad"}`} aria-pressed={value.ticks.includes(t.key)} onClick={() => flip(t.key)}>{t.label}</button>
        ))}
      </div>
    </div>
  );
}
